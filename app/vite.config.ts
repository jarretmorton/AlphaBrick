import { defineConfig } from 'vitest/config';
import { buildInfo } from './build-info.ts';

// Relative base so the build works at https://<user>.github.io/AlphaBrick/ and locally.
export default defineConfig({
  base: './',
  define: {
    __APP_BUILD__: JSON.stringify(buildInfo()),
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 900,
  },
  // the draft's live check loads its data in pieces, which only module workers can
  worker: { format: 'es' },
  server: { fs: { allow: ['..'] } },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
