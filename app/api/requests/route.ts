import { createClient } from '@supabase/supabase-js';
import { handleVideoRequest } from '../../../lib/video-requests-server';

// JSON metadata only: photos go straight to Storage with signed upload tokens,
// because Vercel Functions reject request bodies above 4.5 MB.
const MAX_BODY_CHARS = 32 * 1024;
// New Supabase secret keys only (sb_secret_...). Legacy service_role JWTs are deprecated,
// and an sb_publishable_ key pasted here would silently fail RLS-bypassing operations.
const SECRET_KEY_PREFIX = 'sb_secret_';

function serverClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !url.startsWith('https://') || !key?.startsWith(SECRET_KEY_PREFIX)) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function POST(request: Request) {
  let body: unknown = null;
  try {
    const text = await request.text();
    if (text.length <= MAX_BODY_CHARS) body = JSON.parse(text);
  } catch {
    body = null;
  }
  const result = await handleVideoRequest(body, {
    client: serverClient(),
    submitCode: process.env.REQUEST_SUBMIT_CODE,
  });
  return Response.json(result.body, {
    status: result.status,
    headers: { 'Cache-Control': 'no-store' },
  });
}
