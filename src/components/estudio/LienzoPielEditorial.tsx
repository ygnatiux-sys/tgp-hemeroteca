// src/components/estudio/LienzoPielEditorial.tsx
// Renderizador unificado de las 7 Pieles Editoriales del Estudio TGP (/estudio)

import React from 'react';
import type { PiezaMaestraRow } from '../../lib/estudio-core';
import type { PielEditorialId } from './pieles-config';
import { ScrollytellingCartograficoView } from './ScrollytellingCartograficoView';

interface Props {
  piece: PiezaMaestraRow;
  piel: PielEditorialId;
  frontmatter: any;
  aparato: any;
  renderedHtml: string;
  onOpenZoom: (url: string) => void;
}

const AparatoCriticoBlock: React.FC<{ aparato: any; isLight?: boolean }> = ({
  aparato,
  isLight = false,
}) => {
  const periodo = aparato?.anclajeEspacioTemporal?.periodo;
  const datacion = aparato?.anclajeEspacioTemporal?.datacion;
  const lugares = Array.isArray(aparato?.anclajeEspacioTemporal?.lugares)
    ? aparato.anclajeEspacioTemporal.lugares
    : [];
  const etimologias = Array.isArray(aparato?.etimologias) ? aparato.etimologias : [];
  const fuentes = Array.isArray(aparato?.fuentes) ? aparato.fuentes : [];

  if (!periodo && !datacion && !lugares.length && !etimologias.length && !fuentes.length) {
    return null;
  }

  const cardCls = isLight
    ? 'bg-[#ECE6D8] border-[#D5CCB8] text-[#1C1A17]'
    : 'bg-[#1E1F20] border-white/[0.07] text-[#E3E3E3]';
  const mutedCls = isLight ? 'text-[#5A5347]' : 'text-[#9AA0A6]';
  const accentCls = isLight ? 'text-[#7C4A1E]' : 'text-[#A8C7FA]';

  return (
    <section
      className={`mt-10 pt-6 border-t space-y-4 ${
        isLight ? 'border-[#D5CCB8]' : 'border-white/[0.08]'
      }`}
    >
      <div className={`text-[11px] font-mono uppercase tracking-wider ${accentCls}`}>
        Aparato Crítico Verificado
      </div>

      {(periodo || datacion) && (
        <div className={`p-3.5 rounded-xl border text-xs flex flex-wrap gap-3 ${cardCls}`}>
          {periodo && (
            <span>
              <strong>Período:</strong> {periodo}
            </span>
          )}
          {datacion && (
            <span>
              · <strong>Datación:</strong> {datacion}
            </span>
          )}
          {lugares.length > 0 && (
            <span>
              · <strong>Sitios:</strong> {lugares.map((l: any) => l.nombre).join(' / ')}
            </span>
          )}
        </div>
      )}

      {etimologias.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {etimologias.map((et: any, i: number) => (
            <div key={i} className={`p-3 rounded-xl border text-xs space-y-1 ${cardCls}`}>
              <div className="font-semibold">
                {et.termino} <span className={`font-normal ${mutedCls}`}>({et.lenguaOrigen})</span>
              </div>
              <div className={`font-mono text-[11px] ${accentCls}`}>{et.raices}</div>
              <div className={mutedCls}>{et.sentidoEnTexto}</div>
            </div>
          ))}
        </div>
      )}

      {fuentes.length > 0 && (
        <ul className="space-y-1.5 text-xs">
          {fuentes.map((f: any, i: number) => (
            <li key={i} className={`p-2.5 rounded-xl border ${cardCls}`}>
              <strong>{f.autor}</strong> ({f.anio || 's/f'}). <em>{f.obra}</em>
              {f.editorial ? `, ${f.editorial}` : ''}.
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export const LienzoPielEditorial: React.FC<Props> = ({
  piece,
  piel,
  frontmatter,
  aparato,
  renderedHtml,
  onOpenZoom,
}) => {
  const hero = frontmatter?.heroImage || '';

  // ── PIEL 6: SCROLLYTELLING CARTOGRÁFICO (LENIS + GSAP + MAPLIBRE GL) ──────
  if (piel === 'scrollytelling-cartografico') {
    return (
      <ScrollytellingCartograficoView
        piece={piece}
        frontmatter={frontmatter}
        aparato={aparato}
        renderedHtml={renderedHtml}
        onOpenZoom={onOpenZoom}
      />
    );
  }

  // ── PIEL 5: PAPEL DE ARCHIVO (E-INK DIURNO) ───────────────────────────────
  if (piel === 'papel-archivo') {
    return (
      <div className="flex-1 overflow-y-auto bg-[#F6F2E9] text-[#1C1A17] px-8 py-10 select-text">
        <article className="max-w-2xl mx-auto space-y-6">
          <div className="border-b border-[#D5CCB8] pb-5 space-y-2">
            <div className="text-[10px] font-mono uppercase tracking-[0.22em] text-[#7C4A1E]">
              Archivo Impreso · {piece.coleccion} · {frontmatter?.author || 'Xavier Benítez'}
            </div>
            <h1
              className="text-3xl sm:text-4xl font-semibold text-[#141210] leading-tight"
              style={{ fontFamily: "'Newsreader', Georgia, serif" }}
            >
              {piece.titulo}
            </h1>
            {piece.subtitulo && (
              <p className="text-base italic text-[#4E473D]" style={{ fontFamily: "'Newsreader', serif" }}>
                {piece.subtitulo}
              </p>
            )}
          </div>

          {hero && (
            <figure className="relative rounded-xl overflow-hidden border border-[#D5CCB8] bg-[#E8E1D1]">
              <img src={hero} alt={piece.titulo} className="w-full max-h-[360px] object-cover grayscale-[18%] contrast-[1.03]" />
              <button
                type="button"
                onClick={() => onOpenZoom(hero)}
                className="absolute bottom-3 right-3 px-3 py-1 rounded-full bg-[#1C1A17]/85 text-[11px] text-[#F6F2E9] cursor-pointer"
              >
                Lupa OpenSeadragon ↗
              </button>
            </figure>
          )}

          <div
            className="prose prose-stone max-w-none text-[#1C1A17] leading-[1.82] text-[16.5px]"
            style={{ fontFamily: "'Newsreader', Georgia, serif" }}
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />

          <AparatoCriticoBlock aparato={aparato} isLight />
        </article>
      </div>
    );
  }

  // ── PIEL 7: DOSSIER MUSEOGRÁFICO (SWISS GRID 12 COLUMNAS) ─────────────────
  if (piel === 'dossier-museografico') {
    const lugares = Array.isArray(aparato?.anclajeEspacioTemporal?.lugares)
      ? aparato.anclajeEspacioTemporal.lugares
      : [];
    return (
      <div className="flex-1 overflow-y-auto bg-[#111214] text-[#E8E9EC] px-6 py-8 select-text">
        <div className="max-w-5xl mx-auto border border-white/15">
          {/* Fila superior Swiss Grid */}
          <div className="grid grid-cols-12 border-b border-white/15">
            <div className="col-span-12 md:col-span-4 p-5 border-b md:border-b-0 md:border-r border-white/15 font-mono text-[11px] space-y-2 text-[#9AA0A6]">
              <div className="text-white uppercase tracking-widest">FICHA MUSEOGRÁFICA</div>
              <div>ID: <span className="text-[#E8E9EC]">{piece.id}</span></div>
              <div>COLECCIÓN: <span className="text-[#E8E9EC]">{piece.coleccion}</span></div>
              <div>PERÍODO: <span className="text-[#A8C7FA]">{aparato?.anclajeEspacioTemporal?.periodo || 'Por definir'}</span></div>
              <div>DATACIÓN: <span className="text-[#E8E9EC]">{aparato?.anclajeEspacioTemporal?.datacion || '—'}</span></div>
              {lugares[0]?.wikidataId && (
                <div>WIKIDATA: <span className="text-[#A8C7FA]">{lugares[0].wikidataId}</span></div>
              )}
            </div>
            <div className="col-span-12 md:col-span-8 p-6 flex flex-col justify-between gap-4">
              <h1
                className="text-3xl sm:text-4xl font-semibold tracking-tight text-white leading-[1.1]"
                style={{ fontFamily: "'Geist', 'Inter', sans-serif" }}
              >
                {piece.titulo}
              </h1>
              {piece.subtitulo && <p className="text-sm text-[#A5AAB2]">{piece.subtitulo}</p>}
            </div>
          </div>

          {/* Fila principal 12 columnas */}
          <div className="grid grid-cols-12">
            <div className="col-span-12 md:col-span-4 p-5 border-b md:border-b-0 md:border-r border-white/15 space-y-4">
              {hero && (
                <div className="space-y-2">
                  <img src={hero} alt={piece.titulo} className="w-full aspect-[4/3] object-cover border border-white/15" />
                  <button
                    type="button"
                    onClick={() => onOpenZoom(hero)}
                    className="w-full py-1.5 border border-white/20 hover:border-[#A8C7FA] font-mono text-[10px] text-[#A8C7FA] uppercase tracking-wider cursor-pointer"
                  >
                    Inspección OpenSeadragon ↗
                  </button>
                </div>
              )}
              <div className="font-mono text-[10px] text-[#9AA0A6] uppercase tracking-wider pt-2 border-t border-white/10">
                Autoría: {frontmatter?.author || 'Xavier Benítez'} · TGP
              </div>
            </div>

            <div className="col-span-12 md:col-span-8 p-6 sm:p-8">
              <div
                className="prose prose-invert prose-sm sm:prose-base max-w-none text-[#DCDFE4] leading-relaxed"
                style={{ fontFamily: "'Inter', 'Geist', sans-serif" }}
                dangerouslySetInnerHTML={{ __html: renderedHtml }}
              />
              <AparatoCriticoBlock aparato={aparato} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── PIEL 1: VITRINA MODULAR (BENTO) ───────────────────────────────────────
  if (piel === 'vitrina-bento') {
    const etimologias = Array.isArray(aparato?.etimologias) ? aparato.etimologias : [];
    return (
      <div className="flex-1 overflow-y-auto bg-[#131314] text-[#E3E3E3] px-6 py-7 select-text">
        <div className="max-w-5xl mx-auto space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-7 p-6 rounded-3xl bg-[#1E1F20] border border-white/[0.08] flex flex-col justify-between gap-4">
              <div className="text-[10px] font-mono uppercase tracking-widest text-[#A8C7FA]">
                Vitrina Bento · {piece.coleccion}
              </div>
              <h1
                className="text-3xl font-bold text-white leading-tight"
                style={{ fontFamily: "'Fraunces', serif" }}
              >
                {piece.titulo}
              </h1>
              {piece.subtitulo && <p className="text-sm text-[#C4C7C5]">{piece.subtitulo}</p>}
            </div>

            <div className="md:col-span-5 rounded-3xl bg-[#1E1F20] border border-white/[0.08] overflow-hidden relative min-h-[220px]">
              {hero ? (
                <>
                  <img src={hero} alt={piece.titulo} className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => onOpenZoom(hero)}
                    className="absolute bottom-3 right-3 px-3 py-1 rounded-full bg-black/75 text-[11px] text-[#A8C7FA] border border-white/15 cursor-pointer"
                  >
                    Zoom ↗
                  </button>
                </>
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs text-[#9AA0A6] p-6">
                  Sin lámina principal (`@visual`)
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-8 p-6 sm:p-8 rounded-3xl bg-[#1A1B1E] border border-white/[0.07]">
              <div
                className="prose prose-invert prose-stone max-w-none text-[#E3E3E3] leading-relaxed"
                dangerouslySetInnerHTML={{ __html: renderedHtml }}
              />
            </div>
            <div className="md:col-span-4 space-y-4">
              <div className="p-5 rounded-3xl bg-[#1E1F20] border border-white/[0.08] space-y-2 text-xs">
                <div className="text-[10px] font-mono uppercase text-[#A8C7FA]">Anclaje Temporal</div>
                <div className="text-white font-medium">
                  {aparato?.anclajeEspacioTemporal?.periodo || 'Pendiente (/estructurar)'}
                </div>
                <div className="text-[#9AA0A6]">{aparato?.anclajeEspacioTemporal?.datacion || ''}</div>
              </div>

              {etimologias.slice(0, 3).map((et: any, i: number) => (
                <div key={i} className="p-4 rounded-3xl bg-[#1E1F20] border border-white/[0.08] text-xs space-y-1">
                  <div className="text-white font-medium">{et.termino}</div>
                  <div className="font-mono text-[11px] text-[#A8C7FA]">{et.raices}</div>
                  <div className="text-[#9AA0A6]">{et.sentidoEnTexto}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── PIEL 3: CINEMATIC DARK ────────────────────────────────────────────────
  if (piel === 'cinematic-dark') {
    return (
      <div className="flex-1 overflow-y-auto bg-[#070908] text-[#EAECEB] select-text">
        <header className="relative min-h-[340px] flex items-end p-8 sm:p-12 overflow-hidden border-b border-white/10">
          {hero && (
            <img
              src={hero}
              alt={piece.titulo}
              className="absolute inset-0 w-full h-full object-cover opacity-55"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#070908] via-[#070908]/65 to-transparent" />
          <div className="relative z-10 max-w-3xl space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-[0.25em] text-[#DFBE82]">
              Cinematic Dark · {piece.coleccion}
            </div>
            <h1
              className="text-4xl sm:text-5xl font-black text-white leading-[1.06]"
              style={{ fontFamily: "'Fraunces', serif" }}
            >
              {piece.titulo}
            </h1>
            {piece.subtitulo && <p className="text-base text-[#D0D5D2] max-w-2xl">{piece.subtitulo}</p>}
          </div>
          {hero && (
            <button
              type="button"
              onClick={() => onOpenZoom(hero)}
              className="absolute top-4 right-4 z-10 px-3 py-1.5 rounded-full bg-black/75 text-[11px] text-[#DFBE82] border border-[#DFBE82]/35 cursor-pointer"
            >
              OpenSeadragon ↗
            </button>
          )}
        </header>

        <article className="max-w-3xl mx-auto px-8 py-10">
          <div
            className="prose prose-invert prose-lg max-w-none text-[#E4E7E5] leading-relaxed"
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />
          <AparatoCriticoBlock aparato={aparato} />
        </article>
      </div>
    );
  }

  // ── PIEL 4: BROKEN EDITORIAL ──────────────────────────────────────────────
  if (piel === 'broken-editorial') {
    return (
      <div className="flex-1 overflow-y-auto bg-[#121213] text-[#EFECE6] px-6 sm:px-10 py-10 select-text">
        <article className="max-w-4xl mx-auto space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-end">
            <div className="md:col-span-8 space-y-3">
              <span className="inline-block px-2.5 py-0.5 bg-[#DFBE82] text-[#121213] font-mono text-[10px] font-bold uppercase tracking-widest">
                Broken Editorial · {piece.coleccion}
              </span>
              <h1
                className="text-4xl sm:text-5xl font-extrabold text-white leading-[1.03] -tracking-wide"
                style={{ fontFamily: "'Fraunces', serif" }}
              >
                {piece.titulo}
              </h1>
            </div>
            <div className="md:col-span-4 border-l-2 border-[#DFBE82] pl-4 text-xs font-mono text-[#B8B4AA] space-y-1">
              <div>{piece.subtitulo || 'Dossier asimétrico de investigación TGP.'}</div>
              <div className="text-[#DFBE82]">{frontmatter?.publishDate || ''}</div>
            </div>
          </div>

          {hero && (
            <figure className="relative md:ml-16 rounded-none overflow-hidden border border-white/15">
              <img src={hero} alt={piece.titulo} className="w-full max-h-[380px] object-cover" />
              <button
                type="button"
                onClick={() => onOpenZoom(hero)}
                className="absolute bottom-3 right-3 px-3 py-1 bg-black/85 font-mono text-[10px] text-[#DFBE82] border border-[#DFBE82]/40 cursor-pointer"
              >
                ZOOM 8X ↗
              </button>
            </figure>
          )}

          <div className="md:pl-16 max-w-3xl">
            <div
              className="prose prose-invert prose-stone max-w-none text-[#EAE6DE] leading-relaxed"
              dangerouslySetInnerHTML={{ __html: renderedHtml }}
            />
            <AparatoCriticoBlock aparato={aparato} />
          </div>
        </article>
      </div>
    );
  }

  // ── PIEL 2 (DEFECTO): DARK ACADEMIA ───────────────────────────────────────
  return (
    <div className="flex-1 overflow-y-auto bg-[#141311] text-[#EAE4D8] px-8 py-9 select-text">
      <article className="max-w-3xl mx-auto space-y-6">
        {hero && (
          <figure className="relative group rounded-2xl overflow-hidden border border-[#DFBE82]/25 bg-black">
            <img src={hero} alt={piece.titulo} className="w-full max-h-[380px] object-cover" />
            <button
              type="button"
              onClick={() => onOpenZoom(hero)}
              className="absolute bottom-3 right-3 px-3 py-1.5 rounded-full bg-black/75 hover:bg-black text-[11px] text-[#DFBE82] border border-[#DFBE82]/35 cursor-pointer transition"
            >
              Zoom OpenSeadragon ↗
            </button>
          </figure>
        )}

        <div className="space-y-2 border-b border-[#DFBE82]/20 pb-5">
          <div className="flex items-center gap-2 text-[11px] font-mono text-[#DFBE82] uppercase tracking-wider">
            <span>{piece.coleccion}</span>
            <span className="text-[#8F877A]">·</span>
            <span className="text-[#8F877A]">{piece.estado}</span>
          </div>
          <h1
            className="text-3xl sm:text-4xl font-bold text-[#FBF7EE] leading-tight"
            style={{ fontFamily: "'Newsreader', 'Fraunces', serif" }}
          >
            {piece.titulo}
          </h1>
          {piece.subtitulo && (
            <p className="text-base italic text-[#C7BFA9]" style={{ fontFamily: "'Newsreader', serif" }}>
              {piece.subtitulo}
            </p>
          )}
        </div>

        <div
          className="prose prose-invert prose-stone max-w-none text-[#E8E2D6] leading-[1.78]"
          style={{ fontFamily: "'Newsreader', Georgia, serif" }}
          dangerouslySetInnerHTML={{ __html: renderedHtml }}
        />

        <AparatoCriticoBlock aparato={aparato} />
      </article>
    </div>
  );
};
