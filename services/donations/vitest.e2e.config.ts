import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/e2e/**/*.e2e.ts'],
    testTimeout: 240_000,
  },
});
