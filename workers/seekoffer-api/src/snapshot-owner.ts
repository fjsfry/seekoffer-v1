import { ApiError } from './auth.ts';
export const MAIN = 'mnotoltpythkayguhnrk';

export async function resolveSnapshotOwner(
  db: D1Database,
  identity: { issuer: string; subject: string },
  now = Date.now()
) {
  const row = await db
    .prepare(
      `SELECT u.id,u.banned_until,u.deleted_at,u.email_confirmed_at,m.status AS moderation_status
    FROM _identity_links l JOIN main__auth_subjects u ON u.id=l.legacy_user_id
    LEFT JOIN main__user_moderation m ON m.user_id=u.id
    WHERE l.issuer=? AND l.subject=? AND l.legacy_project_ref=?`
    )
    .bind(identity.issuer, identity.subject, MAIN)
    .first<{
      id: string;
      banned_until: string | null;
      deleted_at: string | null;
      email_confirmed_at: string | null;
      moderation_status: string | null;
    }>();
  if (!row) throw new ApiError(403, 'IDENTITY_MAPPING_REQUIRED');
  if (
    row.deleted_at ||
    (row.banned_until && Date.parse(row.banned_until) > now) ||
    ['blocked', 'banned', 'disabled', 'deleted'].includes(row.moderation_status || '')
  )
    throw new ApiError(403, 'ACCOUNT_BLOCKED');
  if (!row.email_confirmed_at) throw new ApiError(403, 'EMAIL_VERIFICATION_REQUIRED');
  return row.id;
}
