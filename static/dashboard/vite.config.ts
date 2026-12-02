import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `base: './'` keeps asset URLs relative, which Forge Custom UI requires
// when the build output is served from the app's static resource path.
export default defineConfig({
  plugins: [react()],
  base: './',
  // assetsInlineLimit 0: never inline assets as data: URIs, which the Forge CSP blocks.
  build: { outDir: 'build', sourcemap: false, assetsInlineLimit: 0 },
  server: { port: 5180 },
});
