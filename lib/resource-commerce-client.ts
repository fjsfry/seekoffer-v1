import { CloudflareApiError, siteRequest } from './site-http';

export type ResourceProduct = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  coverUrl: string | null;
  amountCents: number;
  currency: string;
  version: number;
  features: string[];
  files: Array<{ id: string; filename: string; contentType: string; byteSize: number | null; deliveryType: 'download' | 'external_link' }>;
  fileCount: number;
};

export type ResourceOrder = {
  orderNo: string;
  status: string;
  title: string;
  productSlug: string | null;
  amountCents: number;
  currency: string;
  createdAt: string;
  expiresAt: string;
  paidAt: string | null;
  fulfilledAt: string | null;
  payment: {
    id: string;
    status: string;
    payMethod: string;
    providerOrderId: string | null;
    payUrl: string | null;
    payQrcodeUrl: string | null;
    expiresAt: string;
  } | null;
  delivery: { files: ResourceProduct['files'] } | null;
  accessMode: string | null;
};

export class ResourceCommerceError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, code?: string, readonly requestId = '') {
    super(code || 'RESOURCE_COMMERCE_REQUEST_FAILED');
    this.name = 'ResourceCommerceError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(
  path: string, init: RequestInit = {},
  decode: (response: Response) => Promise<T> = response => response.json(),
  timeoutMs = 12000
) {
  try {
    return await siteRequest(path, init, decode, timeoutMs);
  } catch (error) {
    if (error instanceof CloudflareApiError) throw new ResourceCommerceError(error.status, error.code, error.requestId);
    throw error;
  }
}

export function createResourceRequestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return `web-${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

export function saveResourceOrderAccess(orderNo: string, accessToken: string) {
  if (typeof window === 'undefined') return;
  const current = readResourceOrderAccesses();
  const next = [{ orderNo, accessToken, savedAt: new Date().toISOString() }, ...current.filter(item => item.orderNo !== orderNo)].slice(0, 12);
  try {
    window.localStorage.setItem('seekoffer-resource-order-access', JSON.stringify(next));
    if (readResourceOrderAccess(orderNo)?.accessToken !== accessToken) throw new Error('Missing access');
  } catch {
    throw new ResourceCommerceError(0, 'ORDER_RECEIPT_NOT_SAVED');
  }
}

export function readResourceOrderAccesses(): Array<{ orderNo: string; accessToken: string; savedAt: string }> {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem('seekoffer-resource-order-access') || '[]');
    return Array.isArray(parsed) ? parsed.filter(item => item && typeof item.orderNo === 'string' && typeof item.accessToken === 'string') : [];
  } catch {
    return [];
  }
}

export function readResourceOrderAccess(orderNo: string) {
  return readResourceOrderAccesses().find(item => item.orderNo === orderNo) || null;
}

export async function readResourceProduct(slug: string) {
  return request<{ product: ResourceProduct }>(`/v1/resources/products/${encodeURIComponent(slug)}`);
}

export async function createResourceOrder(input: { requestId: string; productSlug: string; contactValue: string; contactType?: 'email' | 'wechat' | 'qq' }) {
  return request<{ order: ResourceOrder; accessToken: string }>('/v1/resources/orders', {
    method: 'POST',
    body: JSON.stringify({
      productSlug: input.productSlug,
      requestId: input.requestId,
      contactType: input.contactType || 'email',
      contactValue: input.contactValue,
      consent: true,
      website: ''
    })
  });
}

export async function createResourcePayment(orderNo: string, accessToken: string, payMethod: 'wx' | 'alipay') {
  return request<{ order: ResourceOrder }>(`/v1/resources/orders/${encodeURIComponent(orderNo)}/payments`, {
    method: 'POST',
    body: JSON.stringify({ accessToken, payMethod })
  });
}

export async function readResourceOrder(orderNo: string, accessToken: string, signal?: AbortSignal) {
  return request<ResourceOrder>(`/v1/resources/orders/${encodeURIComponent(orderNo)}`, {
    signal, headers: { 'X-Resource-Access-Token': accessToken }
  });
}

export async function simulateResourcePayment(orderNo: string, accessToken: string) {
  return request<{ order: ResourceOrder }>(`/v1/resources/orders/${encodeURIComponent(orderNo)}/simulate-payment`, {
    method: 'POST',
    body: JSON.stringify({ accessToken })
  });
}

export function validateResourceDeliveryUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && ['pan.baidu.com', 'yun.baidu.com'].includes(url.hostname) && url.pathname.startsWith('/s/') && !url.username && !url.password && !url.port) return url.href;
  } catch { /* Invalid links must never navigate the buyer away from the order. */ }
  throw new ResourceCommerceError(503, 'RESOURCE_EXTERNAL_DELIVERY_NOT_CONFIGURED');
}

export async function downloadResourceFile(fileId: string, accessToken: string): Promise<{ kind: 'file'; blob: Blob } | { kind: 'external_link'; url: string }> {
  const headers = new Headers({ Accept: '*/*', 'X-Resource-Access-Token': accessToken });
  return request(`/v1/resources/files/${encodeURIComponent(fileId)}`, { headers }, async response => {
    const type = response.headers.get('content-type') || '';
    if (type.includes('application/json')) {
      const body = await response.json() as { delivery?: { type?: string; url?: string } };
      if (body.delivery?.type === 'external_link' && typeof body.delivery.url === 'string') {
        return { kind: 'external_link' as const, url: validateResourceDeliveryUrl(body.delivery.url) };
      }
      throw new ResourceCommerceError(503, 'RESOURCE_EXTERNAL_DELIVERY_NOT_CONFIGURED');
    }
    if (type.includes('text/html')) throw new ResourceCommerceError(502, 'INVALID_RESPONSE');
    return { kind: 'file' as const, blob: await response.blob() };
  }, 20000);
}
