import { defineConfig } from 'vitest/config'

/** Slower checks against the original editor. See tests/README.md. */
export default defineConfig({
  test: { include: ['tests/save/**/*.test.ts'], testTimeout: 60_000 },
})
