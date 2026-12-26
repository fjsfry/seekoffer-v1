'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Mail } from 'lucide-react';
import { QQ_GROUP_NUMBER } from '@/lib/contact';

export function FooterContact() {
  const [message, setMessage] = useState('');
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copyGroup() {
    try {
      await navigator.clipboard.writeText(QQ_GROUP_NUMBER);
      setMessage('已复制');
    } catch {
      setMessage('请手动复制');
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(''), 2400);
  }

  return (
    <div className="mb-2 text-sm text-brand">
      <a href="mailto:seekoffer@qq.com" className="inline-flex min-h-10 items-center gap-2 font-medium hover:underline">
        <Mail size={16} aria-hidden="true" />seekoffer@qq.com
      </a>
      <div className="flex flex-wrap items-center gap-x-3">
        <span className="select-text">QQ 交流群 {QQ_GROUP_NUMBER}</span>
        <button
          type="button"
          onClick={copyGroup}
          className="inline-flex min-h-10 items-center gap-1.5 text-xs font-medium hover:underline"
          aria-label="复制 QQ 群号"
        >
          {message === '已复制' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span role="status">{message || '复制群号'}</span>
        </button>
      </div>
    </div>
  );
}
