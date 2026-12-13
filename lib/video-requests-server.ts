// Server-only request handling. Import exclusively from app/api route handlers:
// the injected client carries the Supabase secret key (sb_secret_), which bypasses RLS
// and must never reach the browser.
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  REQUEST_BUCKET,
  REQUEST_DAILY_LIMIT,
  REQUEST_MAX_PHOTO_BYTES,
  REQUEST_MESSAGES as M,
  REQUEST_SUCCESS_MESSAGE,
  kstDayStartISO,
  photoPaths,
  validateRequestFields,
  type PhotoPlan,
} from './video-requests';

export type HandlerDeps = {
  client: SupabaseClient | null;
  submitCode: string | undefined;
  now?: () => Date;
  randomId?: () => string;
};
export type HandlerResult = { status: number; body: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fail = (status: number, error: string): HandlerResult => ({ status, body: { error } });
const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();

/** Constant-time comparison; hashing first equalises lengths without leaking them. */
export function codeMatches(given: unknown, expected: string): boolean {
  if (typeof given !== 'string' || given.length === 0 || given.length > 512) return false;
  return timingSafeEqual(digest(given), digest(expected));
}

export async function handleVideoRequest(body: unknown, deps: HandlerDeps): Promise<HandlerResult> {
  const { client, submitCode } = deps;
  if (!client || !submitCode) return fail(503, M.notConfigured);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, M.badRequest);
  const input = body as Record<string, unknown>;
  if (!['prepare', 'commit', 'abort'].includes(input.action as string))
    return fail(400, M.badRequest);
  if (!codeMatches(input.code, submitCode)) return fail(401, M.code);

  const db = client.from('video_requests');
  const bucket = client.storage.from(REQUEST_BUCKET);
  const now = deps.now?.() ?? new Date();

  const overDailyLimit = async (): Promise<boolean | null> => {
    const { count, error } = await client
      .from('video_requests')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', kstDayStartISO(now));
    if (error) return null;
    return (count ?? 0) >= REQUEST_DAILY_LIMIT;
  };
  const committed = async (id: string): Promise<boolean | null> => {
    const { data, error } = await client
      .from('video_requests')
      .select('id')
      .eq('id', id)
      .maybeSingle();
    return error ? null : Boolean(data);
  };
  const listed = async (id: string) => {
    const { data, error } = await bucket.list(id, { limit: 100 });
    return error ? null : (data ?? []);
  };
  const remove = async (paths: string[]) => {
    if (paths.length) await bucket.remove(paths);
  };
  /** Removes uploads only while no row references them. */
  const cleanup = async (id: string) => {
    if ((await committed(id)) !== false) return;
    const objects = await listed(id);
    if (objects) await remove(objects.map((o) => `${id}/${o.name}`));
  };

  if (input.action === 'abort') {
    if (typeof input.requestId !== 'string' || !UUID.test(input.requestId))
      return fail(400, M.badRequest);
    const exists = await committed(input.requestId);
    if (exists === null) return fail(500, M.server);
    if (exists) return fail(409, M.duplicate);
    const objects = await listed(input.requestId);
    if (!objects) return fail(500, M.server);
    await remove(objects.map((o) => `${input.requestId}/${o.name}`));
    return { status: 200, body: { ok: true } };
  }

  const fields = validateRequestFields(input as Parameters<typeof validateRequestFields>[0]);
  if (!fields.ok) return fail(400, fields.error);
  const { requester, note, photos } = fields.value;

  if (input.action === 'prepare') {
    const limited = await overDailyLimit();
    if (limited === null) return fail(500, M.server);
    if (limited) return fail(429, M.limit);
    const requestId = (deps.randomId ?? randomUUID)();
    const uploads = [];
    for (const [index, path] of photoPaths(requestId, photos).entries()) {
      const { data, error } = await bucket.createSignedUploadUrl(path);
      if (error || !data) return fail(500, M.server);
      uploads.push({ path, token: data.token, contentType: photos[index].contentType });
    }
    return { status: 200, body: { requestId, uploads } };
  }

  // commit
  const requestId = input.requestId;
  if (typeof requestId !== 'string' || !UUID.test(requestId)) return fail(400, M.badRequest);
  const limited = await overDailyLimit();
  if (limited === null) return fail(500, M.server);
  if (limited) {
    await cleanup(requestId);
    return fail(429, M.limit);
  }
  const exists = await committed(requestId);
  if (exists === null) return fail(500, M.server);
  if (exists) return fail(409, M.duplicate);
  const objects = await listed(requestId);
  if (!objects) return fail(500, M.server);
  const present = objects.map((o) => `${requestId}/${o.name}`);
  const expected = photoPaths(requestId, photos);
  if (!uploadsMatch(objects, expected, requestId, photos)) {
    await remove(present);
    return fail(400, M.verify);
  }
  const { error } = await db
    .insert({ id: requestId, requester, note, photo_paths: expected })
    .select('id')
    .single();
  if (error) {
    if ((await committed(requestId)) === false) await remove(present);
    return fail(500, M.server);
  }
  return { status: 201, body: { id: requestId, message: REQUEST_SUCCESS_MESSAGE } };
}

function uploadsMatch(
  objects: { name: string; metadata: { size?: number; mimetype?: string } | null }[],
  expected: string[],
  requestId: string,
  photos: PhotoPlan[],
): boolean {
  if (objects.length !== expected.length) return false;
  const byPath = new Map(objects.map((o) => [`${requestId}/${o.name}`, o.metadata]));
  return expected.every((path, index) => {
    const meta = byPath.get(path);
    return (
      !!meta &&
      typeof meta.size === 'number' &&
      meta.size > 0 &&
      meta.size <= REQUEST_MAX_PHOTO_BYTES &&
      meta.mimetype === photos[index].contentType
    );
  });
}
