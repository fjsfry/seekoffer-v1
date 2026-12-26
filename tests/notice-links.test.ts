import { describe, expect, it } from 'vitest';
import { baseNoticeProjects } from '../lib/notice-source';
import {
  buildNoticeDetailHref,
  getNoticeApplicationLink,
  getNoticeOriginalLink,
  homeNoticeReturnHref,
  homeNoticeSections,
  noticeListReturnHref,
  isLikelyApplicationOnlyLink
} from '../lib/notice-links';

describe('notice links', () => {
  it('uses a crawlable static route for notices included in the build snapshot', () => {
    const notice = baseNoticeProjects[0];
    expect(notice).toBeDefined();
    expect(buildNoticeDetailHref(notice.id, '/notices?type=夏令营')).toBe(
      `/notices/${encodeURIComponent(notice.id)}?returnTo=%2Fnotices%3Ftype%3D%E5%A4%8F%E4%BB%A4%E8%90%A5`
    );
  });

  it('keeps a compatibility route for newly synced notices before the next rebuild', () => {
    expect(buildNoticeDetailHref('remote-only-notice')).toBe('/notices/detail?id=remote-only-notice');
  });

  it('preserves a filtered page and notice anchor for both detail routes', () => {
    for (const id of [baseNoticeProjects[0].id, 'remote-only-notice']) {
      const back = `/notices?school=北京大学&page=2#notice-${id}`;
      const url = new URL(buildNoticeDetailHref(id, back), 'https://example.test');
      expect(noticeListReturnHref(url.searchParams.get('returnTo'))).toBe(back);
    }
    expect(noticeListReturnHref('/notices#notice-first')).toBe('/notices#notice-first');
    for (const bad of [null, '/notices/other', '/notices#invalid', '//example.com', '/admin']) {
      expect(noticeListReturnHref(bad)).toBe('/notices');
    }
  });

  it('returns home only for explicit board and list sections on either detail route', () => {
    for (const id of [baseNoticeProjects[0].id, 'remote-only-notice']) {
      for (const section of Object.values(homeNoticeSections)) {
        const url = new URL(buildNoticeDetailHref(id, section), 'https://example.test');
        expect(homeNoticeReturnHref(url.searchParams.get('returnTo'))).toBe(section);
      }
    }
    for (const from of [null, '/', '/notices', '/#home-board-x', '/#home-board?next=//example.org', '//example.org/#home-due', '/admin']) {
      expect(homeNoticeReturnHref(from)).toBeUndefined();
    }
  });

  it('separates an official notice page from an application form', () => {
    const notice = {
      sourceLink: 'https://example.edu.cn/admission/notice.html',
      applyLink: 'https://www.wjx.cn/vm/example.aspx'
    };
    expect(getNoticeOriginalLink(notice)).toBe(notice.sourceLink);
    expect(getNoticeApplicationLink(notice)).toBe(notice.applyLink);
    expect(isLikelyApplicationOnlyLink(notice.applyLink)).toBe(true);
  });
});
