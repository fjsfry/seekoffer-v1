import { afterEach, expect, it, vi } from 'vitest';
vi.mock('../lib/notice-source', () => ({ baseNoticeProjects: [] }));
vi.mock('../lib/cloudflare-api', async () => {
  const actual = await vi.importActual<typeof import('../lib/cloudflare-api')>('../lib/cloudflare-api');
  return { ...actual, cloudflareRequest: vi.fn() };
});
import { cloudflareRequest, CloudflareApiError } from '../lib/cloudflare-api';
import { fetchPublicNoticeSearch, clearPublicNoticeSearchCache } from '../lib/public-notice-api';
import { buildPublicNoticeSearchResult } from '../lib/public-notice-search';
import { mapNoticeRowToProject } from '../lib/notice-record';
import type { NoticeSearchFilters } from '../lib/notice-query';
const request = vi.mocked(cloudflareRequest);
const filters: NoticeSearchFilters = { keyword: '', schoolName: '', region: '全部', majorKeyword: '', category: '全部', discipline: '全部', schoolRange: '全部', progress: '全部', deadlineQuick: '全部', fresh: '全部', publishDate: '', projectType: '全部', noticeKind: '全部', year: '2026', sortBy: 'publish' };
it('keeps recent publications visible after closing and does not offer them as upcoming deadlines', () => {
  const closed = mapNoticeRowToProject({
    id: 'closed', schoolName: '甲校', projectName: '甲项目', year: 2026,
    publishDate: '2026-05-06', deadlineDate: '2026-05-07'
  })!;
  const open = { ...closed, id: 'open', publishDate: '2026-05-04', deadlineDate: '2026-05-10' };
  const input = [{ ...closed, deadlineLevel: 'future' as const, status: '报名中' as const }, open];
  const result = buildPublicNoticeSearchResult(input, filters, {
    now: new Date('2026-05-09T08:00:00+08:00'), page: 1, pageSize: 16, source: 'bundled'
  });
  expect(result.sideData.latestProjects.map(row => row.id)).toEqual(['closed', 'open']);
  expect(result.sideData.latestProjects[0].deadlineLevel).toBe('expired');
  expect(result.sideData.urgentProjects.map(row => row.id)).toEqual(['open']);
  expect(input[0].deadlineLevel).toBe('future');
});

function livePage(id: string) {
  const page = buildPublicNoticeSearchResult([], filters, { page: 1, pageSize: 16, source: 'cloudflare' });
  return { ...page, source: 'd1', items: [{ id, projectName: id, tags: [] }], pagination: { ...page.pagination, total: 1, totalPages: 1 } };
}
afterEach(() => { vi.restoreAllMocks(); request.mockReset(); clearPublicNoticeSearchCache(); });

it('fallback expires after 30 seconds instead of hiding recovered service for five minutes', async () => {
  let now = Date.now(); vi.spyOn(Date, 'now').mockImplementation(() => now);
  request.mockRejectedValueOnce(new CloudflareApiError(503, 'READ_BUDGET_EXHAUSTED'));
  const old = await fetchPublicNoticeSearch({ ...filters, keyword: 'recovery' }, 1);
  expect(old.source).toBe('bundled'); expect(old.fallbackReason).toBe('busy');
  now += 31000;
  request.mockResolvedValueOnce({ ...old, source: 'd1', servedAt: new Date(now).toISOString(), fallbackReason: undefined });
  const fresh = await fetchPublicNoticeSearch({ ...filters, keyword: 'recovery' }, 1);
  expect(fresh.source).toBe('cloudflare'); expect(request).toHaveBeenCalledTimes(2);
});

it('manual refresh retains the same query last good page during a temporary outage', async () => {
  const data = livePage('live-notice');
  request.mockResolvedValueOnce(data);
  await fetchPublicNoticeSearch({ ...filters, keyword: 'last-good' }, 1);
  clearPublicNoticeSearchCache(); request.mockRejectedValueOnce(new TypeError('network'));
  const stale = await fetchPublicNoticeSearch({ ...filters, keyword: 'last-good' }, 1);
  expect(stale.source).toBe('cloudflare'); expect(stale.stale).toBe(true);
  expect(stale.items[0].id).toBe('live-notice'); expect(stale.servedAt).toBe(data.servedAt);
});

it('invalid queries and aborted requests do not get disguised as successful offline search', async () => {
  request.mockRejectedValueOnce(new CloudflareApiError(400, 'INVALID_FILTER'));
  await expect(fetchPublicNoticeSearch({ ...filters, keyword: 'invalid' }, 1)).rejects.toThrow('INVALID_FILTER');
  await expect(fetchPublicNoticeSearch(filters, 1, { signal: AbortSignal.abort() })).rejects.toThrow();
});

it('coalesces identical reads without letting one cancelled view abort another', async () => {
  const c = new AbortController();
  const query = { ...filters, keyword: 'same-flight' };
  request.mockResolvedValueOnce(livePage('fresh'));
  const first = fetchPublicNoticeSearch(query, 1, { signal: c.signal });
  const second = fetchPublicNoticeSearch(query, 1);
  c.abort();
  await expect(first).rejects.toMatchObject({ name: 'AbortError' });
  expect((await second).items[0].id).toBe('fresh');
  expect(request).toHaveBeenCalledTimes(1);
});

it('handles the transport’s actual status zero offline failure', async () => {
  request.mockRejectedValueOnce(new CloudflareApiError(0, 'NETWORK_UNAVAILABLE'));
  const result = await fetchPublicNoticeSearch({ ...filters, keyword: 'offline' }, 1);
  expect(result).toMatchObject({ source: 'bundled', fallbackReason: 'network' });
});

it('an invalidated in-flight result cannot replace the refreshed page', async () => {
  const query = { ...filters, keyword: 'race' };
  let finish!: (v: unknown) => void;
  request.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const old = fetchPublicNoticeSearch(query, 1);
  await Promise.resolve();
  clearPublicNoticeSearchCache();
  request.mockResolvedValueOnce(livePage('fresh'));
  await fetchPublicNoticeSearch(query, 1);
  finish(livePage('old'));
  await old;
  expect((await fetchPublicNoticeSearch(query, 1)).items[0].id).toBe('fresh');
});

it('refuses a partial page before caching or rendering it', async () => {
  request.mockResolvedValueOnce({ ...livePage('bad'), sideData: {} });
  const result = await fetchPublicNoticeSearch({ ...filters, keyword: 'partial' }, 1);
  expect(result.source).toBe('bundled');
  expect(result.items).toEqual([]);
});

it('does not retry or use the historical catalog after an explicit detail denial', async () => {
  const { fetchPublicNoticeById } = await import('../lib/public-notice-api');
  request.mockRejectedValueOnce(new CloudflareApiError(404, 'NOTICE_UNAVAILABLE'));
  await expect(fetchPublicNoticeById('removed')).resolves.toBeNull();
  expect(request).toHaveBeenCalledOnce();
});

it('matches a chosen school exactly without changing free-text or old partial links', () => {
  const rows = [
    ['中国科学院', '研究所', '报名中'],
    ['中国科学院大学', '研究所', '报名中'],
    ['中国科学技术大学', '中国科学院联合培养中心', '报名中'],
    ['中国科学院', '理学院', '未开始']
  ].map(([schoolName, departmentName, status], i) => mapNoticeRowToProject({
    id: 'school-' + i, year: 2026, projectType: '夏令营', projectName: '2026年夏令营申请通知',
    publishDate: '2026-02-01', deadlineDate: '2099-03-01', schoolName, departmentName, status
  })!);
  const search = (change: Partial<NoticeSearchFilters>) => buildPublicNoticeSearchResult(rows, { ...filters, ...change }, {
    page: 1, pageSize: 16, source: 'bundled', now: new Date('2026-04-01T00:00:00+08:00')
  });
  const selection = { schoolName: '中国科学院', schoolMatch: 'exact', projectType: '夏令营' } as const;
  const result = search(selection);
  expect(result.items.map(row => row.schoolName)).toEqual(['中国科学院', '中国科学院']);
  expect(result.sideData.topColleges.find(item => item.schoolName === '中国科学院')).toMatchObject({ total: 2, summer: 2, active: 1 });
  expect(search({ ...selection, progress: '报名中' }).pagination.total).toBe(1);
  expect(search({ schoolName: '中国科学院' }).pagination.total).toBe(4);
  expect(search({ keyword: '中国科学院' }).pagination.total).toBe(4);
});

it('caches exact and legacy school requests independently', async () => {
  request.mockResolvedValueOnce(livePage('fuzzy')).mockResolvedValueOnce(livePage('exact'));
  const query = { ...filters, schoolName: '中国科学院' };
  await fetchPublicNoticeSearch(query, 1);
  const exact = await fetchPublicNoticeSearch({ ...query, schoolMatch: 'exact' }, 1);
  expect(exact.items[0].id).toBe('exact');
  expect(request.mock.calls[0][0]).not.toContain('schoolMatch');
  expect(request.mock.calls[1][0]).toContain('schoolMatch=exact');
});

it('keeps exact school pagination on Workers without schoolMatch', async () => {
  const data = livePage('one');
  const rows = ['中国科学院', '中国科学院大学', '中国科学院'].map((schoolName,i) =>
    ({ ...data.items[0], schoolName, id: String(i) }));
  request.mockRejectedValueOnce(new CloudflareApiError(400, 'UNKNOWN_OR_DUPLICATE_FILTER'))
    .mockResolvedValueOnce({ ...data, items: rows, pagination: { page: 1, pageSize: 1000, total: 3, totalPages: 1 } });
  const query = { ...filters, schoolName: '中国科学院', schoolMatch: 'exact' as const };
  const first = await fetchPublicNoticeSearch(query, 1, {pageSize: 1});
  const second = await fetchPublicNoticeSearch(query, 2, {pageSize: 1});
  expect(first.pagination.total).toBe(2);
  expect(second.items.map(item => item.id)).toEqual(['2']);
  expect(request.mock.calls[1][0]).not.toContain('schoolMatch');
  expect(request).toHaveBeenCalledTimes(2);
});
