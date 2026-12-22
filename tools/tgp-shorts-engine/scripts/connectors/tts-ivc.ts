/**
 * tools/tgp-shorts-engine/scripts/connectors/tts-ivc.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Conector de Voz Clonada IVC (Xavier Benítez) + generador de timings.json
 * Nivel 1: alineación proporcional sobre la duración real del archivo WAV,
 * reiniciando el reloj escena por escena para evitar desfasaje acumulado.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');

export interface SubtitleBlock {
  index: number;
  text: string;
  startSec: number;
  endSec: number;
}

export interface SceneTiming {
  sceneId: string;
  audioFile: string;
  durationSec: number;
  blocks: SubtitleBlock[];
}

export interface EpisodeTimings {
  slug: string;
  mode: 'proportional_per_scene' | 'google_stt';
  totalAudioSec: number;
  scenes: Record<string, SceneTiming>;
}

/**
 * Lee la duración exacta en segundos de un archivo WAV PCM leyendo sus headers RIFF.
 */
export function readWavDurationSec(wavPath: string): number {
  const buf = fs.readFileSync(wavPath);
  if (buf.length < 44) return 0;
  const byteRate = buf.readUInt32LE(28);
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === 'data' && byteRate > 0) {
      return Math.round((chunkSize / byteRate) * 1000) / 1000;
    }
    offset += 8 + chunkSize;
  }
  return byteRate > 0 ? Math.round(((buf.length - 44) / byteRate) * 1000) / 1000 : 0;
}

/**
 * Divide `subtitleDisplay` en bloques cortos de 3 a 5 palabras y asigna marcas
 * de tiempo proporcionales (peso por caracteres + pausa leve en puntuación),
 * siempre arrancando en `0.0s` para cada escena.
 */
export function buildSceneSubtitleBlocks(
  subtitleDisplay: string,
  durationSec: number
): SubtitleBlock[] {
  const words = String(subtitleDisplay || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (!words.length || durationSec <= 0) return [];

  const groups: string[] = [];
  let i = 0;
  while (i < words.length) {
    const remaining = words.length - i;
    let take = remaining <= 5 ? remaining : 4;
    if (remaining === 6) take = 3;
    // Cortar en puntuación natural si cae en 3 o 4 palabras
    for (let k = 2; k <= Math.min(4, remaining - 1); k++) {
      if (/[.,;:!?]$/.test(words[i + k - 1])) {
        take = k;
        break;
      }
    }
    groups.push(words.slice(i, i + take).join(' '));
    i += take;
  }

  const weights = groups.map((g) => {
    const base = Math.max(4, g.replace(/\s+/g, '').length);
    const punctBonus = /[.,;:!?]$/.test(g) ? 3 : 0;
    return base + punctBonus;
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  // Pequeño respiro inicial/final dentro de la escena
  const leadIn = Math.min(0.15, durationSec * 0.03);
  const usable = Math.max(0.5, durationSec - leadIn * 1.5);
  let cursor = leadIn;

  return groups.map((text, idx) => {
    const share = (weights[idx] / totalWeight) * usable;
    const startSec = Math.round(cursor * 1000) / 1000;
    cursor += share;
    const endSec = Math.round(Math.min(durationSec, cursor) * 1000) / 1000;
    return { index: idx + 1, text, startSec, endSec };
  });
}

/**
 * Invoca la capa Python probada (`tgp-editorial-core/tts_tgp.py`) con la voz
 * clonada IVC del autor (`TGP_CUSTOM_VOICE_ID` + `GOOGLE_APPLICATION_CREDENTIALS`).
 */
export async function synthesizeSceneVoiceIvc(
  narrationText: string,
  outWavPath: string
): Promise<number> {
  const voiceId = (process.env.TGP_CUSTOM_VOICE_ID || process.env.TGP_VOICE_ID || '').trim();
  if (!voiceId) {
    throw new Error('[TTS IVC] Falta TGP_CUSTOM_VOICE_ID o TGP_VOICE_ID en el entorno.');
  }

  const pyScript = `
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(${JSON.stringify(REPO_ROOT)}) / "tgp-editorial-core"))
from tts_tgp import generar_audio_tgp

text = sys.stdin.read().strip()
res = generar_audio_tgp(text, Path(${JSON.stringify(outWavPath)}))
print("TTS_OK", res)
`;

  const pythonBin = fs.existsSync(path.join(REPO_ROOT, 'tgp-editorial-core', '.venv', 'Scripts', 'python.exe'))
    ? path.join(REPO_ROOT, 'tgp-editorial-core', '.venv', 'Scripts', 'python.exe')
    : 'python';

  const childEnv: Record<string, string | undefined> = {
    ...process.env,
    TGP_VOICE_ID: voiceId,
    PYTHONIOENCODING: 'utf-8',
  };
  const gacPath = (childEnv.GOOGLE_APPLICATION_CREDENTIALS || '').trim();
  if (gacPath && !fs.existsSync(gacPath)) {
    delete childEnv.GOOGLE_APPLICATION_CREDENTIALS;
  }

  await new Promise<void>((resolve, reject) => {
    const child = execFile(
      pythonBin,
      ['-c', pyScript],
      {
        env: childEnv,
        maxBuffer: 1024 * 1024 * 10,
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(`[TTS IVC] Error Python: ${stderr || err.message}`));
          return;
        }
        resolve();
      }
    );
    child.stdin?.write(narrationText, 'utf8');
    child.stdin?.end();
  });

  if (!fs.existsSync(outWavPath)) {
    throw new Error(`[TTS IVC] No se generó el archivo esperado: ${outWavPath}`);
  }
  return readWavDurationSec(outWavPath);
}
