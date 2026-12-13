// Shared wire limits, not product quotas. Private lookups bind the owner as well.
export const NOTICE_BATCH = { public: 100, member: 99 } as const;
export const APPLICATION_PAGE_SIZE = 100;
export const APPLICATION_ACCESS = { freeLimit: null, applicationsUnlimited: true } as const;
export const PRODUCTION_API_ORIGIN = 'https://migration.seekoffer.com.cn';
export const SITE_ROUTES = {
  admin: '/v1/admin',
  notices: '/v1/notices',
  publicNoticesById: '/v1/notices/by-ids',
  memberNoticesById: '/v1/me/notices/by-ids',
  applications: '/v1/me/applications',
  manualProjects: '/v1/me/manual-projects',
  profile: '/v1/me/profile',
  workbench: '/v1/me/workbench',
  plans: '/v1/billing/plans',
  membership: '/v1/me/billing',
  downloadAttempt: '/v1/desktop-download-attempt'
} as const;
