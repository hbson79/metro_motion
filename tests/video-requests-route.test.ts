import { it, expect, vi, beforeEach, afterEach } from 'vitest';

const createClient = vi.fn((..._args: unknown[]) => ({ marker: 'secret-client' }));
vi.mock('@supabase/supabase-js', () => ({ createClient }));
const handleVideoRequest = vi.fn(async (..._args: unknown[]) => ({
  status: 200,
  body: { ok: true },
}));
vi.mock('../lib/video-requests-server', () => ({ handleVideoRequest }));

const SECRET = 'sb_secret_test-only-value';
const post = (body: string) =>
  new Request('http://localhost/api/requests', { method: 'POST', body });

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.co');
  vi.stubEnv('SUPABASE_SECRET_KEY', SECRET);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
  vi.stubEnv('REQUEST_SUBMIT_CODE', 'code-test-value');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it('builds a non-persistent client with the new secret key and returns no-store JSON', async () => {
  const { POST } = await import('../app/api/requests/route');
  const response = await POST(post('{"action":"prepare"}'));
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(createClient).toHaveBeenCalledWith('https://project.supabase.co', SECRET, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  expect(handleVideoRequest).toHaveBeenCalledWith(
    { action: 'prepare' },
    { client: { marker: 'secret-client' }, submitCode: 'code-test-value' },
  );
});

it.each([['{'], ['x'.repeat(40 * 1024)]])(
  'passes malformed or oversized bodies as null',
  async (body) => {
    const { POST } = await import('../app/api/requests/route');
    await POST(post(body));
    expect(handleVideoRequest.mock.calls[0][0]).toBeNull();
  },
);

it.each([
  ['missing secret key', ''],
  ['legacy service_role JWT', 'eyJhbGciOiJIUzI1NiJ9.legacy.jwt'],
  ['publishable key pasted by mistake', 'sb_publishable_wrong-slot'],
])('creates no client for %s', async (_, value) => {
  vi.stubEnv('SUPABASE_SECRET_KEY', value);
  const { POST } = await import('../app/api/requests/route');
  await POST(post('{}'));
  expect(createClient).not.toHaveBeenCalled();
  expect(handleVideoRequest.mock.calls[0][1]).toEqual({
    client: null,
    submitCode: 'code-test-value',
  });
});

it('ignores the deprecated SUPABASE_SERVICE_ROLE_KEY entirely', async () => {
  vi.stubEnv('SUPABASE_SECRET_KEY', '');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_should-not-be-read');
  const { POST } = await import('../app/api/requests/route');
  await POST(post('{}'));
  expect(createClient).not.toHaveBeenCalled();
});

it('keeps server-only names out of browser code and stops referencing the legacy key', async () => {
  const { readFileSync } = await import('node:fs');
  for (const file of ['components/RequestForm.tsx', 'lib/video-requests.ts', 'lib/repository.ts'])
    expect(readFileSync(file, 'utf8')).not.toMatch(
      /video-requests-server|SECRET_KEY|SERVICE_ROLE|REQUEST_SUBMIT_CODE/,
    );
  for (const file of ['app/api/requests/route.ts', 'lib/video-requests-server.ts', '.env.example'])
    expect(readFileSync(file, 'utf8')).not.toMatch(/SERVICE_ROLE/);
});
