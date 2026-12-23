import { defineConfig } from 'vite';

// Relative paths let the build run from any folder or static host.
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 6000 } });
