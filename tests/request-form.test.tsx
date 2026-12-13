// @vitest-environment jsdom
import React from 'react';
import { it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import * as repository from '../lib/repository';
import RequestForm from '../components/RequestForm';

vi.mock('../lib/repository', async (importOriginal) => ({
  ...(await importOriginal<typeof repository>()),
  getClient: vi.fn(),
}));

const ID = '20000000-0000-4000-8000-000000000002';
const upload = vi.fn();
const fetchMock = vi.fn();
const json = (status: number, body: object) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  upload.mockResolvedValue({ data: { path: 'x' }, error: null });
  vi.mocked(repository.getClient).mockReturnValue({
    storage: {
      from: (bucket: string) => (
        expect(bucket).toBe('metro-requests'),
        { uploadToSignedUrl: upload }
      ),
    },
  } as never);
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function fill(files = [new File(['jpg'], 'a.jpg', { type: 'image/jpeg' })]) {
  fireEvent.change(screen.getByLabelText('제출 코드'), { target: { value: 'secret' } });
  fireEvent.change(screen.getByLabelText('요청자 이름'), { target: { value: '홍길동' } });
  fireEvent.change(screen.getByLabelText('메모 (선택)'), { target: { value: '안전 교육' } });
  fireEvent.change(screen.getByLabelText('사진 (1~5장)'), { target: { files } });
  fireEvent.submit(screen.getByRole('form', { name: '영상 제작 요청' }));
}
const sent = (index: number) => JSON.parse(fetchMock.mock.calls[index][1].body as string);

it('uploads photos directly with signed tokens, commits, and shows the completion message', async () => {
  fetchMock
    .mockImplementationOnce(() =>
      json(200, {
        requestId: ID,
        uploads: [{ path: `${ID}/1.jpg`, token: 'tok', contentType: 'image/jpeg' }],
      }),
    )
    .mockImplementationOnce(() =>
      json(201, { id: ID, message: '접수되었습니다. 약 10~30분 후 영상이 공개됩니다.' }),
    );
  render(<RequestForm />);
  const file = new File(['jpg'], 'a.jpg', { type: 'image/jpeg' });
  fill([file]);
  expect(await screen.findByText('접수되었습니다. 약 10~30분 후 영상이 공개됩니다.')).toBeTruthy();
  expect(fetchMock.mock.calls.map((call) => call[0])).toEqual(['/api/requests', '/api/requests']);
  expect(sent(0)).toEqual({
    action: 'prepare',
    code: 'secret',
    requester: '홍길동',
    note: '안전 교육',
    files: [{ name: 'a.jpg', type: 'image/jpeg', size: 3 }],
  });
  expect(upload).toHaveBeenCalledWith(`${ID}/1.jpg`, 'tok', file, { contentType: 'image/jpeg' });
  expect(sent(1)).toMatchObject({ action: 'commit', requestId: ID, code: 'secret' });
});

it.each([
  [401, '제출 코드가 올바르지 않습니다.'],
  [429, '오늘 접수 가능한 요청(5건)이 모두 찼습니다. 내일 다시 시도해 주세요.'],
])('shows the Korean server message for %i without uploading', async (status, message) => {
  fetchMock.mockImplementationOnce(() => json(status, { error: message }));
  render(<RequestForm />);
  fill();
  expect((await screen.findByRole('alert')).textContent).toBe(message);
  expect(upload).not.toHaveBeenCalled();
});

it('aborts and reports when a photo upload fails', async () => {
  fetchMock
    .mockImplementationOnce(() =>
      json(200, {
        requestId: ID,
        uploads: [{ path: `${ID}/1.jpg`, token: 't', contentType: 'image/jpeg' }],
      }),
    )
    .mockImplementationOnce(() => json(200, { ok: true }));
  upload.mockResolvedValueOnce({ data: null, error: { message: 'network' } });
  render(<RequestForm />);
  fill();
  expect((await screen.findByRole('alert')).textContent).toBe(
    '사진 업로드에 실패했습니다. 네트워크 상태를 확인하고 다시 시도해 주세요.',
  );
  await waitFor(() => expect(sent(1)).toEqual({ action: 'abort', code: 'secret', requestId: ID }));
});

it('validates locally before contacting the server', async () => {
  render(<RequestForm />);
  fill([new File(['x'], 'a.gif', { type: 'image/gif' })]);
  expect((await screen.findByRole('alert')).textContent).toBe(
    'JPG, PNG, WEBP, HEIC 사진만 올릴 수 있습니다.',
  );
  expect(fetchMock).not.toHaveBeenCalled();
});

it('reports a network failure without pretending success', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('offline'));
  render(<RequestForm />);
  fill();
  expect((await screen.findByRole('alert')).textContent).toBe(
    '요청을 접수하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  );
});

it('explains when storage is not configured', () => {
  vi.mocked(repository.getClient).mockReturnValue(null);
  render(<RequestForm />);
  expect(screen.getByText('영상 제작 요청 기능이 아직 설정되지 않았습니다.')).toBeTruthy();
  expect((screen.getByRole('button', { name: '요청 보내기' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
});
