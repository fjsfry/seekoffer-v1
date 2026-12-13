import { describe, expect, it } from 'vitest';
import { ResourceCommerceError, validateResourceDeliveryUrl } from '../lib/resource-commerce-client';
import { resourceDeliveryError } from '../lib/resource-delivery';
import { resourceProductSeed } from '../lib/resource-products';

describe('resource delivery', () => {
  it('allows only HTTPS Baidu share links', () => {
    expect(validateResourceDeliveryUrl('https://pan.baidu.com/s/test?pwd=abcd')).toBe('https://pan.baidu.com/s/test?pwd=abcd');
    for (const url of ['javascript:alert(1)', 'http://pan.baidu.com/s/test', 'https://pan.baidu.com.evil.invalid/s/test', 'https://user@pan.baidu.com/s/test', 'https://pan.baidu.com:8443/s/test', 'https://pan.baidu.com/login', 'not-a-url']) {
      expect(() => validateResourceDeliveryUrl(url)).toThrow('RESOURCE_EXTERNAL_DELIVERY_NOT_CONFIGURED');
    }
  });
  it('does not label download failures as order or payment failures', () => {
    expect(resourceDeliveryError(new TypeError('Failed to fetch'))).toContain('资料链接获取失败');
    expect(resourceDeliveryError(new ResourceCommerceError(402, 'SERVICE_QUOTA_EXCEEDED'))).toContain('无需重复付款');
    expect(resourceDeliveryError(new ResourceCommerceError(503, 'RESOURCE_STORAGE_NOT_CONFIGURED'))).toContain('购买权益不受影响');
    expect(resourceDeliveryError(new ResourceCommerceError(404, 'RESOURCE_FILE_NOT_AVAILABLE'))).toContain('确认权益');
  });
  it('shows the new catalog price in the static fallback', () => {
    expect(resourceProductSeed('complete-application-kit').amountCents).toBe(1590);
  });
});
