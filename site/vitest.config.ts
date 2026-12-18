import { defineConfig } from 'vitest/config';

// The first test of a file loads jsdom, Mermaid and ELK. That takes seconds,
// and more than Vitest's 5 s default on a busy machine or a small CI runner.
export default defineConfig({
  test: { testTimeout: 30_000, hookTimeout: 30_000 },
});
