// Shared, browser-safe validation for video production requests. No secrets here.
export const REQUEST_BUCKET = 'metro-requests';
export const REQUEST_DAILY_LIMIT = 5;
export const REQUEST_MAX_PHOTOS = 5;
export const REQUEST_MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const REQUEST_SUCCESS_MESSAGE = '접수되었습니다. 약 10~30분 후 영상이 공개됩니다.';
export const REQUEST_ACCEPT =
  '.jpg,.jpeg,.png,.webp,.heic,image/jpeg,image/png,image/webp,image/heic';

export const REQUEST_MESSAGES = {
  notConfigured: '영상 제작 요청 기능이 아직 설정되지 않았습니다.',
  badRequest: '요청 형식이 올바르지 않습니다.',
  code: '제출 코드가 올바르지 않습니다.',
  limit: `오늘 접수 가능한 요청(${REQUEST_DAILY_LIMIT}건)이 모두 찼습니다. 내일 다시 시도해 주세요.`,
  requester: '요청자 이름은 1~40자로 입력해 주세요.',
  note: '메모는 1000자 이하로 입력해 주세요.',
  count: `사진은 1~${REQUEST_MAX_PHOTOS}장 올려 주세요.`,
  type: 'JPG, PNG, WEBP, HEIC 사진만 올릴 수 있습니다.',
  size: '사진은 한 장당 10MB 이하여야 합니다.',
  upload: '사진 업로드에 실패했습니다. 네트워크 상태를 확인하고 다시 시도해 주세요.',
  verify: '사진 업로드를 확인하지 못했습니다. 다시 시도해 주세요.',
  duplicate: '이미 접수된 요청입니다.',
  server: '요청을 접수하지 못했습니다. 잠시 후 다시 시도해 주세요.',
} as const;

const TYPES: Record<string, { mime: string; ext: string }> = {
  'image/jpeg': { mime: 'image/jpeg', ext: 'jpg' },
  'image/png': { mime: 'image/png', ext: 'png' },
  'image/webp': { mime: 'image/webp', ext: 'webp' },
  'image/heic': { mime: 'image/heic', ext: 'heic' },
};
const EXTENSIONS: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
};

export type PhotoMeta = { name: string; type: string; size: number };
export type PhotoPlan = { contentType: string; ext: string };
export type RequestFields = { requester: string; note: string; photos: PhotoPlan[] };

const length = (value: string) => [...value].length;

/** Browsers often report HEIC as an empty type; fall back to the extension only then. */
export function photoType(name: string, type: string): PhotoPlan | null {
  const known = TYPES[type];
  if (known) return { contentType: known.mime, ext: known.ext };
  if (type && type !== 'application/octet-stream') return null;
  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  const mime = name.includes('.') ? EXTENSIONS[extension] : undefined;
  return mime ? { contentType: mime, ext: TYPES[mime].ext } : null;
}

export function validateRequestFields(input: {
  requester: unknown;
  note: unknown;
  files: unknown;
}): { ok: true; value: RequestFields } | { ok: false; error: string } {
  const { requester, note = '', files } = input;
  if (
    typeof requester !== 'string' ||
    length(requester.trim()) < 1 ||
    length(requester.trim()) > 40
  )
    return { ok: false, error: REQUEST_MESSAGES.requester };
  if (typeof note !== 'string' || length(note) > 1000)
    return { ok: false, error: REQUEST_MESSAGES.note };
  if (!Array.isArray(files) || files.length < 1 || files.length > REQUEST_MAX_PHOTOS)
    return { ok: false, error: REQUEST_MESSAGES.count };
  const photos: PhotoPlan[] = [];
  for (const file of files as Partial<PhotoMeta>[]) {
    if (!file || typeof file.name !== 'string' || typeof file.type !== 'string')
      return { ok: false, error: REQUEST_MESSAGES.type };
    const plan = photoType(file.name, file.type);
    if (!plan) return { ok: false, error: REQUEST_MESSAGES.type };
    if (
      typeof file.size !== 'number' ||
      !Number.isFinite(file.size) ||
      file.size <= 0 ||
      file.size > REQUEST_MAX_PHOTO_BYTES
    )
      return { ok: false, error: REQUEST_MESSAGES.size };
    photos.push(plan);
  }
  return { ok: true, value: { requester: requester.trim(), note, photos } };
}

export function photoPaths(requestId: string, photos: PhotoPlan[]): string[] {
  return photos.map((photo, index) => `${requestId}/${index + 1}.${photo.ext}`);
}

/** Start of the current day in Korea Standard Time (UTC+9, no DST), as an ISO instant. */
export function kstDayStartISO(now: Date): string {
  const kst = new Date(now.getTime() + 9 * 3600e3);
  return new Date(
    Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()) - 9 * 3600e3,
  ).toISOString();
}
