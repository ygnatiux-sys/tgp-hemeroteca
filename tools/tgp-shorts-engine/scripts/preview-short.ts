/**
 * tools/tgp-shorts-engine/scripts/preview-short.ts
 * Prepara las props de un episodio (incluso sin caché, a $0) y abre Remotion Studio.
 * Uso: npm run preview -- paracas-craneos
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareEpisodeProps } from './prepare-props.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENGINE_ROOT = path.resolve(__dirname, '..');

const slug = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'paracas-craneos';
const { totalFrames } = prepareEpisodeProps(slug);
console.log(`🎬 [TGP Shorts Preview] Episodio "${slug}" listo (${totalFrames} frames @ 30fps). Abriendo Remotion Studio...`);

const child = spawn('npx', ['remotion', 'studio', 'src/index.ts'], {
  cwd: ENGINE_ROOT,
  stdio: 'inherit',
  shell: true,
});

child.on('exit', (code) => process.exit(code ?? 0));
