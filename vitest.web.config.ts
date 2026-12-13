import { mergeConfig, defineConfig } from 'vitest/config';
import base from './vitest.config';

// Native desktop UI has its own release suite. D1 ingestion uses node:test;
// running it under Vitest reports empty suites even when the assertions pass.
export default mergeConfig(base, defineConfig({
  test: {
    exclude: ['tests/desktop-*.test.*', 'tests/d1-readiness-preflight.test.mjs',
      'tests/notice-d1-transport.test.mjs', 'tests/notice-website-sync.test.mjs'],
    maxWorkers: 4
  }
}));
