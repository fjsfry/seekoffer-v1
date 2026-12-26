import { describe, expect, it } from 'vitest';
import { noticeTime, noticeTiming, noticeLabels } from '../lib/notice-presentation';

const now = Date.parse('2026-06-01T12:00:00+08:00');
const at = (deadlineDate: string) => noticeTiming({ deadlineDate, status: '报名中' }, now);

describe('notice timing on the list and article', () => {
  it('shows clean labels without changing source tags', () => {
    const tags = ["['双非']", '工学', '工学', "['985','211']"];
    expect(noticeLabels(tags)).toEqual(['双非', '工学']);
    expect(tags).toHaveLength(4);
  });
  it('does not imply urgency or accepting applications when a date is missing', () => {
    expect(at('')).toMatchObject({ tone: 'unknown', date: '' });
    expect(at('待补充').label).toBe('截止时间待核对');
    expect(at('2026-06-30').tone).toBe('open');
  });
  it('distinguishes a Beijing calendar date from the next 24 hours', () => {
    expect(at('2026-06-01 12:00')).toMatchObject({ closed: true, tone: 'closed' });
    expect(at('2026-06-01 19:00')).toMatchObject({ tone: 'urgent', label: '今天截止' });
    expect(at('2026-06-01T18:00:00Z')).toMatchObject({ date: '2026-06-02 02:00', label: '24 小时内截止' });
    expect(at('2026-06-04 12:00')).toMatchObject({ tone: 'urgent', label: '剩余 3 天' });
    expect(at('2026-06-08 12:00').tone).toBe('soon');
    expect(at('2026-06-08 12:01').tone).toBe('open');
  });
  it('does not invent a time or lose the minutes at the top of the hour', () => {
    expect(noticeTime('2026-06-01')).toBe('2026-06-01');
    expect(noticeTime('2026-06-01 18:00')).toBe('2026-06-01 18:00');
    expect(noticeTime('2026-06-01 00:00:00')).toBe('2026-06-01 00:00');
    expect(noticeTime('2026-06-01T14:05:00.220Z')).toBe('2026-06-01 22:05');
  });
  it('honors explicit enrollment states independently of result order', () => {
    const deadlineDate = '2026-06-02 10:00';
    expect(noticeTiming({deadlineDate, status:'未开始'}, now).tone).toBe('future');
    expect(noticeTiming({deadlineDate, status:'已结束'}, now).closed).toBe(true);
    expect(noticeTiming({deadlineDate:'', status:'已截止'}, now).closed).toBe(true);
  });
});
