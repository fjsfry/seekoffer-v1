import { browserStorage } from './browser-storage';
import {
  createResourceRequestId,
  ResourceCommerceError,
  type ResourceOrder,
  type ResourceProduct
} from './resource-commerce-client';

const recoveryWindowMs = 30 * 60_000;
type PendingOrder = { fingerprint: string; requestId: string; startedAt: number };

// Only retry the same order within the same tab and the server's order window.
// Do not store a contact address, token or payment instructions in this intent.
export async function prepareResourceOrder(product: ResourceProduct, email: string, now = Date.now()) {
  const data = JSON.stringify([
    product.slug,
    product.version,
    product.amountCents,
    product.currency,
    email.trim().toLowerCase()
  ]);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data)));
  const fingerprint = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const storage = browserStorage('sessionStorage');
  const key = 'seekoffer-resource-checkout-v1:' + product.slug;
  try {
    const persistent = browserStorage();
    if (!storage || !persistent) throw new Error('Storage disabled');
    const probe = 'seekoffer-order-probe:' + crypto.randomUUID();
    persistent.setItem(probe, '1');
    persistent.removeItem(probe);
    const saved = JSON.parse(storage.getItem(key) || 'null') as PendingOrder | null;
    const replay =
      saved?.fingerprint === fingerprint &&
      /^web-[a-f0-9]{48}$/.test(saved.requestId) &&
      Number.isSafeInteger(saved.startedAt) &&
      saved.startedAt <= now &&
      now - saved.startedAt < recoveryWindowMs;
    const pending = replay ? saved : { fingerprint, requestId: createResourceRequestId(), startedAt: now };
    const serialized = JSON.stringify(pending);
    storage.setItem(key, serialized);
    if (storage.getItem(key) !== serialized) throw new Error('Order intent not persisted');
    return {
      requestId: pending.requestId,
      complete() {
        try {
          if (storage.getItem(key) === serialized) storage.removeItem(key);
        } catch {
          /* The durable order receipt takes priority. */
        }
      }
    };
  } catch {
    throw new ResourceCommerceError(0, 'ORDER_RECOVERY_UNAVAILABLE');
  }
}

export function validateResourceReceipt(product: ResourceProduct, order: ResourceOrder, token: string) {
  if (
    !order ||
    !/^SO\d{8}[A-Z0-9]{8}$/.test(order.orderNo) ||
    !/^[A-Za-z0-9_-]{32,160}$/.test(token) ||
    order.productSlug !== product.slug
  ) {
    throw new ResourceCommerceError(502, 'INVALID_ORDER_RECEIPT');
  }
  if (order.amountCents !== product.amountCents || order.currency !== product.currency) {
    throw new ResourceCommerceError(409, 'RESOURCE_PRICE_CHANGED');
  }
}
