/**
 * src/lib/agenda/embeddings.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Paso D del barrido nocturno Agenda TGP:
 * Vectorización de 768 dimensiones con `GEMINI_EMBEDDING_MODEL` (gemini-embedding-001)
 * y detección de hilos repetidos / duplicados (similitud coseno >= 0.80).
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { GoogleGenAI } from '@google/genai';

export const AGENDA_EMBEDDING_DIM = 768;
export const AGENDA_DUPLICATE_THRESHOLD = 0.8;

export interface IndexedItemVector {
  item_id: string;
  titulo: string;
  embedding: number[];
}

export interface DuplicateMatch {
  parent_item_id: string;
  parent_titulo: string;
  similarity_score: number;
}

export function resolveEmbeddingModel(env?: Record<string, any>): string {
  const src = env || (typeof process !== 'undefined' ? process.env : {});
  return String(src.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001').trim();
}

export async function embedText768(
  text: string,
  env?: Record<string, any>
): Promise<number[]> {
  const src = env || (typeof process !== 'undefined' ? process.env : {});
  const apiKey = String(src.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('[Agenda Embeddings] Falta GEMINI_API_KEY.');
  }

  const ai = new GoogleGenAI({ apiKey });
  const model = resolveEmbeddingModel(src);
  const res = await ai.models.embedContent({
    model,
    contents: String(text || '').slice(0, 6000),
    config: {
      outputDimensionality: AGENDA_EMBEDDING_DIM,
    },
  });

  const values = res.embeddings?.[0]?.values || (res as any).embedding?.values || [];
  if (!Array.isArray(values) || values.length !== AGENDA_EMBEDDING_DIM) {
    throw new Error(
      `[Agenda Embeddings] Dimensión inesperada (${values.length}, esperada ${AGENDA_EMBEDDING_DIM}).`
    );
  }
  return values.map(Number);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export function detectDuplicateParent(
  candidateEmbedding: number[],
  existingVectors: IndexedItemVector[],
  threshold = AGENDA_DUPLICATE_THRESHOLD
): DuplicateMatch | null {
  let best: DuplicateMatch | null = null;
  for (const existing of existingVectors) {
    const score = cosineSimilarity(candidateEmbedding, existing.embedding);
    if (score >= threshold && (!best || score > best.similarity_score)) {
      best = {
        parent_item_id: existing.item_id,
        parent_titulo: existing.titulo,
        similarity_score: Math.round(score * 1000) / 1000,
      };
    }
  }
  return best;
}

/**
 * Formatea un vector float32 como string JSON para libSQL `vector32('...')`.
 */
export function toLibsqlVectorLiteral(vec: number[]): string {
  return `[${vec.map((v) => Number(v).toFixed(6)).join(',')}]`;
}
