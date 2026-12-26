import type { PublicNoticeProject } from './application-model';
import { getDeadlineTimestamp } from './deadline-display';
import { getBeijingDateString } from './notice-query';

type DatedNotice = Pick<PublicNoticeProject, 'deadlineDate' | 'status'>;
const day = 86_400_000;
const beijingTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

// Keep the precision of the source. Date-only notices have no published time of day.
export function noticeTime(value: string, fallback = '待核对') {
  const timestamp = getDeadlineTimestamp(value);
  if (timestamp === Number.MAX_SAFE_INTEGER) return fallback;
  const date = new Date(timestamp);
  const localDate = getBeijingDateString(date);
  if (!/\d:\d{2}/.test(value)) return localDate;
  return `${localDate} ${beijingTime.format(date).replace(/:00$/, '')}`;
}

export function noticeTiming({ deadlineDate, status }: DatedNotice, now: number | null = Date.now()) {
  const timestamp = getDeadlineTimestamp(deadlineDate);
  const known = timestamp !== Number.MAX_SAFE_INTEGER;
  const date = known ? noticeTime(deadlineDate) : '';
  if (now === null) return { date, closed: false, tone: 'unknown', label: '' };
  const closed = status === '已截止' || status === '已结束' || status === '活动中' || (known && timestamp <= now);
  if (closed) {
    return { date, closed, tone: 'closed', label: status === '活动中' ? '活动中' : status === '已结束' ? '已结束' : '已截止' };
  }
  if (!known) return { date, closed, tone: 'unknown', label: '截止时间待核对' };
  if (status === '未开始') return { date, closed, tone: 'future', label: '未开始' };

  const remaining = timestamp - now;
  if (remaining <= day) {
    const today = getBeijingDateString(new Date(now));
    return { date, closed, tone: 'urgent', label: date.startsWith(today) ? '今天截止' : '24 小时内截止' };
  }
  if (remaining <= 7 * day) {
    return { date, closed, tone: remaining <= 3 * day ? 'urgent' : 'soon', label: `剩余 ${Math.ceil(remaining / day)} 天` };
  }
  return { date, closed, tone: 'open', label: '报名中' };
}

// Some historical records contain a serialized tag next to its plain-text value.
export function noticeLabels(tags: string[]) {
  return Array.from(new Set(tags.map(tag => tag.replace(/^\[['"]([^'"\]]+)['"]\]$/, '$1'))))
    .filter(tag => !tag.startsWith('['));
}
