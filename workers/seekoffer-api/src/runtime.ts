import type { AuthConfig } from './auth.ts';
import type { BootstrapConfig } from './identity-bootstrap.ts';
import type { CommercialConfig } from './payments/commercial-api.ts';
import type { AnalyticsConfig } from './analytics.ts';
import type { ReadBudgetConfig } from './d1-read-budget.ts';
import type { DownloadConfig } from './download-analytics.ts';
import type { WechatLedgerConfig } from './wechat-publications.ts';
import type { AccountDeletionConfig } from './account-deletion.ts';
import type { RefundConfig } from './payments/refund-api.ts';
import type { JsonReply } from './request-contract.ts';

export interface SnapshotEnv
  extends
    AuthConfig,
    BootstrapConfig,
    AnalyticsConfig,
    CommercialConfig,
    ReadBudgetConfig,
    DownloadConfig,
    WechatLedgerConfig,
    AccountDeletionConfig,
    RefundConfig {
  CORE: D1Database;
  MODE: 'local' | 'preview' | 'production';
  ALLOWED_ORIGINS: string;
  PREVIEW_ACCESS_TOKEN?: string;
  BUSINESS_WRITES_ENABLED?: string;
  PUBLIC_READ_ENABLED?: string;
  PAYMENT_PROCESSING_ENABLED?: string;
  OPERATIONS_WRITES_ENABLED?: string;
  JIANPAY_CLIENT_NO?: string;
  JIANPAY_MERCHANT_KEY?: string;
  INGEST_ENABLED?: string;
  SEEKOFFER_INGEST_SECRET?: string;
  NATIVE_OAUTH_CLIENT_ID?: string;
  EXTENSION_OAUTH_CLIENT_ID?: string;
  LICENSE_ENABLED?: string;
  LICENSE_ATTEMPTS_PER_DAY?: string;
  ACCOUNT_ENTITLEMENT_ENABLED?: string;
  ASSET_BUCKET?: R2Bucket;
  COMMERCE_LOCAL_PAYMENT_ENABLED?: string;
  COMMERCE_ORDER_IDEMPOTENCY_KEY?: string;
  COMMERCE_NOTIFY_URL?: string;
  COMMERCE_RETURN_ORIGIN?: string;
  FILL_SESSION_WRITES_ENABLED?: string;
}

export type VerifiedIdentity = {
  issuer: string;
  subject: string;
  sessionId?: string;
  factorVerificationAge?: unknown;
};
export type RequestContext = {
  env: SnapshotEnv;
  request: Request;
  path: string;
  response: JsonReply;
  identify: (bearer: string) => Promise<VerifiedIdentity>;
};
