/**
 * src/lib/agenda/cleaner.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Paso A del barrido nocturno:
 * Convierte un chat crudo capturado de Gemini App en Markdown limpio con
 * YAML frontmatter para resguardo literal en R2 (`agenda-chats/YYYY/MM/...md`)
 * y lo segmenta en chunks para RAG.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface RawChatMessage {
  role: 'user' | 'model' | string;
  text: string;
  timestamp?: string;
}

export interface RawGeminiChat {
  chat_id: string;
  gemini_url: string;
  title_raw?: string;
  captured_at?: string;
  chat_date?: string;
  messages: RawChatMessage[];
}

export interface CleanedChatArtifact {
  chat_id: string;
  gemini_url: string;
  title: string;
  chat_date: string;
  chat_month: string;
  slug: string;
  r2_md_key: string;
  markdown: string;
  plain_dialogue: string;
  turn_count: number;
}

const UI_NOISE_LINES = [
  /^mostrar borradores$/i,
  /^ocultar borradores$/i,
  /^escuchar$/i,
  /^copiar c[oó]digo$/i,
  /^copiar$/i,
  /^me gusta$/i,
  /^no me gusta$/i,
  /^compartir y exportar$/i,
  /^m[aá]s opciones$/i,
  /^modificar respuesta$/i,
  /^regenerar borrador$/i,
  /^google puede cometer errores/i,
  /^gemini puede cometer errores/i,
];

function slugify(input: string): string {
  return (input || 'chat-sin-titulo')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'chat-sin-titulo';
}

function cleanMessageText(raw: string): string {
  const lines = String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return true;
      return !UI_NOISE_LINES.some((re) => re.test(trimmed));
    });

  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function escapeYaml(val: string): string {
  return `"${String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ')}"`;
}

export function cleanRawChatToMarkdown(raw: RawGeminiChat): CleanedChatArtifact {
  const capturedIso = raw.captured_at || new Date().toISOString();
  const chatDate =
    raw.chat_date && /^\d{4}-\d{2}-\d{2}$/.test(raw.chat_date)
      ? raw.chat_date
      : capturedIso.slice(0, 10);
  const chatMonth = chatDate.slice(0, 7);
  const [yyyy, mm] = chatMonth.split('-');

  const title = (raw.title_raw || '').trim() || `Chat Gemini ${raw.chat_id}`;
  const slug = slugify(title);
  const r2MdKey = `agenda-chats/${yyyy}/${mm}/${chatDate}_${slug}.md`;

  const cleanedTurns = (raw.messages || [])
    .map((m) => ({
      role: m.role === 'user' ? 'Usuario' : 'Gemini',
      text: cleanMessageText(m.text),
    }))
    .filter((m) => m.text.length > 0);

  const frontmatter = [
    '---',
    `chat_id: ${escapeYaml(raw.chat_id)}`,
    `gemini_url: ${escapeYaml(raw.gemini_url)}`,
    `title: ${escapeYaml(title)}`,
    `chat_date: ${escapeYaml(chatDate)}`,
    `chat_month: ${escapeYaml(chatMonth)}`,
    `turn_count: ${cleanedTurns.length}`,
    `captured_at: ${escapeYaml(capturedIso)}`,
    '---',
  ].join('\n');

  const bodyBlocks = cleanedTurns.map((t, i) => `### ${i + 1}. ${t.role}\n\n${t.text}`);
  const plainDialogue = bodyBlocks.join('\n\n---\n\n');
  const markdown = `${frontmatter}\n\n# ${title}\n\n${plainDialogue}\n`;

  return {
    chat_id: raw.chat_id,
    gemini_url: raw.gemini_url,
    title,
    chat_date: chatDate,
    chat_month: chatMonth,
    slug,
    r2_md_key: r2MdKey,
    markdown,
    plain_dialogue: plainDialogue,
    turn_count: cleanedTurns.length,
  };
}

export function chunkMarkdownForRag(plainDialogue: string, maxChars = 900, overlap = 120): string[] {
  const text = String(plainDialogue || '').trim();
  if (!text) return [];
  if (text.length <= maxChars) return [text];

  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + maxChars);
    if (end < text.length) {
      const breakIdx = text.lastIndexOf('\n', end);
      if (breakIdx > start + maxChars * 0.5) {
        end = breakIdx;
      }
    }
    const piece = text.slice(start, end).trim();
    if (piece) chunks.push(piece);
    if (end >= text.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}
