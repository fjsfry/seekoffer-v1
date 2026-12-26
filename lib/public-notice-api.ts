import { createKeyedRequestCache } from './keyed-request-cache';
import { readNoticeBatches } from './workspace-api';
import { SITE_ROUTES } from './site-contract';
import { CloudflareApiError, cloudflareRequest } from './cloudflare-api';
import { buildPublicNoticeSearchResult, type PublicNoticeSearchResponse } from './public-notice-search';
import { getDisplaySchoolName } from './notice-display';
import { filterMainNoticeProjects } from './notice-quality';
import { toNoticeListItem, type NoticeListItem } from './notice-record';
import type { NoticeSearchFilters } from './notice-query';
import type { PublicNoticeProject } from './application-model';

export type PublicNoticeDataSource = 'cloudflare' | 'bundled';

type NoticeByIdsResponse = {
  items: NoticeListItem[];
  source: PublicNoticeDataSource;
};

type DeadlineNoticeResponse = {
  items: NoticeListItem[];
  source: PublicNoticeDataSource;
  servedAt: string;
  stale?: boolean;
};

type RemoteNoticeSearchResponse = Omit<PublicNoticeSearchResponse, 'source'> & {
  source?: string;
};

function validPage(page: RemoteNoticeSearchResponse) {
  const { pagination, stats, sideData, facets } = page ?? {};
  const nonNegative = (value: number) => Number.isSafeInteger(value) && value >= 0;
  const notices = (items: NoticeListItem[]) =>
    Array.isArray(items) &&
    items.every(
      (item) =>
        typeof item?.id === 'string' && item.id && typeof item.projectName === 'string' && Array.isArray(item.tags)
    );
  return (
    notices(page?.items) &&
    Number.isFinite(Date.parse(page.servedAt)) &&
    nonNegative(pagination?.total) &&
    nonNegative(pagination.page) &&
    pagination.page >= 1 &&
    nonNegative(pagination.totalPages) &&
    pagination.totalPages >= pagination.page &&
    nonNegative(pagination.pageSize) &&
    pagination.pageSize > 0 &&
    page.items.length <= pagination.pageSize &&
    nonNegative(stats?.total2026) &&
    nonNegative(stats.todayUpdates) &&
    nonNegative(stats.deadlineWithin3Days) &&
    notices(sideData?.urgentProjects) &&
    notices(sideData.latestProjects) &&
    Array.isArray(sideData.topColleges) &&
    Array.isArray(sideData.todaySchoolUpdates?.rows) &&
    [facets?.schools, facets?.regions, facets?.categories, facets?.disciplines, facets?.collegeStats].every(
      Array.isArray
    )
  );
}

const searchCache = createKeyedRequestCache<PublicNoticeSearchResponse>(5 * 60_000, 40);

function mayUseFallback(error: unknown) {
  if (error instanceof CloudflareApiError) {
    return [0, 402, 429].includes(error.status) || error.status >= 500;
  }
  return error instanceof TypeError;
}

// Cancellation belongs to a single subscriber, not the shared network read.
function subscribe<T>(request: Promise<T>, signal?: AbortSignal) {
  if (!signal) return request;
  return new Promise<T>((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    request.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
  });
}

function buildNoticeSearchParams(filters: NoticeSearchFilters, page: number, pageSize: number) {
  const params = new URLSearchParams();
  const values: Array<[string, string]> = [
    ['page', String(page)],
    ['pageSize', String(pageSize)],
    ['year', filters.year],
    ['sort', filters.sortBy],
    ['q', filters.keyword],
    ['school', filters.schoolName],
    ['schoolMatch', filters.schoolName && filters.schoolName !== '全部' ? filters.schoolMatch ?? '' : ''],
    ['region', filters.region],
    ['major', filters.majorKeyword],
    ['category', filters.category],
    ['discipline', filters.discipline],
    ['range', filters.schoolRange],
    ['status', filters.progress],
    ['deadline', filters.deadlineQuick],
    ['fresh', filters.fresh],
    ['date', filters.publishDate],
    ['type', filters.projectType],
    ['kind', filters.noticeKind]
  ];

  values.forEach(([key, value]) => {
    if (value && (value !== '全部' || key === 'year')) params.set(key, value);
  });

  return params;
}

async function bundledCatalog() {
  const { baseNoticeProjects } = await import('./notice-source');
  return filterMainNoticeProjects(baseNoticeProjects);
}

async function buildBundledSearchResult(filters: NoticeSearchFilters, page: number, pageSize: number) {
  return buildPublicNoticeSearchResult(await bundledCatalog(), filters, {
    page,
    pageSize,
    source: 'bundled'
  });
}

// Older production Workers only support substring searches. Preserve exact school
// counts and ordering while deploying the UI independently of the Worker.
const schoolCache = createKeyedRequestCache<RemoteNoticeSearchResponse>(300_000, 4);
let legacyUntil = 0;

async function readNoticePage(key: string, filters: NoticeSearchFilters, page: number, pageSize: number) {
  const exact = filters.schoolMatch === 'exact' && filters.schoolName && filters.schoolName !== '全部';
  if (!exact || Date.now() >= legacyUntil) {
    try {
      return await cloudflareRequest<RemoteNoticeSearchResponse>(SITE_ROUTES.notices + '?' + key);
    } catch (error) {
      if (!exact || !(error instanceof CloudflareApiError) || error.status !== 400 ||
          error.code !== 'UNKNOWN_OR_DUPLICATE_FILTER') throw error;
      legacyUntil = Date.now() + 300_000;
    }
  }
  const params = buildNoticeSearchParams(filters, 1, 1000);
  params.delete('schoolMatch');
  const cacheKey = params.toString();
  const cached = schoolCache.get(cacheKey);
  const result = cached && schoolCache.isFresh(cacheKey) ? cached.value : await schoolCache.request(cacheKey, async () => {
    const school = getDisplaySchoolName(filters.schoolName).toLowerCase();
    const items: NoticeListItem[] = [];
    const read = async (n: number) => {
      params.set('page', String(n));
      const data = await cloudflareRequest<RemoteNoticeSearchResponse>(SITE_ROUTES.notices + '?' + params);
      if (!validPage(data) || data.pagination.page !== n || data.pagination.totalPages > 12) {
        throw new CloudflareApiError(502, 'INVALID_RESPONSE');
      }
      items.push(...data.items.filter(row => getDisplaySchoolName(row.schoolName).toLowerCase() === school));
      return data;
    };
    const first = await read(1);
    for (let n = 2; n <= first.pagination.totalPages; n++) await read(n);
    return { ...first, items };
  });
  const total = result.items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(page, totalPages);
  return { ...result, items: result.items.slice((current - 1) * pageSize, current * pageSize),
    pagination: { page: current, pageSize, total, totalPages } };
}

export function clearPublicNoticeSearchCache() {
  schoolCache.invalidate();
  legacyUntil = 0;
  searchCache.invalidate();
}

export async function fetchPublicNoticeSearch(
  filters: NoticeSearchFilters,
  page: number,
  options: { pageSize?: number; signal?: AbortSignal } = {}
) {
  options.signal?.throwIfAborted();
  const pageSize = options.pageSize || 16;
  const key = buildNoticeSearchParams(filters, page, pageSize).toString();
  const cached = searchCache.get(key);
  if (
    cached &&
    (cached.value.source === 'bundled' || cached.value.stale
      ? Date.now() - cached.syncedAt < 30_000
      : searchCache.isFresh(key))
  )
    return cached.value;

  return subscribe(
    searchCache.request(key, async () => {
      try {
        const result = await readNoticePage(key, filters, page, pageSize);
        if (!validPage(result)) {
          throw new CloudflareApiError(502, 'INVALID_RESPONSE');
        }
        return { ...result, source: 'cloudflare' as const };
      } catch (error) {
        if (!mayUseFallback(error)) throw error;
        const fallbackReason =
          error instanceof CloudflareApiError &&
          ['READ_BUDGET_EXHAUSTED', 'PUBLIC_REFRESH_IN_PROGRESS'].includes(error.code || '')
            ? ('busy' as const)
            : error instanceof CloudflareApiError && error.status === 402
              ? ('quota' as const)
              : ('network' as const);
        const last = cached?.value;
        return last?.source === 'cloudflare' && Date.now() - Date.parse(last.servedAt) < 600_000
          ? { ...last, stale: true, fallbackReason }
          : { ...(await buildBundledSearchResult(filters, page, pageSize)), fallbackReason };
      }
    }),
    options.signal
  );
}

export async function fetchPublicNoticesByIds(ids: string[], signal?: AbortSignal): Promise<NoticeByIdsResponse> {
  if (signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
  const wanted = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  const items: NoticeListItem[] = [];
  const remaining = new Set(wanted);
  try {
    for await (const batch of readNoticeBatches(wanted, undefined, signal)) {
      for (const id of batch.requestedIds) remaining.delete(id);
      items.push(...(batch.items as NoticeListItem[]));
    }
    return { items, source: 'cloudflare' };
  } catch (error) {
    if (signal?.aborted || !mayUseFallback(error)) throw error;
    const fallback = (await bundledCatalog()).filter((row) => remaining.has(row.id)).map(toNoticeListItem);
    return { items: [...items, ...fallback], source: 'bundled' };
  }
}

export async function fetchPublicDeadlineNotices(signal?: AbortSignal): Promise<DeadlineNoticeResponse> {
  const result = await fetchPublicNoticeSearch(
    {
      keyword: '',
      schoolName: '',
      region: '全部',
      majorKeyword: '',
      category: '全部',
      discipline: '全部',
      schoolRange: '全部',
      progress: '报名中',
      deadlineQuick: 'within7days',
      fresh: '全部',
      publishDate: '',
      projectType: '全部',
      noticeKind: '全部',
      year: '2026',
      sortBy: 'deadline'
    },
    1,
    { pageSize: 1000, signal }
  );

  return {
    items: result.items,
    source: result.source,
    servedAt: result.servedAt,
    stale: result.stale
  };
}

export async function fetchPublicNoticeById(id: string, signal?: AbortSignal) {
  const normalizedId = id.trim();
  if (!normalizedId) return null;

  try {
    const notice = await cloudflareRequest<PublicNoticeProject>(
      `${SITE_ROUTES.notices}/${encodeURIComponent(normalizedId)}`,
      { signal, cache: 'no-cache' }
    );
    if (
      notice?.id !== normalizedId ||
      !Array.isArray(notice.tags) ||
      !Array.isArray(notice.materialsRequired) ||
      !Array.isArray(notice.changeLog) ||
      !Array.isArray(notice.historyRecords)
    ) {
      throw new CloudflareApiError(502, 'INVALID_RESPONSE');
    }
    return notice;
  } catch (error) {
    if (error instanceof CloudflareApiError && [401, 403, 404].includes(error.status)) return null;
    if (signal?.aborted || !mayUseFallback(error)) throw error;
    const local = (await bundledCatalog()).find((item) => item.id === normalizedId);
    if (!local) throw error;
    return local;
  }
}
