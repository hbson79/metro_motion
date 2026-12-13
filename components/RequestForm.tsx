'use client';
import { useRef, useState } from 'react';
import { Clapperboard, Send } from 'lucide-react';
import { getClient } from '../lib/repository';
import {
  REQUEST_ACCEPT,
  REQUEST_BUCKET,
  REQUEST_MESSAGES as M,
  REQUEST_SUCCESS_MESSAGE,
  validateRequestFields,
} from '../lib/video-requests';

type Upload = { path: string; token: string; contentType: string };

async function post(body: object): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const response = await fetch('/api/requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, data };
}

export default function RequestForm() {
  const client = getClient();
  const form = useRef<HTMLFormElement>(null);
  const [code, setCode] = useState('');
  const [requester, setRequester] = useState('');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const submit = async () => {
    if (!client || busy) return;
    setError('');
    setDone('');
    const meta = files.map((f) => ({ name: f.name, type: f.type, size: f.size }));
    const local = validateRequestFields({ requester, note, files: meta });
    if (!local.ok) return setError(local.error);
    if (!code) return setError(M.code);
    setBusy(true);
    const fields = { code, requester, note, files: meta };
    try {
      const prepared = await post({ action: 'prepare', ...fields });
      if (!prepared.ok) return setError(String(prepared.data.error || M.server));
      const requestId = String(prepared.data.requestId);
      const uploads = prepared.data.uploads as Upload[];
      const bucket = client.storage.from(REQUEST_BUCKET);
      for (const [index, item] of uploads.entries()) {
        const { error: uploadError } = await bucket.uploadToSignedUrl(
          item.path,
          item.token,
          files[index],
          { contentType: item.contentType },
        );
        if (uploadError) {
          await post({ action: 'abort', code, requestId }).catch(() => undefined);
          return setError(M.upload);
        }
      }
      const committed = await post({ action: 'commit', requestId, ...fields });
      if (!committed.ok) return setError(String(committed.data.error || M.server));
      setDone(REQUEST_SUCCESS_MESSAGE);
      setRequester('');
      setNote('');
      setFiles([]);
      form.current?.reset();
    } catch {
      setError(M.server);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="library-page request-page">
      <div className="page-heading">
        <span className="eyebrow">VIDEO REQUEST</span>
        <h1>
          사진으로 만드는 <em>교육 영상.</em>
        </h1>
        <p>사진과 설명을 보내 주시면 교육 영상으로 제작해 공개합니다.</p>
      </div>
      <form
        ref={form}
        className="editor-panel"
        aria-label="영상 제작 요청"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {!client && <p className="error-message">{M.notConfigured}</p>}
        <fieldset disabled={busy || !client}>
          <label htmlFor="request-code">제출 코드</label>
          <input
            id="request-code"
            type="password"
            autoComplete="off"
            required
            maxLength={512}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <label htmlFor="request-requester">요청자 이름</label>
          <input
            id="request-requester"
            required
            maxLength={40}
            value={requester}
            onChange={(e) => setRequester(e.target.value)}
          />
          <label htmlFor="request-note">메모 (선택)</label>
          <textarea
            id="request-note"
            rows={4}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="upload-zone">
            <Clapperboard size={26} />
            <label htmlFor="request-photos">사진 (1~5장)</label>
            <input
              id="request-photos"
              type="file"
              multiple
              required
              accept={REQUEST_ACCEPT}
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            />
            <small>JPG·PNG·WEBP·HEIC, 한 장당 10MB 이하</small>
          </div>
          <div className="editor-actions">
            <button className="primary-button" disabled={busy || !client}>
              {busy ? '보내는 중…' : '요청 보내기'} <Send size={16} />
            </button>
          </div>
        </fieldset>
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        {done && (
          <p className="success-message" role="status">
            {done}
          </p>
        )}
      </form>
    </section>
  );
}
