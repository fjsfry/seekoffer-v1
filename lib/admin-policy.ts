// Shared navigation and server policy. Only the Worker authenticates a role.
export type AdminPermission = 'overview' | 'content' | 'users' | 'payments' | 'settings' | 'logs';
const permissions = {
  super_admin: ['overview', 'content', 'users', 'payments', 'settings', 'logs'],
  ops_manager: ['overview', 'content', 'users', 'payments', 'logs'],
  content_reviewer: ['overview', 'content'],
  readonly_admin: ['overview', 'payments', 'logs']
} satisfies Record<string, AdminPermission[]>;
export type AdminRole = keyof typeof permissions;

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === 'string' && Object.hasOwn(permissions, value);
}

export function adminCan(role: string, permission: AdminPermission) {
  if (!isAdminRole(role)) return false;
  const grants: AdminPermission[] = permissions[role];
  return grants.includes(permission);
}

export const adminRoutes = {
  '/admin/dashboard': ['数据概览', 'overview'],
  '/admin/notices': ['通知管理', 'content'],
  '/admin/notices/new': ['新建通知', 'content'],
  '/admin/offers': ['Offer 圈管理', 'content'],
  '/admin/payments': ['支付监控', 'payments'],
  '/admin/downloads': ['桌面下载', 'payments'],
  '/admin/users': ['用户管理', 'users'],
  '/admin/feedback': ['反馈举报', 'users'],
  '/admin/logs': ['操作日志', 'logs'],
  '/admin/settings': ['系统设置', 'settings']
} satisfies Record<string, [string, AdminPermission]>;

export function canVisitAdminRoute(role: string, route: string) {
  return Object.hasOwn(adminRoutes, route) && adminCan(role, adminRoutes[route as keyof typeof adminRoutes][1]);
}

export function adminReturnPath(value: string | null, role: string) {
  const path = value?.replace(/\/$/, '') ?? '';
  return canVisitAdminRoute(role, path) ? path : '/admin/dashboard';
}
