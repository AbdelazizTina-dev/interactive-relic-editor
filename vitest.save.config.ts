import { defineConfig } from 'vitest/config'

/** Slower checks against the original editor. See tests/README.md. */
export default defineConfig({
  test: { include: ['tests/save/**/*.test.ts'], fileParallelism: false, testTimeout: 60_000 },
})
