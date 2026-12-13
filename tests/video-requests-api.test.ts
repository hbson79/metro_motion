import { it, expect, describe } from 'vitest';
import { handleVideoRequest } from '../lib/video-requests-server';

const CODE = 'test-only-code';
const ID = '20000000-0000-4000-8000-000000000002';
const NOW = new Date('2026-10-11T15:30:00Z'); // 2026-10-12 00:30 KST
const KST_DAY_START = '2026-10-11T15:00:00.000Z';
const jpg = { name: 'a.jpg', type: 'image/jpeg', size: 1000 };
const heic = { name: 'b.HEIC', type: '', size: 2000 };

type Stored = { name: string; metadata: { size: number; mimetype: string } };
function fake(
  options: { today?: number; existing?: boolean; stored?: Stored[]; insertError?: object } = {},
) {
  const calls: { op: string; args: unknown[] }[] = [];
  let stored = options.stored ?? [];
  const client = {
    from(table: string) {
      expect(table).toBe('video_requests');
      return {
        select(columns: string, opts?: unknown) {
          if (opts) {
            return {
              gte: async (column: string, value: string) => {
                calls.push({ op: 'count', args: [columns, opts, column, value] });
                return { count: options.today ?? 0, error: null };
              },
            };
          }
          return {
            eq: (column: string, value: string) => ({
              maybeSingle: async () => {
                calls.push({ op: 'exists', args: [column, value] });
                return { data: options.existing ? { id: value } : null, error: null };
              },
            }),
          };
        },
        insert(row: unknown) {
          calls.push({ op: 'insert', args: [row] });
          return {
            select: () => ({
              single: async () =>
                options.insertError
                  ? { data: null, error: options.insertError }
                  : { data: { id: (row as { id: string }).id }, error: null },
            }),
          };
        },
      };
    },
    storage: {
      from(bucket: string) {
        expect(bucket).toBe('metro-requests');
        return {
          createSignedUploadUrl: async (path: string) => {
            calls.push({ op: 'sign', args: [path] });
            return { data: { path, token: `token-${path}`, signedUrl: 'https://x' }, error: null };
          },
          list: async (prefix: string, opts: unknown) => {
            calls.push({ op: 'list', args: [prefix, opts] });
            return { data: stored, error: null };
          },
          remove: async (paths: string[]) => {
            calls.push({ op: 'remove', args: [paths] });
            stored = stored.filter((s) => !paths.includes(`${ID}/${s.name}`));
            return { data: [], error: null };
          },
        };
      },
    },
  };
  return { client: client as never, calls, ops: () => calls.map((c) => c.op) };
}
const deps = (f: ReturnType<typeof fake>) => ({
  client: f.client,
  submitCode: CODE,
  now: () => NOW,
  randomId: () => ID,
});
const prepare = (extra: object = {}) => ({
  action: 'prepare',
  code: CODE,
  requester: ' 홍길동 ',
  note: '안전 교육',
  files: [jpg, heic],
  ...extra,
});
const commit = (extra: object = {}) => ({
  ...prepare(),
  action: 'commit',
  requestId: ID,
  ...extra,
});
const uploaded: Stored[] = [
  { name: '1.jpg', metadata: { size: 1000, mimetype: 'image/jpeg' } },
  { name: '2.heic', metadata: { size: 2000, mimetype: 'image/heic' } },
];

describe('configuration and submit code', () => {
  it('reports missing configuration without touching storage', async () => {
    const f = fake();
    for (const d of [
      { ...deps(f), submitCode: undefined },
      { ...deps(f), submitCode: '' },
      { ...deps(f), client: null },
    ]) {
      const result = await handleVideoRequest(prepare(), d);
      expect(result.status).toBe(503);
      expect(result.body.error).toBe('영상 제작 요청 기능이 아직 설정되지 않았습니다.');
    }
    expect(f.calls).toEqual([]);
  });
  it.each([['wrong'], [''], [CODE + 'x'], [undefined], [123]])(
    'rejects submit code %s with 401 before any database or storage access',
    async (code) => {
      const f = fake();
      for (const body of [
        prepare({ code }),
        commit({ code }),
        { action: 'abort', code, requestId: ID },
      ]) {
        const result = await handleVideoRequest(body, deps(f));
        expect(result).toEqual({ status: 401, body: { error: '제출 코드가 올바르지 않습니다.' } });
      }
      expect(f.calls).toEqual([]);
    },
  );
  it('rejects malformed bodies and actions', async () => {
    const f = fake();
    for (const body of [null, 'x', [], { code: CODE }, { action: 'delete', code: CODE }]) {
      expect((await handleVideoRequest(body, deps(f))).status).toBe(400);
    }
    expect(f.calls).toEqual([]);
  });
});

describe('prepare', () => {
  it('issues signed upload tokens for <request_id>/<n>.<ext> paths without creating a row', async () => {
    const f = fake();
    const result = await handleVideoRequest(prepare(), deps(f));
    expect(result).toEqual({
      status: 200,
      body: {
        requestId: ID,
        uploads: [
          { path: `${ID}/1.jpg`, token: `token-${ID}/1.jpg`, contentType: 'image/jpeg' },
          { path: `${ID}/2.heic`, token: `token-${ID}/2.heic`, contentType: 'image/heic' },
        ],
      },
    });
    expect(f.ops()).toEqual(['count', 'sign', 'sign']);
    expect(f.calls[0].args).toEqual([
      'id',
      { count: 'exact', head: true },
      'created_at',
      KST_DAY_START,
    ]);
  });
  it('returns 429 once five requests were created since KST midnight', async () => {
    const f = fake({ today: 5 });
    const result = await handleVideoRequest(prepare(), deps(f));
    expect(result).toEqual({
      status: 429,
      body: { error: '오늘 접수 가능한 요청(5건)이 모두 찼습니다. 내일 다시 시도해 주세요.' },
    });
    expect(f.ops()).toEqual(['count']);
  });
  it.each([
    [{ requester: '   ' }, '요청자 이름은 1~40자로 입력해 주세요.'],
    [{ requester: '가'.repeat(41) }, '요청자 이름은 1~40자로 입력해 주세요.'],
    [{ requester: 7 }, '요청자 이름은 1~40자로 입력해 주세요.'],
    [{ note: '가'.repeat(1001) }, '메모는 1000자 이하로 입력해 주세요.'],
    [{ files: [] }, '사진은 1~5장 올려 주세요.'],
    [{ files: Array(6).fill(jpg) }, '사진은 1~5장 올려 주세요.'],
    [
      { files: [{ name: 'a.gif', type: 'image/gif', size: 10 }] },
      'JPG, PNG, WEBP, HEIC 사진만 올릴 수 있습니다.',
    ],
    [
      { files: [{ name: 'a.svg', type: '', size: 10 }] },
      'JPG, PNG, WEBP, HEIC 사진만 올릴 수 있습니다.',
    ],
    [{ files: [{ ...jpg, size: 10 * 1024 * 1024 + 1 }] }, '사진은 한 장당 10MB 이하여야 합니다.'],
    [{ files: [{ ...jpg, size: 0 }] }, '사진은 한 장당 10MB 이하여야 합니다.'],
  ])('rejects invalid input %j before storage access', async (extra, message) => {
    const f = fake();
    expect(await handleVideoRequest(prepare(extra), deps(f))).toEqual({
      status: 400,
      body: { error: message },
    });
    expect(f.calls).toEqual([]);
  });
  it('accepts boundary values', async () => {
    const f = fake();
    const result = await handleVideoRequest(
      prepare({
        requester: '가'.repeat(40),
        note: '가'.repeat(1000),
        files: Array(5).fill({ ...jpg, size: 10 * 1024 * 1024 }),
      }),
      deps(f),
    );
    expect(result.status).toBe(200);
  });
});

describe('commit', () => {
  it('verifies uploaded objects then inserts a pending row with bucket paths', async () => {
    const f = fake({ stored: uploaded });
    const result = await handleVideoRequest(commit(), deps(f));
    expect(result).toEqual({
      status: 201,
      body: { id: ID, message: '접수되었습니다. 약 10~30분 후 영상이 공개됩니다.' },
    });
    expect(f.ops()).toEqual(['count', 'exists', 'list', 'insert']);
    expect(f.calls.find((c) => c.op === 'insert')!.args[0]).toEqual({
      id: ID,
      requester: '홍길동',
      note: '안전 교육',
      photo_paths: [`${ID}/1.jpg`, `${ID}/2.heic`],
    });
  });
  it.each([
    ['missing photo', [uploaded[0]]],
    [
      'extra object',
      [...uploaded, { name: '3.jpg', metadata: { size: 1, mimetype: 'image/jpeg' } }],
    ],
    [
      'oversized object',
      [uploaded[0], { name: '2.heic', metadata: { size: 10485761, mimetype: 'image/heic' } }],
    ],
    [
      'wrong stored type',
      [uploaded[0], { name: '2.heic', metadata: { size: 2000, mimetype: 'text/html' } }],
    ],
  ])('removes uploads and creates no row when verification finds a %s', async (_, stored) => {
    const f = fake({ stored });
    const result = await handleVideoRequest(commit(), deps(f));
    expect(result).toEqual({
      status: 400,
      body: { error: '사진 업로드를 확인하지 못했습니다. 다시 시도해 주세요.' },
    });
    expect(f.ops()).not.toContain('insert');
    expect(f.calls.at(-1)).toEqual({ op: 'remove', args: [stored.map((s) => `${ID}/${s.name}`)] });
  });
  it('removes uploads when the row insert fails', async () => {
    const f = fake({ stored: uploaded, insertError: { message: 'db down' } });
    const result = await handleVideoRequest(commit(), deps(f));
    expect(result).toEqual({
      status: 500,
      body: { error: '요청을 접수하지 못했습니다. 잠시 후 다시 시도해 주세요.' },
    });
    expect(f.ops()).toEqual(['count', 'exists', 'list', 'insert', 'exists', 'remove']);
  });
  it('never deletes photos of an already committed request', async () => {
    const f = fake({ stored: uploaded, existing: true });
    const result = await handleVideoRequest(commit(), deps(f));
    expect(result.status).toBe(409);
    expect(f.ops()).not.toContain('remove');
    expect(f.ops()).not.toContain('insert');
  });
  it('cleans up and returns 429 if the daily limit filled during upload', async () => {
    const f = fake({ stored: uploaded, today: 5 });
    const result = await handleVideoRequest(commit(), deps(f));
    expect(result.status).toBe(429);
    expect(f.ops()).toEqual(['count', 'exists', 'list', 'remove']);
  });
  it('rejects non-UUID request ids before storage access', async () => {
    for (const requestId of ['../x', '', 1, `${ID}/1`]) {
      const f = fake();
      expect((await handleVideoRequest(commit({ requestId }), deps(f))).status).toBe(400);
      expect(f.calls).toEqual([]);
    }
  });
});

describe('abort', () => {
  it('removes uploads of an uncommitted request', async () => {
    const f = fake({ stored: uploaded });
    const result = await handleVideoRequest(
      { action: 'abort', code: CODE, requestId: ID },
      deps(f),
    );
    expect(result.status).toBe(200);
    expect(f.ops()).toEqual(['exists', 'list', 'remove']);
  });
  it('refuses to remove photos of a committed request', async () => {
    const f = fake({ stored: uploaded, existing: true });
    const result = await handleVideoRequest(
      { action: 'abort', code: CODE, requestId: ID },
      deps(f),
    );
    expect(result.status).toBe(409);
    expect(f.ops()).toEqual(['exists']);
  });
});
