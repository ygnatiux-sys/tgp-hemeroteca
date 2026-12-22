/**
 * tools/tgp-shorts-engine/scripts/load-env.ts
 * Carga variables de entorno de forma jerárquica:
 *  1) Variables ya presentes en `process.env` (ej. Cloud Run / Secret Manager)
 *  2) `tools/tgp-shorts-engine/.env` (override local del subproyecto)
 *  3) `.env` de la raíz de `tgp-hemeroteca` (recicla TGP_CUSTOM_VOICE_ID, GEMINI_API_KEY, R2_*, GOOGLE_MAPS_TILE_API_KEY)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENGINE_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(ENGINE_ROOT, '..', '..');

export function loadEngineEnv(): void {
  const localEnv = path.join(ENGINE_ROOT, '.env');
  const rootEnv = path.join(REPO_ROOT, '.env');

  if (fs.existsSync(localEnv)) {
    dotenv.config({ path: localEnv });
  }
  if (fs.existsSync(rootEnv)) {
    dotenv.config({ path: rootEnv });
  }

  // Compatibilidad de alias entre raíz (`TGP_CUSTOM_VOICE_ID`) y Secret Manager (`TGP_VOICE_ID`)
  if (!process.env.TGP_CUSTOM_VOICE_ID && process.env.TGP_VOICE_ID) {
    process.env.TGP_CUSTOM_VOICE_ID = process.env.TGP_VOICE_ID;
  }
  if (!process.env.CLOUDFLARE_ACCOUNT_ID && process.env.R2_ACCOUNT_ID) {
    process.env.CLOUDFLARE_ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
  }
  if (!process.env.R2_ACCOUNT_ID && process.env.CLOUDFLARE_ACCOUNT_ID) {
    process.env.R2_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
  }
}
