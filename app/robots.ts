import type { MetadataRoute } from 'next';

import pages from '@/lib/site-pages.json';

export const dynamic = 'force-static';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin/', '/api/', ...pages.workspace, ...pages.transaction]
    },
    sitemap: 'https://www.seekoffer.com.cn/sitemap.xml'
  };
}
