import { defineConfig } from 'vite';

export default defineConfig({
  esbuild: {
    tsconfigRaw: '{}',
  },
  build: {
    ssr: true,
    target: 'esnext',
    outDir: 'build',
    emptyOutDir: false,
    rollupOptions: {
      input: {
        migrate: 'src/lib/server/db/migrate-cli.ts',
        revision: 'src/lib/server/db/revision-cli.ts',
        sync: 'src/lib/server/import-cli.ts',
        retention: 'src/lib/server/retention-cli.ts',
      },
      output: {
        entryFileNames: '[name].js',
      },
    },
  },
});
