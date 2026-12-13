#!/usr/bin/env node
/**
 * scripts/check-models.mjs
 * Vigilante mensual de modelos Gemini 3.x (Etapa A — costo $0 en GitHub Actions).
 *
 * Uso:
 *   node scripts/check-models.mjs                  -> chequeo de salud de FAST, SMART y PRO
 *   node scripts/check-models.mjs --test-fallback  -> incluye prueba simulada 404 -> siguiente nivel
 *   node scripts/check-models.mjs --notify         -> envía resumen corto al Telegram admin
 */
import fs from 'node:fs';
import path from 'node:path';

// Cargar .env local si existe (sin sobrescribir variables ya presentes en CI)
const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  const raw = fs.readFileSync(envPath, 'utf-8').replace(/^\uFEFF/, '');
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const k = m[1];
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!process.env[k]) process.env[k] = v;
  }
}

const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
if (!GEMINI_API_KEY) {
  console.error('❌ Falta GEMINI_API_KEY en el entorno.');
  process.exit(1);
}

const TIERS = [
  { tier: 'FAST', envVar: 'GEMINI_MODEL_FAST', model: (process.env.GEMINI_MODEL_FAST || 'gemini-3.5-flash-lite').trim(), thinkingLevel: 'minimal' },
  { tier: 'SMART', envVar: 'GEMINI_MODEL_SMART', model: (process.env.GEMINI_MODEL_SMART || 'gemini-3.8-flash').trim(), thinkingLevel: 'low' },
  { tier: 'PRO', envVar: 'GEMINI_MODEL_PRO', model: (process.env.GEMINI_MODEL_PRO || 'gemini-3.1-pro-preview').trim(), thinkingLevel: 'medium' },
];

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const args = new Set(process.argv.slice(2));
const shouldTestFallback = args.has('--test-fallback');
const shouldNotify = args.has('--notify') || process.env.GITHUB_ACTIONS === 'true';

function resolveSafeThinkingLevel(modelName, requested) {
  const isLite = /flash-lite/i.test(modelName);
  if (requested === 'minimal' && !isLite) return 'low';
  return requested;
}

async function listActiveGeminiModels() {
  const res = await fetch(`${API_BASE}/models?pageSize=200&key=${encodeURIComponent(GEMINI_API_KEY)}`);
  if (!res.ok) throw new Error(`listModels HTTP ${res.status}`);
  const data = await res.json();
  return (data.models || [])
    .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
    .map((m) => String(m.name || '').replace(/^models\//, ''))
    .filter((name) => /^gemini-/i.test(name));
}

async function pingModel(modelName, thinkingLevel) {
  const safeLevel = resolveSafeThinkingLevel(modelName, thinkingLevel);
  const body = {
    contents: [{ role: 'user', parts: [{ text: 'Respondé solo: ok' }] }],
    generationConfig: {
      maxOutputTokens: 32,
      thinkingConfig: { thinkingLevel: safeLevel },
    },
  };
  const started = Date.now();
  const res = await fetch(`${API_BASE}/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const ms = Date.now() - started;
  let errorMsg = '';
  let sample = '';
  try {
    const json = await res.json();
    if (json.error?.message) errorMsg = String(json.error.message).slice(0, 140);
    sample = (json.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim().slice(0, 24);
  } catch {}
  return { ok: res.ok, status: res.status, ms, sample, errorMsg, thinkingLevel: safeLevel };
}

async function sendTelegramAlert(text) {
  const botToken = (
    process.env.TELEGRAM_DEV_BOT_TOKEN ||
    process.env.TELEGRAM_DEV_TOKEN ||
    process.env.TELEGRAM_BOT_TOKEN ||
    process.env.TELEGRAM_TOKEN ||
    ''
  ).trim();
  const chatId = (process.env.TELEGRAM_ADMIN_CHAT_ID || '7886507052').trim();
  if (!botToken || !chatId) {
    console.log('ℹ️ Sin token de Telegram configurado; omitiendo envío.');
    return;
  }
  const r = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  console.log(`📨 Notificación Telegram: HTTP ${r.status}`);
}

async function main() {
  console.log('=== TGP CHECK-MODELS (Vigilante Gemini 3.x) ===');
  const activeModels = await listActiveGeminiModels();
  console.log(`Catálogo API activo: ${activeModels.length} modelos gemini-* con generateContent.`);

  const results = [];
  for (const item of TIERS) {
    const inCatalog = activeModels.includes(item.model);
    const ping = await pingModel(item.model, item.thinkingLevel);
    results.push({ ...item, inCatalog, ...ping });
    const badge = ping.ok ? 'OK ' : 'ERR';
    console.log(
      `[${badge}] ${item.tier.padEnd(5)} | ${item.model.padEnd(24)} | HTTP ${ping.status} | thinking=${ping.thinkingLevel} | ${ping.ms}ms | ${ping.ok ? ping.sample || '(ok)' : ping.errorMsg}`
    );
  }

  if (shouldTestFallback) {
    console.log('\n=== PRUEBA SIMULADA DE RUNTIME FALLBACK (404 -> siguiente nivel) ===');
    const retiredModel = 'gemini-2.5-pro';
    const attempt1 = await pingModel(retiredModel, 'medium');
    console.log(`1) Intento inicial PRO retirado (${retiredModel}): HTTP ${attempt1.status}`);
    if (attempt1.status === 404) {
      const smart = TIERS.find((t) => t.tier === 'SMART');
      const attempt2 = await pingModel(smart.model, smart.thinkingLevel);
      console.log(
        `2) Fallback automático a SMART (${smart.model}, thinking=${attempt2.thinkingLevel}): HTTP ${attempt2.status} (${attempt2.ms}ms)`
      );
      console.log(`   Alerta esperada: ⚠️ MODEL FALLBACK ACTIVADO: falló ${retiredModel}, respondí con ${smart.model}`);
      if (!attempt2.ok) process.exit(1);
    }
  }

  const failed = results.filter((r) => !r.ok);
  let telegramText = '';
  if (failed.length === 0) {
    telegramText =
      '✅ CHECKLIST MODELS OK\n' +
      results.map((r) => `• ${r.tier}: ${r.model} (HTTP ${r.status}, ${r.ms}ms)`).join('\n');
  } else {
    const latestCandidates = activeModels
      .filter((m) => /^gemini-3\./i.test(m) && !/(tts|live|transcribe|image)/i.test(m))
      .slice(-8);
    telegramText =
      '⚠️ CHECKLIST MODEL WARN\n' +
      failed.map((r) => `• FALLÓ ${r.tier} (${r.model}): HTTP ${r.status}`).join('\n') +
      `\n\nModelos gemini-3.* recientes disponibles:\n${latestCandidates.join(', ')}`;
  }

  console.log('\n--- Resumen ---\n' + telegramText);
  if (shouldNotify) {
    await sendTelegramAlert(telegramText);
  }

  if (failed.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error('❌ Error en check-models:', err?.message || err);
  process.exit(1);
});
