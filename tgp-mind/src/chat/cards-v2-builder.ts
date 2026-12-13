// ─────────────────────────────────────────────────────────────────────────────
// TGP MIND — Constructor de Google Chat cardsV2 con Batch de URLs
// Estructura oficial de Google Workspace Chat API
// ─────────────────────────────────────────────────────────────────────────────

import { SITE_ID, IS_ALTERNATIVE, GITHUB_REPO } from '../config/site.js';
import type { ConscienceButtonSuggestion } from '../storage/conscience-memory.js';

export interface CardV2Options {
  status: 'published' | 'in_progress' | 'error' | 'draft_proposal';
  title: string;
  subtitle?: string;
  silo?: 'alternative' | 'hemeroteca' | 'magazine';
  excerpt?: string;
  heroImageUrl?: string;
  heroUrl?: string;
  coverImage?: string;
  slug?: string;
  publicUrl?: string;
  vaultUrl?: string;
  r2Url?: string;
  githubUrl?: string;
  errorMessage?: string;
  rawContent?: string;
  conscienceSuggestions?: ConscienceButtonSuggestion[];
}

/**
 * Validador estricto para evitar strings vacíos, URLs inválidas o raíces de bucket
 * que rompen la interfaz gráfica de Google Chat renderizando íconos rotos.
 */
function isValidImageUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (
    trimmed === '' ||
    trimmed === 'undefined' ||
    trimmed === 'null' ||
    trimmed === 'none' ||
    trimmed === 'false' ||
    trimmed.includes(' ')
  ) {
    return false;
  }
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return false;
  }
  // Descartar si solo apunta a la raíz de almacenamiento o a fallbacks 404
  if (
    trimmed === 'https://storage.thegreatpuzzleproject.com' ||
    trimmed === 'https://storage.thegreatpuzzleproject.com/' ||
    trimmed.includes('vault-media/tgp-error-stamp.webp')
  ) {
    return false;
  }
  return true;
}

export function buildGoogleChatCardV2(options: CardV2Options) {
  const {
    status,
    title,
    subtitle = '',
    silo = 'alternative',
    excerpt = '',
    slug = 'post-reciente',
    errorMessage,
  } = options;

  const siloLabel = silo.toUpperCase();
  const isError = status === 'error';
  const isSuccess = status === 'published';
  const isDraftProposal = status === 'draft_proposal';

  // Badges e iconos
  const statusBadge = isSuccess
    ? '🟢 PUBLICADO CON ÉXITO'
    : isDraftProposal
      ? '🟡 PROPUESTA DESDE MESA DE REDACCIÓN (DIALOGFLOW)'
      : isError
        ? '🔴 ERROR CON DIAGNÓSTICO'
        : '🟡 EN PROCESO DE FORJA';

  const headerSubtitle = `${siloLabel} • ${statusBadge}`;

  // 1. Resolución y saneamiento estricto de imagen
  const candidateImage = (
    options.heroImageUrl ||
    options.heroUrl ||
    options.coverImage ||
    ''
  ).trim();

  const previewImage = isValidImageUrl(candidateImage) ? candidateImage : undefined;

  // 2. URLs por defecto si no vienen explícitas
  const publicUrl =
    options.publicUrl ||
    (silo === 'alternative'
      ? `https://alternative.thegreatpuzzleproject.com/ensayos/${slug}`
      : `https://thegreatpuzzleproject.com/hemeroteca/${slug}`);

  const queryParams = `?slug=${encodeURIComponent(slug)}&title=${encodeURIComponent(title)}&silo=${silo}`;
  const vaultBase = silo === 'alternative'
    ? 'https://alternative.thegreatpuzzleproject.com/tgp-vault'
    : 'https://thegreatpuzzleproject.com/tgp-vault';
  const vaultUrl = options.vaultUrl || `${vaultBase}${queryParams}`;

  // Resolver r2Url asegurando que sea un enlace a un archivo real
  const candidateR2Url = (options.r2Url || previewImage || '').trim();
  const validR2Url = isValidImageUrl(candidateR2Url) ? candidateR2Url : undefined;

  const isAlt = silo === 'alternative' || IS_ALTERNATIVE;
  const githubRepo = isAlt
    ? (IS_ALTERNATIVE ? GITHUB_REPO : (process.env.GITHUB_REPO_ALTERNATIVE || 'ygnatiux-sys/tgp-webfinal2026'))
    : GITHUB_REPO;
  const cleanRepo = githubRepo.replace(/^https?:\/\/github\.com\//, '');
  const githubUrl = options.githubUrl || `https://github.com/${cleanRepo}`;

  const buttons: any[] = [];

  if (isDraftProposal) {
    const sharedParams = [
      { key: 'slug', value: slug },
      { key: 'title', value: title },
      { key: 'silo', value: silo },
      { key: 'heroImageUrl', value: previewImage || '' },
      { key: 'content', value: (options.rawContent || excerpt).slice(0, 3500) },
    ];
    buttons.push({
      text: '🏛️ Subir a Hemeroteca',
      icon: { knownIcon: 'BOOKMARK' },
      onClick: {
        action: {
          function: 'pub_hemeroteca',
          parameters: [...sharedParams, { key: 'target_silo', value: 'hemeroteca' }],
        },
      },
    });
    buttons.push({
      text: '📜 Enviar a TGP Alternative',
      icon: { knownIcon: 'STAR' },
      onClick: {
        action: {
          function: 'pub_alternative',
          parameters: [...sharedParams, { key: 'target_silo', value: 'alternative' }],
        },
      },
    });
    buttons.push({
      text: '📲 Derivar IG/FB (Zernio)',
      icon: { knownIcon: 'FLIGHT_DEPARTURE' },
      onClick: {
        action: {
          function: 'pub_zernio',
          parameters: sharedParams,
        },
      },
    });
    buttons.push({
      text: '🟢 Pack WhatsApp',
      icon: { knownIcon: 'DESCRIPTION' },
      onClick: {
        action: {
          function: 'pack_wa',
          parameters: sharedParams,
        },
      },
    });
  } else if (!isError) {
    const containerUrl = isAlt
      ? 'https://alternative.thegreatpuzzleproject.com/ensayos'
      : 'https://thegreatpuzzleproject.com/latest-posts/';
    const containerLabel = isAlt ? '📂 VOLVER A ENSAYOS ALTERNATIVE' : '📂 VOLVER A ÚLTIMAS PUBLICACIONES';
    buttons.push({
      text: '🌐 ABRIR POST DIRECTO',
      icon: { knownIcon: 'BOOKMARK' },
      onClick: { openLink: { url: publicUrl } },
    });
    buttons.push({
      text: containerLabel,
      icon: { knownIcon: 'DESCRIPTION' },
      onClick: { openLink: { url: containerUrl } },
    });
    if (validR2Url) {
      buttons.push({
        text: '🗄️ PORTADA EN R2',
        icon: { knownIcon: 'FLIGHT_DEPARTURE' },
        onClick: { openLink: { url: validR2Url } },
      });
    }
    buttons.push({
      text: '🐙 VER COMMIT GITHUB',
      icon: { knownIcon: 'STAR' },
      onClick: { openLink: { url: githubUrl } },
    });
  } else {
    buttons.push({
      text: '🛠️ REVISAR EN TGP VAULT',
      icon: { knownIcon: 'DESCRIPTION' },
      onClick: { openLink: { url: vaultUrl } },
    });
    buttons.push({
      text: '📋 VER LOGS / DIAGNÓSTICO',
      icon: { knownIcon: 'CONFIRMATION_NUMBER_ICON' },
      onClick: { openLink: { url: 'https://console.cloud.google.com/run' } },
    });
  }

  const widgets: any[] = [];

  if (isError && errorMessage) {
    widgets.push({
      decoratedText: {
        topLabel: 'DIAGNÓSTICO DEL FALLO',
        text: `<b>${errorMessage}</b>`,
        startIcon: { knownIcon: 'DESCRIPTION' },
        wrapText: true,
      },
    });
  } else {
    // 1. Imagen destacada en ancho completo arriba para lectura visual inmediata
    if (previewImage) {
      widgets.push({
        image: {
          imageUrl: previewImage,
          altText: title,
        },
      });
    }

    if (subtitle) {
      widgets.push({
        decoratedText: {
          topLabel: 'SECCIÓN / TESIS TGP',
          text: `<b>${subtitle}</b>`,
          wrapText: true,
        },
      });
    }

    // 2. Resumen editorial sobrio (máx. 2–3 líneas limpias sin Markdown roto)
    if (excerpt) {
      const cleanBrief = excerpt
        .replace(/[#*_`>]+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      widgets.push({
        decoratedText: {
          topLabel: 'RESUMEN EDITORIAL',
          text: cleanBrief.length > 220 ? cleanBrief.slice(0, 217).trimEnd() + '…' : cleanBrief,
          wrapText: true,
        },
      });
    }

    // 3. Enlace azul directo SOLO cuando el post ya fue publicado (nunca link 404 en borrador)
    if (!isDraftProposal) {
      widgets.push({
        decoratedText: {
          topLabel: 'ENLACE DIRECTO AL POST',
          text: `<a href="${publicUrl}">${publicUrl}</a>`,
          startIcon: { knownIcon: 'BOOKMARK' },
          wrapText: true,
        },
      });
    } else {
      widgets.push({
        decoratedText: {
          topLabel: 'ESTADO DEL BORRADOR',
          text: `<i>Pendiente de aprobación · Elegí un destino abajo para publicar y generar el enlace definitivo.</i>`,
          startIcon: { knownIcon: 'CLOCK' },
          wrapText: true,
        },
      });
    }
  }

  if (isSuccess) {
    widgets.push({
      decoratedText: {
        topLabel: 'ESTADO DE SINCRONIZACIÓN',
        text: '⚡ <b>Ingesta activa en Vault & R2</b><br>⏳ <i>Build en Cloudflare Pages en curso (~60s)</i>',
        startIcon: { knownIcon: 'CLOCK' },
        wrapText: true,
      },
    });
  }

  widgets.push({
    buttonList: {
      buttons,
    },
  });

  if (options.conscienceSuggestions && options.conscienceSuggestions.length > 0) {
    const conscButtons = options.conscienceSuggestions.slice(0, 3).map((s) => ({
      text: s.label,
      onClick: {
        action: {
          function: 'conscience_action',
          parameters: [
            { key: 'callback_data', value: s.callbackData },
            { key: 'slug', value: slug },
            { key: 'title', value: title },
          ],
        },
      },
    }));
    widgets.push({
      decoratedText: {
        topLabel: '🧠 LA VOZ DE LA CONCIENCIA (MEMORIA MADRE)',
        text: `<i>Sugerencias fértiles detectadas en Firestore (score ≥ 0.78):</i>`,
        wrapText: true,
      },
    });
    widgets.push({
      buttonList: {
        buttons: conscButtons,
      },
    });
  }

  // Header limpio: solo incluye imageUrl si previewImage es válida
  const cardHeader: Record<string, any> = {
    title: title.length > 55 ? title.slice(0, 52) + '...' : title,
    subtitle: headerSubtitle,
  };

  if (previewImage) {
    cardHeader.imageUrl = previewImage;
    cardHeader.imageType = 'SQUARE';
  }

  return {
    cardsV2: [
      {
        cardId: `tgp-card-${Date.now()}`,
        card: {
          header: cardHeader,
          sections: [
            {
              header: isError ? 'REPORTE DE INCIDENCIA' : 'TRAZABILIDAD Y ACCIONES HITL',
              widgets,
            },
          ],
        },
      },
    ],
  };
}

/**
 * Genera un Pack Visual limpio para reenviar a Estados y Canal de WhatsApp
 * (imagen destacada + copy editorial breve de 2 líneas + enlace verificado, sin formato roto).
 */
export function buildWhatsAppPack(params: {
  title: string;
  excerpt: string;
  publicUrl: string;
  imageUrl?: string;
}): { imageUrl?: string; messageText: string } {
  const cleanTitle = String(params.title || 'Nueva publicación — The Great Puzzle Project')
    .replace(/[#*_`>\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const cleanExcerpt = String(params.excerpt || '')
    .replace(/^#+\s+[^\r\n]*[\r\n]+/gm, ' ')
    .replace(/[#*_`>\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const shortCopy =
    cleanExcerpt.length > 175
      ? `${cleanExcerpt.slice(0, 172).trimEnd()}…`
      : cleanExcerpt || 'Nuevo ensayo e investigación documental ya disponible en The Great Puzzle Project.';

  const validImage = isValidImageUrl(params.imageUrl) ? params.imageUrl!.trim() : undefined;

  const messageText = [
    `*${cleanTitle}*`,
    shortCopy,
    '',
    `Leé el ensayo completo acá:`,
    params.publicUrl,
  ].join('\n');

  return {
    imageUrl: validImage,
    messageText,
  };
}
