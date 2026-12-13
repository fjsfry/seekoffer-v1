import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: '订单交付 | 寻鹿 Seekoffer',
  robots: { index: false, follow: false },
  alternates: { canonical: null }
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
