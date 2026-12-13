import { ApiError } from './auth.ts';
import { boundedBody, only, inputId, parseRow, type JsonReply } from './request-contract.ts';
import { publicVisibility, noticeSql } from './notice-sql.ts';
import { liveSummary } from './notice-projection.ts';
import { NOTICE_DETAIL_COLUMNS, mapNoticeRowToProject } from '../../../lib/notice-record';
import { NOTICE_BATCH, SITE_ROUTES } from '../../../lib/site-contract';
import { publicNoticePage } from './public-notice-page.ts';
import {
  edgeCacheStore,
  edgeCacheHit,
  edgeCachePut,
  publicEdgeCache,
  publicNoticeCacheKey
} from './edge-cache.ts';

export async function noticeRoute(
  request: Request,
  db: D1Database,
  path: string,
  origin: string | null,
  requestId: string,
  response: JsonReply
): Promise<Response> {
  const url = new URL(request.url);
  if (path === SITE_ROUTES.notices && request.method === 'GET') {
    const edgeCache = edgeCacheStore(),
      cacheKey = publicNoticeCacheKey(request, origin),
      hit = await edgeCacheHit(edgeCache, cacheKey, requestId);
    if (hit) return hit;
    const now = Date.now();
    // The public page helper keeps the expensive count, facets and summary
    // queries in D1's shared bounded-staleness cache. Each browser request now reads only
    // the requested page instead of hydrating the entire notice catalogue.
    const result = await publicNoticePage(db, url.searchParams, now);
    const fresh = response(result.body, 200, {
      'X-Notice-Version': result.version,
      'X-Count-Cache': result.cache.count,
      'X-Metadata-Cache': result.cache.metadata,
      'X-Rows-Cache': result.cache.rows
    });
    // Public notice data changes through the ingestion job, so a short edge
    // TTL keeps normal browsing off D1 while allowing updates to appear
    // within a few minutes.
    const ttl = noticeSql(url.searchParams, now).cacheMilliseconds === 60000 ? 30 : 300;
    return edgeCachePut(edgeCache, cacheKey, fresh, Math.min(ttl, 60), ttl);
  }
  if (path === SITE_ROUTES.publicNoticesById && request.method === 'POST') {
    const body = await boundedBody(request, 32768);
    only(body, ['ids']);
    if (!Array.isArray(body.ids) || body.ids.length > NOTICE_BATCH.public)
      throw new ApiError(400, 'ID_BATCH_LIMIT');
    const ids = [...new Set(body.ids.map(inputId))];
    if (!ids.length) return response({ items: [], source: 'd1' });
    const rows = await db
      .prepare(
        'SELECT n.catalog_projection FROM main__notices n INDEXED BY sqlite_autoindex_main__notices_1 WHERE ' +
          publicVisibility +
          ' AND n.catalog_projection IS NOT NULL AND n.id IN (' +
          ids.map(() => '?').join(',') +
          ')'
      )
      .bind(...ids)
      .all<{ catalog_projection: string }>();
    return response({
      items: rows.results.map((r) => liveSummary(JSON.parse(r.catalog_projection))),
      source: 'd1'
    });
  }
  if (path.startsWith('/v1/notices/') && request.method === 'GET') {
    const edgeCache = edgeCacheStore(),
      cacheKey = publicEdgeCache(request, origin, 'notice-detail'),
      hit = await edgeCacheHit(edgeCache, cacheKey, requestId);
    if (hit) return hit;
    const id = inputId(
      path === '/v1/notices/detail'
        ? url.searchParams.get('id')
        : decodeURIComponent(path.slice('/v1/notices/'.length))
    );
    const row = await db
      .prepare('SELECT ' + NOTICE_DETAIL_COLUMNS + ' FROM main__notices n WHERE n.id=? AND ' + publicVisibility)
      .bind(id)
      .first<Record<string, unknown>>();
    if (!row) throw new ApiError(404, 'NOTICE_UNAVAILABLE');
    return edgeCachePut(edgeCache, cacheKey, response(mapNoticeRowToProject(parseRow(row))), 60, 300);
  }

  throw new ApiError(405, 'METHOD_NOT_ALLOWED');
}
