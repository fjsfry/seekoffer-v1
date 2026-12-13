import { ApiError } from './auth.ts';
import {
  boundedBody,
  applicationFields,
  inputId,
  normalizedPatch,
  only,
  parseRow,
  profileFields,
  revision,
  type JsonReply
} from './request-contract.ts';
import { publicVisibility } from './notice-sql.ts';
import { createManualProject } from './manual-project.ts';
import { protectWorkbenchUpdate, assertWorkbenchOwner } from './workbench-compatibility.ts';
import { NOTICE_DETAIL_COLUMNS, mapNoticeRowToProject } from '../../../lib/notice-record';
import { APPLICATION_PAGE_SIZE, NOTICE_BATCH, SITE_ROUTES } from '../../../lib/site-contract';

// Only called after verified owner resolution. The by-IDs POST is a read and
// remains available when the deployment is in read-only mode.
export async function workspaceRoute(
  request: Request,
  db: D1Database,
  owner: string,
  path: string,
  canWrite: boolean,
  response: JsonReply
): Promise<Response | null> {
  const url = new URL(request.url);
  // This POST is a bounded read, including in read-only preview mode. One bind is
  // reserved for ownership; D1 allows 100 bound parameters in a statement.
  if (path === SITE_ROUTES.memberNoticesById && request.method === 'POST') {
    const body = await boundedBody(request, 32768);
    only(body, ['ids']);
    if (!Array.isArray(body.ids) || body.ids.length > NOTICE_BATCH.member)
      throw new ApiError(400, 'ID_BATCH_LIMIT');
    const ids = [...new Set(body.ids.map(inputId))];
    if (!ids.length) return response({ items: [], unavailableIds: [] });
    const rows = await db
      .prepare(
        'SELECT ' +
          NOTICE_DETAIL_COLUMNS.split(',')
            .map((c) => 'n.' + c)
            .join(',') +
          ' FROM main__applications a JOIN main__notices n ON n.id=a.project_id WHERE a.user_id=? AND n.id IN (' +
          ids.map(() => '?').join(',') +
          ') AND ((' +
          publicVisibility +
          ') OR (n.is_private=1 AND n.created_by=a.user_id AND n.admin_deleted_at IS NULL))'
      )
      .bind(owner, ...ids)
      .all<Record<string, unknown>>();
    const found = new Set(rows.results.map((r) => String(r.id)));
    return response({
      items: rows.results.map((r) => mapNoticeRowToProject(parseRow(r))),
      unavailableIds: ids.filter((id) => !found.has(id))
    });
  }
  if (request.method !== 'GET' && !canWrite) throw new ApiError(503, 'MIGRATION_READ_ONLY');
  if (path === SITE_ROUTES.manualProjects && request.method === 'POST')
    return response(await createManualProject(db, owner, await boundedBody(request, 16384)), 201);
  if (path === SITE_ROUTES.profile) {
    if (request.method === 'PUT') {
      const body = await boundedBody(request);
      only(body, ['expectedRevision', 'patch']);
      const changes = normalizedPatch(body.patch, profileFields);
      const expected = revision(body.expectedRevision),
        now = new Date().toISOString();
      const changed = await db
        .prepare(
          'UPDATE main__profiles SET ' +
            changes.map(([k]) => k + '=?').join(',') +
            ',sync_revision=sync_revision+1,updated_at=? WHERE id=? AND sync_revision=? RETURNING sync_revision'
        )
        .bind(...changes.map(([, v]) => v), now, owner, expected)
        .first();
      if (!changed) throw new ApiError(409, 'REVISION_CONFLICT');
      return response(changed);
    }
  }
  if (path === SITE_ROUTES.applications && request.method === 'GET') {
    const cursor = url.searchParams.get('after') || '';
    if (cursor) inputId(cursor);
    const rows = await db
      .prepare(
        'SELECT id,project_id,' +
          applicationFields.join(',') +
          ',sync_revision FROM main__applications WHERE user_id=? AND id>? ORDER BY id LIMIT ' +
          (APPLICATION_PAGE_SIZE + 1)
      )
      .bind(owner, cursor)
      .all<Record<string, unknown>>();
    const more = rows.results.length > APPLICATION_PAGE_SIZE;
    const items = rows.results.slice(0, APPLICATION_PAGE_SIZE);
    return response({ items: items.map(parseRow), nextCursor: more ? items.at(-1)?.id : null });
  }
  if (path === SITE_ROUTES.applications && request.method === 'POST') {
    const body = await boundedBody(request);
    only(body, ['projectId']);
    const project = inputId(body.projectId);
    const visible = await db
      .prepare(
        `SELECT id FROM main__notices n WHERE n.id=? AND ((${publicVisibility}) OR (n.is_private=1 AND n.created_by=? AND n.admin_deleted_at IS NULL))`
      )
      .bind(project, owner)
      .first();
    if (!visible) throw new ApiError(404, 'NOTICE_UNAVAILABLE');
    const current = await db
      .prepare('SELECT id,sync_revision FROM main__applications WHERE user_id=? AND project_id=?')
      .bind(owner, project)
      .first();
    if (current) return response(current);
    const created = await db
      .prepare(
        'INSERT INTO main__applications(id,user_id,project_id) VALUES(?,?,?) ON CONFLICT(user_id,project_id) DO UPDATE SET project_id=excluded.project_id RETURNING id,sync_revision'
      )
      .bind(crypto.randomUUID(), owner, project)
      .first();
    return response(created, 201);
  }
  if (path.startsWith(SITE_ROUTES.applications + '/')) {
    const id = inputId(decodeURIComponent(path.slice(SITE_ROUTES.applications.length + 1)));
    if (request.method === 'GET') {
      if (url.search) throw new ApiError(400, 'UNSUPPORTED_QUERY');
      const row = await db
        .prepare(
          'SELECT id,project_id,' +
            applicationFields.join(',') +
            ',sync_revision FROM main__applications WHERE user_id=? AND id=?'
        )
        .bind(owner, id)
        .first<Record<string, unknown>>();
      if (!row) throw new ApiError(404, 'APPLICATION_NOT_FOUND');
      return response(parseRow(row));
    }
    const body = await boundedBody(request);
    only(body, request.method === 'DELETE' ? ['expectedRevision'] : ['expectedRevision', 'patch']);
    const expected = revision(body.expectedRevision);
    if (request.method === 'PUT') {
      const changes = normalizedPatch(body.patch, applicationFields);
      const row = await db
        .prepare(
          'UPDATE main__applications SET ' +
            changes.map(([k]) => k + '=?').join(',') +
            ',sync_revision=sync_revision+1,updated_at=? WHERE user_id=? AND id=? AND sync_revision=? RETURNING id,sync_revision'
        )
        .bind(...changes.map(([, v]) => v), new Date().toISOString(), owner, id, expected)
        .first();
      if (!row) throw new ApiError(409, 'REVISION_CONFLICT');
      return response(row);
    }
    if (request.method === 'DELETE') {
      const row = await db
        .prepare('DELETE FROM main__applications WHERE user_id=? AND id=? AND sync_revision=? RETURNING id')
        .bind(owner, id, expected)
        .first();
      if (!row) throw new ApiError(409, 'REVISION_CONFLICT');
      return response({ deleted: true, id });
    }
  }
  if (path === SITE_ROUTES.workbench) {
    assertWorkbenchOwner(request, owner);
    if (request.method === 'GET') {
      const row = await db
        .prepare(
          'SELECT completed_todo_ids,custom_todos,mentor_contacts,sync_revision FROM main__workbench_states WHERE user_id=?'
        )
        .bind(owner)
        .first<Record<string, unknown>>();
      return response(row ? parseRow(row) : null);
    }
    if (request.method === 'PUT') {
      const body = await boundedBody(request, 512000);
      only(body, ['expectedRevision', 'completed_todo_ids', 'custom_todos', 'mentor_contacts']);
      const expected = body.expectedRevision === 0 ? 0 : revision(body.expectedRevision);
      for (const k of ['completed_todo_ids', 'custom_todos', 'mentor_contacts'])
        if (!Array.isArray(body[k])) throw new ApiError(400, 'ARRAY_REQUIRED');
      await protectWorkbenchUpdate(db, owner, expected as number, body);
      if (expected === 0) {
        const row = await db
          .prepare(
            'INSERT INTO main__workbench_states(user_id,completed_todo_ids,custom_todos,mentor_contacts) VALUES(?,?,?,?) RETURNING sync_revision'
          )
          .bind(
            owner,
            JSON.stringify(body.completed_todo_ids),
            JSON.stringify(body.custom_todos),
            JSON.stringify(body.mentor_contacts)
          )
          .first();
        return response(row, 201);
      }
      const row = await db
        .prepare(
          'UPDATE main__workbench_states SET completed_todo_ids=?,custom_todos=?,mentor_contacts=?,sync_revision=sync_revision+1,updated_at=? WHERE user_id=? AND sync_revision=? RETURNING sync_revision'
        )
        .bind(
          JSON.stringify(body.completed_todo_ids),
          JSON.stringify(body.custom_todos),
          JSON.stringify(body.mentor_contacts),
          new Date().toISOString(),
          owner,
          expected
        )
        .first();
      if (!row) throw new ApiError(409, 'REVISION_CONFLICT');
      return response(row);
    }
  }

  return null;
}
