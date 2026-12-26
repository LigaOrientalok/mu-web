import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 60000,
    hookTimeout: 60000,
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    env: {
      JWT_SECRET: 'test-secret-at-least-32-bytes-long-123456',
      JWT_EXPIRES_IN: '1h',
    },
  },
});
