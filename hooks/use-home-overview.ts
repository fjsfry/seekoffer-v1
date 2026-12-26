'use client';

import { useEffect, useState } from 'react';
import { clearPublicNoticeSearchCache, fetchPublicNoticeSearch } from '@/lib/public-notice-api';
import { fetchPublicOffers } from '@/lib/offers';
import type { NoticeSearchFilters } from '@/lib/notice-query';
import type { PublicNoticeSearchResponse } from '@/lib/public-notice-search';

const homeNoticeFilters: NoticeSearchFilters = {
  keyword: '',
  schoolName: '',
  region: '全部',
  majorKeyword: '',
  category: '全部',
  discipline: '全部',
  schoolRange: '全部',
  progress: '全部',
  deadlineQuick: '全部',
  fresh: '全部',
  publishDate: '',
  projectType: '全部',
  noticeKind: '全部',
  year: '2026',
  sortBy: 'publish'
};

export function useHomeOverview() {
  const [noticeOverview, setNoticeOverview] = useState<PublicNoticeSearchResponse | null>(null);
  const [noticesLoading, setNoticesLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [noticeLoadError, setNoticeLoadError] = useState(false);
  const [offerCount, setOfferCount] = useState<number | null>(null);
  const [offersLoading, setOffersLoading] = useState(true);

  function retryNotices() {
    if (noticesLoading) return;
    clearPublicNoticeSearchCache();
    setNoticesLoading(true);
    setNoticeLoadError(false);
    setRevision(value => value + 1);
  }

  useEffect(() => {
    let active = true;

    const controller = new AbortController();

    fetchPublicNoticeSearch(homeNoticeFilters, 1, {
      pageSize: 1,
      signal: controller.signal
    })
      .then((result) => {
        if (active) {
          setNoticeOverview(result);
          setNoticeLoadError(false);
        }
      })
      .catch((error: unknown) => {
        if (active && !(error instanceof DOMException && error.name === 'AbortError')) {
          setNoticeLoadError(true);
        }
      })
      .finally(() => {
        if (active) {
          setNoticesLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [revision]);

  useEffect(() => {
    let active = true;

    fetchPublicOffers()
      .then((rows) => {
        if (active) {
          setOfferCount(rows.length);
        }
      })
      .catch(() => {
        if (active) {
          setOfferCount(null);
        }
      })
      .finally(() => {
        if (active) {
          setOffersLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  return {
    noticeOverview,
    noticesLoading,
    retryNotices,
    noticeLoadError,
    offersLoading,
    offerCount,
    latestProjects: noticeOverview?.sideData.latestProjects ?? [],
    deadlineProjects: noticeOverview?.sideData.urgentProjects ?? [],
    hotCollegeStats: noticeOverview?.sideData.topColleges ?? []
  };
}
