'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { ResourceOrder } from '@/lib/resource-commerce-client';

export default function ResourcePaymentQr({ payment }: { payment: NonNullable<ResourceOrder['payment']> }) {
  const [generated, setGenerated] = useState<{ url: string; image: string } | null>(null);
  const [failedUrl, setFailedUrl] = useState('');
  const { payUrl, payQrcodeUrl } = payment;
  const scanUrl = !payQrcodeUrl && payUrl?.startsWith('https://') ? payUrl : '';
  const image = payQrcodeUrl || (generated?.url === scanUrl ? generated.image : '');
  const method = payment.payMethod === 'alipay' ? '支付宝' : '微信';

  useEffect(() => {
    if (!scanUrl) return;
    let cancelled = false;
    void QRCode.toDataURL(scanUrl, { width: 520, margin: 4, errorCorrectionLevel: 'M' }).then(image => {
      if (!cancelled) setGenerated({ url: scanUrl, image });
    }).catch(() => {
      if (!cancelled) setFailedUrl(scanUrl);
    });
    return () => { cancelled = true; };
  }, [scanUrl]);

  return <div className="rounded-2xl border border-brand/15 bg-white p-4 text-center">
    <div className="text-sm font-semibold text-ink">{method}扫码支付</div>
    {image ? <>
      <Image src={image} alt={`${method}支付二维码`} width={260} height={260} unoptimized className="mx-auto mt-4 aspect-square h-auto w-full max-w-[260px] rounded-xl border border-slate-100 bg-white p-2" />
      <p className="mt-3 text-xs leading-5 text-slate-500">请使用{method}扫一扫完成付款，支付结果会自动更新。</p>
    </> : <p role="status" className="py-8 text-sm leading-6 text-slate-500">
      {!scanUrl || failedUrl === scanUrl ? '二维码暂时无法显示，请刷新订单状态后重试。' : '正在准备支付二维码…'}
    </p>}
  </div>;
}
