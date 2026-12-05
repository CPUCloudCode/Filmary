import { defineConfig } from 'vitest/config';
export default defineConfig({
  // apps/web keeps JSX for Next.js; component tests compile it with the automatic runtime.
  oxc: { jsx: { runtime: 'automatic' } },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node', restoreMocks: true },
});
