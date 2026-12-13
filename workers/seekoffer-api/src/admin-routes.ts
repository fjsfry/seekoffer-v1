import { ApiError, recentlyVerified } from './auth.ts';
import { boundedBody } from './request-contract.ts';
import { SITE_ROUTES } from '../../../lib/site-contract';
import { requireSnapshotAdmin, adminAction } from './admin.ts';
import { refundAction } from './payments/refund-api.ts';
import { processAccountDeletion } from './account-deletion-execution.ts';
import { resolveSnapshotOwner } from './snapshot-owner.ts';
import type { RequestContext } from './runtime.ts';

export async function adminRoute(
  { request, path, env, response, identify }: RequestContext,
  clerkFetch: typeof fetch
) {
  const deletion = path === SITE_ROUTES.admin + '/account-deletions';
  const refund = path === SITE_ROUTES.admin + '/refunds';
  if (!deletion && !refund && path !== SITE_ROUTES.admin) throw new ApiError(404, 'NOT_FOUND');
  if (request.method !== 'POST' && !(deletion && request.method === 'GET'))
    throw new ApiError(405, 'METHOD_NOT_ALLOWED');
  const bearer = request.headers.get('authorization') || '';
  if (!bearer.startsWith('Bearer ')) throw new ApiError(401, 'AUTH_REQUIRED');
  const identity = await identify(bearer.slice(7));
  const owner = await resolveSnapshotOwner(env.CORE, identity);
  const admin = await requireSnapshotAdmin(env.CORE, owner, identity, env, clerkFetch);
  const writes =
    env.MODE !== 'preview' &&
    env.BUSINESS_WRITES_ENABLED === 'true' &&
    (env.MODE === 'local' || env.OPERATIONS_WRITES_ENABLED === 'true');

  if (deletion) {
    const url = new URL(request.url);
    if (admin.role !== 'super_admin') throw new ApiError(403, 'SUPER_ADMIN_REQUIRED');
    if (request.method === 'GET') {
      if (env.ACCOUNT_DELETION_REQUESTS_ENABLED !== 'true')
        throw new ApiError(503, 'ACCOUNT_DELETION_MAINTENANCE');
      const after = url.searchParams.get('after') || '';
      if ([...url.searchParams.keys()].some((k) => k !== 'after') || (after && !/^[0-9a-f-]{36}$/i.test(after)))
        throw new ApiError(400, 'INVALID_CURSOR');
      const rows = await env.CORE.prepare(
        'SELECT request_id AS requestId,legacy_user_id AS userId,state,requested_at AS requestedAt FROM _account_deletion_requests WHERE request_id>? ORDER BY request_id LIMIT 21'
      )
        .bind(after)
        .all<{ requestId: string; userId: string; state: string; requestedAt: string }>();
      return response({
        items: rows.results.slice(0, 20),
        nextCursor: rows.results.length > 20 ? rows.results[19].requestId : null
      });
    }
    if (
      env.MODE === 'preview' ||
      env.BUSINESS_WRITES_ENABLED !== 'true' ||
      (env.MODE !== 'local' && env.OPERATIONS_WRITES_ENABLED !== 'true')
    )
      throw new ApiError(503, 'ACCOUNT_DELETION_EXECUTION_DISABLED');
    return response(
      await processAccountDeletion(
        env.CORE,
        await boundedBody(request, 1024),
        { role: admin.role, recentlyVerified: recentlyVerified(identity) },
        env,
        clerkFetch
      )
    );
  }

  if (refund) {
    const body = await boundedBody(request, 4096);
    if (body.action !== 'status' && !writes) throw new ApiError(503, 'REFUNDS_DISABLED');
    return response(
      await refundAction(
        env.CORE,
        body,
        { userId: owner, role: admin.role, recentlyVerified: recentlyVerified(identity) },
        env,
        clerkFetch
      )
    );
  }
  return response(await adminAction(env.CORE, admin, await boundedBody(request, 100000), writes, env, clerkFetch));
}
