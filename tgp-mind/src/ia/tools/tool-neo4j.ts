// ─────────────────────────────────────────────────────────────────────────────
// TGP MIND — Tool Real de Puentes para el Grafo TGP (Reemplaza el stub Neo4j muerto)
//
// Extrae relaciones con gemini-3.5-flash-lite usando el vocabulario cerrado de 6
// conectores oficiales y 2 capas (analitica | analogica) de tgp-bento-graph, y las
// deposita en la bandeja HITL de Memoria Madre (tgp_conscience_seeds) sin ensuciar D1
// sin aprobación humana previa.
// ─────────────────────────────────────────────────────────────────────────────
import { GoogleGenAI } from '@google/genai';
import { GEMINI_MODEL_FAST, buildGenConfig } from '../../config/models.js';
import { saveConscienceSeed } from '../../storage/conscience-memory.js';

export const TOOL_NEO4J = {
  name: 'extract_neo4j_entities',
  description:
    'Extrae entre 2 y 4 puentes conceptuales o históricos del texto usando la ontología oficial de 2 capas (analitica/analogica) y 6 conectores del Grafo TGP (Red Bento Hubs), dejándolos listos para aprobación HITL.',
  parameters: {
    type: 'OBJECT' as const,
    properties: {
      texto: {
        type: 'STRING' as const,
        description: 'Texto o tema del cual extraer entidades y puentes candidatos para el Grafo TGP.',
      },
    },
    required: ['texto'],
  },
};

const VALID_CONNECTORS = new Set([
  'SITUADO_EN',
  'DERIVA_DE',
  'DESMONTA_A',
  'RESUENA_CON',
  'MUTA_EN',
  'ENCARNA_HIPOTESIS',
]);

export async function ejecutarNeo4jExtraction(args: {
  texto: string;
  chatId: number;
}): Promise<string> {
  const texto = (args.texto || '').trim();
  if (!texto) {
    return '⚠️ Pasame un texto o tema concreto para extraer puentes candidatos hacia el Grafo TGP.';
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').replace(/['"]/g, '').trim();
  if (!apiKey) {
    return '⚠️ GEMINI_API_KEY no disponible para extraer puentes.';
  }

  const prompt = `Extraé de 2 a 4 puentes de alto valor para el Grafo de The Great Puzzle Project a partir de este texto:
"${texto.slice(0, 2400)}"

Usá EXCLUSIVAMENTE estos 6 conectores cerrados:
- Capa "analitica" (hecho documental/cronología): SITUADO_EN, DERIVA_DE, DESMONTA_A
- Capa "analogica" (puente de sentido TGP): RESUENA_CON, MUTA_EN, ENCARNA_HIPOTESIS

Devolvé SOLO JSON válido:
{
  "bridges": [
    {
      "entityA": "Nombre entidad origen",
      "entityB": "Nombre entidad destino",
      "layer": "analitica",
      "connector": "DERIVA_DE",
      "rationale": "Justificación breve en 1 línea"
    }
  ]
}`;

  const ai = new GoogleGenAI({ apiKey });
  const res = await ai.models.generateContent({
    model: GEMINI_MODEL_FAST,
    contents: prompt,
    config: buildGenConfig('FAST', {
      maxOutputTokens: 600,
      responseMimeType: 'application/json',
    }),
  });

  const parsed = JSON.parse((res.text || '{}').trim());
  const bridges: any[] = Array.isArray(parsed?.bridges) ? parsed.bridges.slice(0, 4) : [];
  if (bridges.length === 0) {
    return 'No se detectaron puentes con suficiente sustento documental en ese fragmento.';
  }

  const lines: string[] = ['🕸️ **Puentes candidatos guardados en Bandeja HITL para Red Bento Hubs:**', ''];
  for (const b of bridges) {
    const conn = VALID_CONNECTORS.has(b.connector) ? b.connector : 'RESUENA_CON';
    const layer = b.layer === 'analitica' ? 'analitica' : 'analogica';
    await saveConscienceSeed({
      kind: 'bento_bridge',
      title: `${b.entityA} ↔ ${b.entityB}`,
      entityA: String(b.entityA || ''),
      entityB: String(b.entityB || ''),
      connector: conn as any,
      layer,
      rationale: String(b.rationale || ''),
      sourceBot: 'assistant',
    });
    lines.push(`• **${b.entityA}** —[\`${conn}\` · _${layer}_]→ **${b.entityB}**\n  _${b.rationale}_`);
  }
  lines.push('', '🔗 [Abrir Red Bento Hubs / Grafo TGP](https://grafo.thegreatpuzzleproject.com/tgp-app/bento-hubs)');
  return lines.join('\n');
}
