/**
 * scripts/run-agenda-sweep.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * Test Gate 2 / Runner del barrido nocturno Agenda TGP.
 *
 * Modos:
 *   node scripts/run-agenda-sweep.mjs --dry-run
 *     Procesa los 3 fixtures locales (tests/fixtures/agenda-*.json) con:
 *       - Paso A: Limpieza a Markdown + YAML frontmatter
 *       - Paso B: Filtro rápido Gemini (AGENDA_MODEL_FILTER)
 *       - Paso C: Analista JSON estricto (AGENDA_MODEL_ANALYST + fallback)
 *       - Paso D: Embeddings 768d (GEMINI_EMBEDDING_MODEL) + detector duplicados >= 0.80
 *     Imprime Markdown y JSON en consola SIN escribir en R2 ni en Turso.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { cleanRawChatToMarkdown, chunkMarkdownForRag } from '../src/lib/agenda/cleaner.ts';
import { analyzeChatToDecisionUnits } from '../src/lib/agenda/analyst.ts';
import { embedText768, detectDuplicateParent, AGENDA_DUPLICATE_THRESHOLD } from '../src/lib/agenda/embeddings.ts';

dotenv.config();

const DRY_RUN = process.argv.includes('--dry-run');
const FIXTURES = [
  'tests/fixtures/agenda-01-mixto-dev-cursos.json',
  'tests/fixtures/agenda-02-duplicado-grafo.json',
  'tests/fixtures/agenda-03-cotidiano-guitarra.json',
];

async function runDryFixtures() {
  console.log('\n╔═══════════════════════════════════════════════════════════════════╗');
  console.log('║      AGENDA TGP — FASE 2 DRY-RUN (3 FIXTURES LOCALES)             ║');
  console.log('║      Cero escrituras en Cloudflare R2 y cero escrituras en Turso  ║');
  console.log('╚═══════════════════════════════════════════════════════════════════╝\n');

  const inMemoryVectors = [];
  const summary = [];

  for (const relPath of FIXTURES) {
    const absPath = path.resolve(relPath);
    const raw = JSON.parse(fs.readFileSync(absPath, 'utf8'));

    // Paso A: Limpieza física a Markdown + frontmatter + chunks
    const cleaned = cleanRawChatToMarkdown(raw);
    const chunks = chunkMarkdownForRag(cleaned.plain_dialogue);

    console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
    console.log(`📄 FIXTURE: ${relPath}`);
    console.log(`   R2 Key: ${cleaned.r2_md_key} | Turnos: ${cleaned.turn_count} | Chunks RAG: ${chunks.length}`);
    console.log(`--- MARKDOWN LIMPIO (primeras 18 líneas) ---`);
    console.log(cleaned.markdown.split('\n').slice(0, 18).join('\n'));

    // Pasos B + C: Filtro rápido + Analista JSON estricto
    const analysis = await analyzeChatToDecisionUnits(cleaned.title, cleaned.markdown, process.env);
    console.log(`\n🔍 Filtro rápido [${analysis.filter.model_used}]: ${analysis.filter.classification} (${analysis.filter.reason})`);
    console.log(`🧠 Analista [${analysis.model_used}]: ${analysis.items.length} Unidad(es) de Decisión extraídas`);

    // Paso D: Embeddings 768d + Detector de duplicados >= 0.80
    const enrichedItems = [];
    for (let i = 0; i < analysis.items.length; i++) {
      const it = analysis.items[i];
      const itemId = `${cleaned.chat_id}_item_${i + 1}`;
      const textForEmbed = `${it.titulo}\n${it.resumen_ejecutivo}\n${it.detalles_tecnicos}`;
      const vec = await embedText768(textForEmbed, process.env);
      const dup = detectDuplicateParent(vec, inMemoryVectors, AGENDA_DUPLICATE_THRESHOLD);

      const finalItem = {
        id: itemId,
        ...it,
        embedding_dim: vec.length,
        parent_item_id: dup ? dup.parent_item_id : null,
        similarity_score: dup ? dup.similarity_score : null,
      };
      enrichedItems.push(finalItem);

      inMemoryVectors.push({
        item_id: itemId,
        titulo: it.titulo,
        embedding: vec,
      });
    }

    console.log('\n--- JSON CLASIFICADO ---');
    console.log(JSON.stringify(enrichedItems, null, 2));
    summary.push({ fixture: relPath, count: enrichedItems.length, items: enrichedItems });
  }

  // Validación automática de Test Gate 2
  console.log('\n════════════════════════════════════════════════════════════════════');
  console.log('VERIFICACIÓN TEST GATE 2:');
  const f1 = summary[0];
  const f2 = summary[1];
  const f3 = summary[2];

  const gate1Ok = f1.count >= 2;
  const gate2Ok = f2.items.some((it) => it.parent_item_id && it.similarity_score >= AGENDA_DUPLICATE_THRESHOLD);
  const gate3Ok = f3.items.length >= 1 && f3.items.every((it) => it.ramo_code === '00' && it.estado === 'REVISION_HITL' && Boolean(it.propuesta_ia));

  console.log(`  1. Chat largo mixto genera >=2 Unidades de Decisión: ${gate1Ok ? '✅ PASS' : '❌ FAIL'} (${f1.count} unidades)`);
  console.log(`  2. Chat repetido detecta similitud >= 0.80 y padre:  ${gate2Ok ? '✅ PASS' : '❌ FAIL'}`);
  console.log(`  3. Chat cotidiano cae en 00 + REVISION_HITL + IA:    ${gate3Ok ? '✅ PASS' : '❌ FAIL'}`);
  console.log('════════════════════════════════════════════════════════════════════\n');

  if (!gate1Ok || !gate2Ok || !gate3Ok) {
    process.exit(1);
  }
}

async function main() {
  if (DRY_RUN) {
    await runDryFixtures();
    return;
  }
  console.log('Usá --dry-run para correr la suite local de Fase 2 sin escribir en R2/Turso.');
}

main().catch((err) => {
  console.error('\n❌ ERROR EN FASE 2:', err);
  process.exit(1);
});
