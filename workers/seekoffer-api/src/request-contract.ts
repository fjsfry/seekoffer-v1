import { ApiError } from './auth.ts';

export type JsonReply = (body: unknown, status?: number, extra?: Record<string, string>) => Response;
export async function boundedBody(request: Request, max = 64 * 1024): Promise<Record<string, unknown>> {
  if (Number(request.headers.get('content-length') || 0) > max) throw new ApiError(413, 'PAYLOAD_TOO_LARGE');
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, 'BODY_REQUIRED');
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > max) {
      await reader.cancel();
      throw new ApiError(413, 'PAYLOAD_TOO_LARGE');
    }
    chunks.push(value);
  }
  const data = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    const parsed = JSON.parse(new TextDecoder().decode(data));
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error();
    return parsed;
  } catch {
    throw new ApiError(400, 'INVALID_JSON');
  }
}

export function inputId(value: unknown) {
  if (typeof value !== 'string' || !value || value.length > 180 || /[\u0000-\u001f]/.test(value))
    throw new ApiError(400, 'INVALID_ID');
  return value;
}
export function only(body: Record<string, unknown>, keys: readonly string[]) {
  if (Object.keys(body).some((k) => !keys.includes(k))) throw new ApiError(400, 'UNSUPPORTED_FIELD');
}
export const profileFields = [
  'nickname',
  'age',
  'undergraduate_school',
  'major',
  'grade',
  'target_major',
  'target_region'
] as const;
export const applicationFields = [
  'is_favorited',
  'my_status',
  'priority_level',
  'materials_progress',
  'cv_ready',
  'transcript_ready',
  'ranking_proof_ready',
  'recommendation_ready',
  'personal_statement_ready',
  'contact_supervisor_done',
  'submitted_at',
  'interview_time',
  'result_status',
  'my_notes',
  'custom_reminder_enabled'
] as const;
const boolFields = new Set([
  'is_favorited',
  'cv_ready',
  'transcript_ready',
  'ranking_proof_ready',
  'recommendation_ready',
  'personal_statement_ready',
  'contact_supervisor_done',
  'custom_reminder_enabled'
]);
export function normalizedPatch(input: unknown, allowed: readonly string[]) {
  if (!input || Array.isArray(input) || typeof input !== 'object') throw new ApiError(400, 'INVALID_PATCH');
  const body = input as Record<string, unknown>;
  only(body, allowed);
  const entries = Object.entries(body);
  if (!entries.length) throw new ApiError(400, 'EMPTY_PATCH');
  return entries.map(([key, value]) => {
    if (boolFields.has(key)) {
      if (typeof value !== 'boolean') throw new ApiError(400, 'INVALID_BOOLEAN');
      return [key, value ? 1 : 0] as const;
    }
    if (key === 'materials_progress') {
      if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 100)
        throw new ApiError(400, 'INVALID_PROGRESS');
      return [key, value] as const;
    }
    if (typeof value !== 'string' || value.length > (key === 'my_notes' ? 20000 : 500))
      throw new ApiError(400, 'INVALID_TEXT');
    return [key, value] as const;
  });
}
export function revision(value: unknown) {
  if (!Number.isSafeInteger(value) || Number(value) < 1) throw new ApiError(400, 'REVISION_REQUIRED');
  return value;
}
export function parseRow(row: Record<string, unknown>) {
  const value = { ...row };
  for (const k of [
    'tags',
    'materials_required',
    'encrypted_payload',
    'custom_todos',
    'completed_todo_ids',
    'mentor_contacts'
  ])
    if (typeof value[k] === 'string') value[k] = JSON.parse(value[k] as string);
  for (const k of boolFields) if (k in value) value[k] = Boolean(value[k]);
  if ('is_verified' in value) value.is_verified = Boolean(value.is_verified);
  return value;
}
