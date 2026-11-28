import { defineConfig } from 'vite';
import pkg from './package.json';

export default defineConfig({
  base: '/open-space-duel/',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  plugins: [
    {
      name: 'generate-version-json',
      generateBundle() {
        // Bind the served version to the build without mutating source files.
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: JSON.stringify({ version: pkg.version }, null, 2) + '\n',
        });
      }
    }
  ],
  server: {
    port: 3000,
  },
});
