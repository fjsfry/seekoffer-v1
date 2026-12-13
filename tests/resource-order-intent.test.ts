import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { prepareResourceOrder, validateResourceReceipt } from '../lib/resource-order-intent';
import {
  saveResourceOrderAccess,
  type ResourceOrder,
  type ResourceProduct
} from '../lib/resource-commerce-client';

const product = { slug: 'kit', version: 3, amountCents: 1590, currency: 'CNY' } as ResourceProduct;
const order = {
  orderNo: 'SO2026101012345678',
  productSlug: 'kit',
  amountCents: 1590,
  currency: 'CNY'
} as ResourceOrder;
const contact = 'order-fixture@example.invalid';
const token = 'x'.repeat(50);

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key)
  };
}

beforeEach(() => vi.stubGlobal('window', { localStorage: memory(), sessionStorage: memory() }));
afterEach(() => vi.unstubAllGlobals());

it('recovers an uncertain order without copying the contact into tab storage', async () => {
  const tab = memory();
  vi.stubGlobal('window', { localStorage: memory(), sessionStorage: tab });
  const original = await prepareResourceOrder(product, contact, 1000);
  expect([...tab.data.values()].join('')).not.toContain(contact);
  const same = await prepareResourceOrder(product, ' ' + contact.toUpperCase(), 1100);
  expect(same.requestId).toBe(original.requestId);
  same.complete();
  expect((await prepareResourceOrder(product, contact, 1200)).requestId).not.toBe(original.requestId);
});

it('does not bind a new contact, price or expired intent to an unrelated submission', async () => {
  const first = await prepareResourceOrder(product, contact, 1000);
  const other = await prepareResourceOrder(product, 'new@example.invalid', 1100);
  first.complete();
  expect((await prepareResourceOrder(product, 'new@example.invalid', 1150)).requestId).toBe(other.requestId);
  expect(first.requestId).not.toEqual(other.requestId);
  const changed = await prepareResourceOrder({ ...product, amountCents: 2000 }, 'new@example.invalid', 1200);
  expect(changed.requestId).not.toEqual(other.requestId);
  const expired = await prepareResourceOrder(
    { ...product, amountCents: 2000 },
    'new@example.invalid',
    1200 + 30 * 60_000
  );
  expect(expired.requestId).not.toEqual(changed.requestId);
});

it.each(['localStorage', 'sessionStorage'])('fails before checkout if %s is denied', async (key) => {
  const context = { localStorage: memory(), sessionStorage: memory() };
  Object.defineProperty(context, key, {
    get() {
      throw new DOMException('Blocked', 'SecurityError');
    }
  });
  vi.stubGlobal('window', context);
  await expect(prepareResourceOrder(product, contact)).rejects.toMatchObject({
    code: 'ORDER_RECOVERY_UNAVAILABLE'
  });
});

it('rejects mismatched receipts, changed amounts and missing saved access before payment', () => {
  expect(() => validateResourceReceipt(product, order, token)).not.toThrow();
  expect(() => validateResourceReceipt(product, { ...order, amountCents: 990 }, token)).toThrow(
    'RESOURCE_PRICE_CHANGED'
  );
  expect(() => validateResourceReceipt(product, { ...order, productSlug: 'other' }, token)).toThrow(
    'INVALID_ORDER_RECEIPT'
  );
  expect(() => validateResourceReceipt(product, order, 'short')).toThrow('INVALID_ORDER_RECEIPT');
  vi.stubGlobal('window', { localStorage: { ...memory(), setItem: vi.fn() } });
  expect(() => saveResourceOrderAccess(order.orderNo, token)).toThrow('ORDER_RECEIPT_NOT_SAVED');
});
