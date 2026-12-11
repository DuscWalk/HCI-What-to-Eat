import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Migration fixtures must also work when the parent shell sets RUST_LOG=warn.
    env: { RUST_LOG: 'info' },
    include: ['src/**/*.test.ts'],
    hookTimeout: 30_000,
  },
});
