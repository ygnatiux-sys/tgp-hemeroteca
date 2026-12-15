// src/components/estudio/ScrollytellingCartograficoView.tsx
// Piel Editorial #6: Scrollytelling Cartográfico
// Combina MapLibre GL (estilo oscuro sin API key) + Lenis smooth scroll + GSAP ScrollTrigger.
// Carga 100 % en cliente vía dynamic import (0 KB en páginas públicas de Astro).

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PiezaMaestraRow } from '../../lib/estudio-core';

interface LugarGeo {
  nombre: string;
  coordenadas: [number, number]; // [lat, lng] en aparato_critico_json
  wikidataId?: string;
}

interface Props {
  piece: PiezaMaestraRow;
  frontmatter: any;
  aparato: any;
  renderedHtml: string;
  onOpenZoom: (url: string) => void;
}

const DEFAULT_LUGARES: LugarGeo[] = [
  {
    nombre: 'Göbekli Tepe, Anatolia Sudoriental',
    coordenadas: [37.2231, 38.9225],
    wikidataId: 'Q211819',
  },
];

export const ScrollytellingCartograficoView: React.FC<Props> = ({
  piece,
  frontmatter,
  aparato,
  renderedHtml,
  onOpenZoom,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const [activeLugarIdx, setActiveLugarIdx] = useState(0);
  const [mapReady, setMapReady] = useState(false);

  const lugares: LugarGeo[] = useMemo(() => {
    const raw = aparato?.anclajeEspacioTemporal?.lugares;
    if (Array.isArray(raw) && raw.length > 0) {
      const valid = raw.filter(
        (l: any) =>
          Array.isArray(l?.coordenadas) &&
          l.coordenadas.length >= 2 &&
          Number.isFinite(Number(l.coordenadas[0])) &&
          Number.isFinite(Number(l.coordenadas[1]))
      );
      if (valid.length > 0) {
        return valid.map((l: any) => ({
          nombre: String(l.nombre || 'Sitio arqueológico'),
          coordenadas: [Number(l.coordenadas[0]), Number(l.coordenadas[1])] as [number, number],
          wikidataId: l.wikidataId ? String(l.wikidataId) : undefined,
        }));
      }
    }
    return DEFAULT_LUGARES;
  }, [aparato]);

  // Dividir el HTML renderizado por encabezados <h2> para crear capítulos sincronizados
  const chapters = useMemo(() => {
    const parts = renderedHtml.split(/(?=<h2\b)/i).filter((s) => s.trim().length > 0);
    return parts.length > 0 ? parts : [renderedHtml];
  }, [renderedHtml]);

  const flyToLugar = (idx: number) => {
    const target = lugares[idx % lugares.length];
    if (!target) return;
    setActiveLugarIdx(idx % lugares.length);
    const map = mapRef.current;
    if (map) {
      map.flyTo({
        center: [target.coordenadas[1], target.coordenadas[0]], // MapLibre usa [lng, lat]
        zoom: 6.5,
        pitch: 42,
        bearing: (idx % 3) * 14 - 14,
        speed: 0.9,
        essential: true,
      });
    }
  };

  useEffect(() => {
    let cancelled = false;
    let lenisInstance: any = null;
    let rafId = 0;
    const triggers: any[] = [];

    (async () => {
      try {
        const [maplibreMod, lenisMod, gsapMod, stMod] = await Promise.all([
          import('maplibre-gl'),
          import('lenis'),
          import('gsap'),
          import('gsap/ScrollTrigger'),
        ]);
        await import('maplibre-gl/dist/maplibre-gl.css');

        if (cancelled || !mapContainerRef.current || !scrollContainerRef.current) return;

        const maplibregl = maplibreMod.default || maplibreMod;
        const Lenis = lenisMod.default || lenisMod;
        const gsap = gsapMod.default || gsapMod;
        const ScrollTrigger = stMod.ScrollTrigger || stMod.default;
        gsap.registerPlugin(ScrollTrigger);

        const first = lugares[0];
        const map = new maplibregl.Map({
          container: mapContainerRef.current,
          style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
          center: [first.coordenadas[1], first.coordenadas[0]],
          zoom: 5.5,
          pitch: 38,
          attributionControl: false,
        });

        map.on('load', () => {
          if (cancelled) return;
          setMapReady(true);
          lugares.forEach((loc, idx) => {
            const markerEl = document.createElement('div');
            markerEl.style.width = '14px';
            markerEl.style.height = '14px';
            markerEl.style.borderRadius = '9999px';
            markerEl.style.background = idx === 0 ? '#A8C7FA' : '#DFBE82';
            markerEl.style.border = '2px solid #131314';
            markerEl.style.boxShadow = '0 0 14px rgba(168, 199, 250, 0.75)';
            markerEl.style.cursor = 'pointer';
            markerEl.title = loc.nombre;
            markerEl.addEventListener('click', () => flyToLugar(idx));

            new maplibregl.Marker({ element: markerEl })
              .setLngLat([loc.coordenadas[1], loc.coordenadas[0]])
              .addTo(map);
          });
        });

        mapRef.current = map;

        // Scroll suave con Lenis dentro de la columna narrativa
        lenisInstance = new Lenis({
          wrapper: scrollContainerRef.current,
          content: scrollContainerRef.current.firstElementChild as HTMLElement,
          duration: 1.05,
          smoothWheel: true,
        });

        const raf = (time: number) => {
          lenisInstance?.raf(time);
          rafId = requestAnimationFrame(raf);
        };
        rafId = requestAnimationFrame(raf);

        // GSAP ScrollTrigger por capítulo -> vuela el mapa MapLibre al lugar correspondiente
        const chapterEls = scrollContainerRef.current.querySelectorAll('[data-geo-chapter]');
        chapterEls.forEach((el, idx) => {
          const st = ScrollTrigger.create({
            trigger: el,
            scroller: scrollContainerRef.current,
            start: 'top 55%',
            end: 'bottom 45%',
            onEnter: () => flyToLugar(idx),
            onEnterBack: () => flyToLugar(idx),
          });
          triggers.push(st);
        });
      } catch (err) {
        console.warn('[ScrollytellingCartografico] Fallback sin WebGL:', err);
      }
    })();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      triggers.forEach((t) => {
        try {
          t.kill();
        } catch {}
      });
      if (lenisInstance) {
        try {
          lenisInstance.destroy();
        } catch {}
      }
      if (mapRef.current) {
        try {
          mapRef.current.remove();
        } catch {}
        mapRef.current = null;
      }
    };
  }, [lugares, chapters.length]);

  const activeLugar = lugares[activeLugarIdx] || lugares[0];

  return (
    <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 bg-[#121315] text-[#E3E3E3] overflow-hidden select-text">
      {/* COLUMNA IZQUIERDA: NARRATIVA CON LENIS + GSAP SCROLLTRIGGER */}
      <div ref={scrollContainerRef} className="lg:col-span-6 h-full overflow-y-auto px-7 py-8">
        <div className="max-w-xl mx-auto space-y-8 pb-24">
          <div className="space-y-3 border-b border-white/10 pb-6">
            <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#A8C7FA]">
              Scrollytelling Cartográfico · {aparato?.anclajeEspacioTemporal?.periodo || piece.coleccion}
            </div>
            <h1
              className="text-3xl font-bold text-white leading-tight"
              style={{ fontFamily: "'Fraunces', 'Newsreader', serif" }}
            >
              {piece.titulo}
            </h1>
            {piece.subtitulo && <p className="text-sm text-[#C4C7C5]">{piece.subtitulo}</p>}

            {frontmatter?.heroImage && (
              <figure className="relative rounded-xl overflow-hidden border border-white/10 mt-4">
                <img
                  src={frontmatter.heroImage}
                  alt={piece.titulo}
                  className="w-full max-h-60 object-cover"
                />
                <button
                  type="button"
                  onClick={() => onOpenZoom(frontmatter.heroImage)}
                  className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/75 text-[10px] text-[#A8C7FA] border border-white/15 cursor-pointer"
                >
                  OpenSeadragon ↗
                </button>
              </figure>
            )}
          </div>

          {chapters.map((html, idx) => {
            const loc = lugares[idx % lugares.length];
            return (
              <section
                key={idx}
                data-geo-chapter={idx}
                className="p-5 rounded-2xl bg-[#1A1C20]/85 border border-white/[0.07] space-y-3 transition hover:border-[#A8C7FA]/35"
              >
                <div className="flex items-center justify-between text-[10px] font-mono text-[#9AA0A6]">
                  <span>ESTACIÓN 0{idx + 1}</span>
                  <button
                    type="button"
                    onClick={() => flyToLugar(idx)}
                    className="text-[#A8C7FA] hover:underline cursor-pointer"
                  >
                    📍 {loc.nombre}
                  </button>
                </div>
                <div
                  className="prose prose-invert prose-sm max-w-none text-[#E3E3E3] leading-relaxed"
                  dangerouslySetInnerHTML={{ __html: html }}
                />
              </section>
            );
          })}
        </div>
      </div>

      {/* COLUMNA DERECHA: MAPA MAPLIBRE GL FIJO */}
      <div className="lg:col-span-6 relative h-72 lg:h-full border-t lg:border-t-0 lg:border-l border-white/10 bg-[#0B0C0E]">
        <div ref={mapContainerRef} className="w-full h-full" />

        {/* Tarjeta flotante de coordenadas y selector de sitios */}
        <div className="absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="pointer-events-auto px-3 py-2 rounded-xl bg-[#131314]/90 backdrop-blur-md border border-white/10 text-xs shadow-xl">
            <div className="text-[10px] font-mono uppercase text-[#A8C7FA]">
              {mapReady ? 'MapLibre GL · Activo' : 'Cargando cartografía...'}
            </div>
            <div className="font-medium text-white mt-0.5">{activeLugar.nombre}</div>
            <div className="text-[10px] font-mono text-[#9AA0A6]">
              {activeLugar.coordenadas[0].toFixed(4)}°, {activeLugar.coordenadas[1].toFixed(4)}°
              {activeLugar.wikidataId ? ` · Wikidata ${activeLugar.wikidataId}` : ''}
            </div>
          </div>

          {lugares.length > 1 && (
            <div className="pointer-events-auto flex flex-wrap gap-1">
              {lugares.map((l, idx) => (
                <button
                  key={l.nombre}
                  type="button"
                  onClick={() => flyToLugar(idx)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-mono border cursor-pointer transition ${
                    idx === activeLugarIdx
                      ? 'bg-[#A8C7FA] text-[#041E49] border-[#A8C7FA] font-semibold'
                      : 'bg-[#131314]/85 text-[#C4C7C5] border-white/15 hover:text-white'
                  }`}
                >
                  0{idx + 1} · {l.nombre.split(',')[0]}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
