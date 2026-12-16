/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

// Relative Basis: läuft unter https://<user>.github.io/<repo>/ ebenso wie lokal.
export default defineConfig({
  base: './',
  plugins: [react()],
  // Lizenztexte der mitgelieferten Bibliotheken, verlinkt in „Über XERDi“
  build: { license: { fileName: 'lizenzen.md' } },
  define: { __VERSION__: JSON.stringify(version) },
  test: { environment: 'jsdom', testTimeout: 60000, 
    // GEN_OUT=… npm test: schreibt statt der Tests Zufallsdiagramme als XML (tests/generate.gen.ts)
    include: process.env.GEN_OUT ? ['tests/*.gen.ts'] : ['tests/**/*.test.ts'],
  },
});
