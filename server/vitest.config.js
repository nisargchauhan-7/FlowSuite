import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    setupFiles: ['tests/setup.js'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    fileParallelism: false, // integration files share one database
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'text', 'lcov'],
      include: ['src/**/*.js'],
      exclude: ['src/server.js', 'src/scripts/**'],
      thresholds: { statements: 70 },
    },
  },
});
