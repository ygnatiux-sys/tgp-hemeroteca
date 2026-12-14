// ─────────────────────────────────────────────────────────────────────────────
// TGP MIND — Tool Bajo Demanda: Bitácora Viva de Publicaciones (tgp_published_ledger)
//
// Costo en turnos normales: 0 tokens (solo se invoca cuando el usuario pregunta
// por posteos previos, links publicados, a dónde fue un artículo o pide reciclar
// el último ensayo en el bot de Redes).
// ─────────────────────────────────────────────────────────────────────────────
import { listRecentPublishedPosts } from '../../storage/conscience-memory.js';

export const TOOL_CONSULTAR_BITACORA = {
  name: 'consultar_bitacora_posteos',
  description:
    'Consulta la Bitácora Viva de Publicaciones de TGP (últimos posteos reales en Hemeroteca, Alternative y Redes) con sus URLs directas al artículo, página contenedora, portada WebP en R2 y fecha. Usala SIEMPRE que el usuario pregunte qué se publicó, a dónde fue un post, pida un link anterior o quiera reciclar el último ensayo para redes sociales.',
  parameters: {
    type: 'OBJECT' as const,
    properties: {
      destino: {
        type: 'STRING' as const,
        description: 'Filtrar por destino opcional: "all", "hemeroteca", "alternative", "facebook", "tiktok". Por defecto "all".',
      },
      busqueda: {
        type: 'STRING' as const,
        description: 'Palabra clave opcional para buscar un post específico (ej. "Orejona", "Anticitera", "Patagonia").',
      },
      limite: {
        type: 'NUMBER' as const,
        description: 'Cantidad máxima de posteos a traer (1 a 15, por defecto 10).',
      },
    },
  },
};

export async function ejecutarConsultarBitacora(args: {
  destino?: string;
  busqueda?: string;
  limite?: number;
}): Promise<string> {
  const limit = Math.min(Math.max(1, Number(args.limite || 10)), 15);
  const posts = await listRecentPublishedPosts(25, args.destino || 'all');

  const q = (args.busqueda || '').trim().toLowerCase();
  const filtered = q
    ? posts.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.slug.toLowerCase().includes(q) ||
          p.destination.toLowerCase().includes(q)
      )
    : posts;

  const slice = filtered.slice(0, limit);
  if (slice.length === 0) {
    return 'No se encontraron publicaciones registradas en la Bitácora Viva con ese filtro.';
  }

  return slice
    .map((p, idx) => {
      const fecha = (p.publishedAt || '').slice(0, 16).replace('T', ' ');
      const lines = [
        `${idx + 1}. **${p.title}**`,
        `   - Destino: \`${p.destination.toUpperCase()}\` (vía \`${p.publishedByBot}\` · ${fecha} UTC)`,
        `   - 🔗 Post Directo: [Abrir artículo](${p.directPostUrl})`,
        `   - 📂 Contenedor: [Volver a listado](${p.containerUrl})`,
      ];
      if (p.r2CoverUrl) lines.push(`   - 🖼️ Portada R2: [Ver imagen WebP](${p.r2CoverUrl})`);
      if (p.commitUrl) lines.push(`   - 📦 Commit: [Ver en GitHub](${p.commitUrl})`);
      return lines.join('\n');
    })
    .join('\n\n');
}
