export type { AdminRole } from './admin-policy';

export type AdminMetric = {
  label: string;
  value: string;
  hint: string;
  tone: 'blue' | 'green' | 'amber' | 'rose' | 'purple' | 'slate';
};

export type TrendPoint = {
  date: string;
  users: number;
  notices: number;
  offers: number;
  applications: number;
};

export type AdminNoticeRow = {
  id: string;
  title: string;
  school: string;
  department: string;
  type: string;
  sourceUrl: string;
  submitter: string;
  submittedAt: string;
  deadline: string;
  status: '待审核' | '已发布' | '已驳回' | '已下架' | '已删除';
  views: number;
  saves: number;
  publishedAt?: string;
  applyUrl?: string;
  requirements?: string;
  remarks?: string;
  checkedAt?: string;
  verified?: boolean;
  reviewNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  deletedAt?: string;
};

export type AdminOfferRow = {
  id: string;
  user: string;
  avatar: string;
  contentType: 'offer' | 'discussion';
  title: string;
  category: string;
  content: string;
  official: boolean;
  sourceLabel: string;
  school: string;
  major: string;
  projectType: string;
  result: string;
  background: string;
  anonymous: boolean;
  submittedAt: string;
  status: '待审核' | '已通过' | '已驳回' | '已隐藏' | '已删除';
  reports: number;
  comments: number;
  follows: number;
};

export type AdminUserRow = {
  id: string;
  nickname: string;
  contact: string;
  registeredAt: string;
  lastActiveAt: string;
  noticeCount: number;
  offerCount: number;
  applicationCount: number;
  status: '正常' | '限制' | '封禁' | '已注销';
};

export type AdminFeedbackRow = {
  id: string;
  type: '反馈' | '举报';
  module: '通知内容' | 'Offer信息' | '系统功能' | '用户行为';
  user: string;
  content: string;
  submittedAt: string;
  status: '待处理' | '处理中' | '已解决' | '已关闭';
  handler: string;
};

export type AdminOperationLog = {
  id: string;
  operator: string;
  action: string;
  module: string;
  target: string;
  ip: string;
  result: '成功' | '失败';
  remark: string;
  createdAt: string;
};
