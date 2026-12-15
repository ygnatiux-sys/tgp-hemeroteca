// src/components/estudio/OpenSeadragonViewer.tsx
// Visor de zoom profundo (hasta 8x) sobre láminas de R2 / evidencia_visual (reemplaza Flipbook 3D).

import React, { useEffect, useRef, useState } from 'react';

export interface EvidenciaItem {
  id: string;
  r2_key?: string;
  url_publica: string;
  origen?: string;
  fuente_original_url?: string | null;
  licencia?: string;
  atribucion?: string;
  ancho_px?: number | null;
  alto_px?: number | null;
  alt_text: string;
  caption_editorial?: string | null;
  estado?: 'curada_externa' | 'archivada_r2' | string;
  pieza_id?: string | null;
  tesina_id?: string | null;
}

interface Props {
  heroImage?: string;
  evidencias: EvidenciaItem[];
  activeImageUrl?: string;
  onSelectImage: (url: string, item?: EvidenciaItem) => void;
  onOpenVisualModal: () => void;
}

export const OpenSeadragonViewer: React.FC<Props> = ({
  heroImage,
  evidencias,
  activeImageUrl,
  onSelectImage,
  onOpenVisualModal,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<any>(null);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [viewerError, setViewerError] = useState<string | null>(null);

  const resolvedUrl =
    activeImageUrl || heroImage || evidencias[0]?.url_publica || '';

  // Enrutar láminas de storage.thegreatpuzzleproject.com por nuestro proxy same-origin /api/estudio/media
  // para evitar bloqueos CORS en WebGL/Canvas (OpenSeadragon) tanto en preview como en producción.
  const osdSafeUrl = resolvedUrl.startsWith('https://storage.thegreatpuzzleproject.com/')
    ? `/api/estudio/media?key=${encodeURIComponent(
        resolvedUrl.replace('https://storage.thegreatpuzzleproject.com/', '')
      )}`
    : resolvedUrl;

  const currentMeta = evidencias.find((e) => e.url_publica === resolvedUrl);

  useEffect(() => {
    if (!containerRef.current || !osdSafeUrl) return;
    let cancelled = false;
    setViewerError(null);

    (async () => {
      try {
        const mod = await import('openseadragon');
        const OpenSeadragon = mod.default || mod;
        if (cancelled || !containerRef.current) return;

        if (viewerRef.current) {
          try {
            viewerRef.current.destroy();
          } catch {}
          viewerRef.current = null;
        }

        const viewer = OpenSeadragon({
          element: containerRef.current,
          tileSources: {
            type: 'image',
            url: osdSafeUrl,
            buildPyramid: false,
          } as any,
          prefixUrl: '',
          showNavigationControl: false,
          showNavigator: true,
          navigatorPosition: 'TOP_RIGHT',
          navigatorBackground: '#131314',
          navigatorBorderColor: 'rgba(168, 199, 250, 0.35)',
          maxZoomPixelRatio: 8,
          minZoomImageRatio: 0.65,
          visibilityRatio: 0.85,
          constrainDuringPan: true,
          animationTime: 0.45,
          crossOriginPolicy: 'Anonymous',
        });

        viewer.addHandler('zoom', (evt: any) => {
          if (!cancelled && typeof evt.zoom === 'number') {
            setZoomLevel(Number(evt.zoom.toFixed(2)));
          }
        });

        viewer.addHandler('open-failed', () => {
          if (!cancelled) {
            setViewerError('No se pudo cargar la lámina en OpenSeadragon (verificá CORS o URL R2).');
          }
        });

        viewerRef.current = viewer;
      } catch (err: any) {
        if (!cancelled) {
          setViewerError(err?.message || 'Error inicializando OpenSeadragon.');
        }
      }
    })();

    return () => {
      cancelled = true;
      if (viewerRef.current) {
        try {
          viewerRef.current.destroy();
        } catch {}
        viewerRef.current = null;
      }
    };
  }, [resolvedUrl]);

  const handleZoomBy = (factor: number) => {
    const v = viewerRef.current;
    if (!v?.viewport) return;
    v.viewport.zoomBy(factor);
    v.viewport.applyConstraints();
  };

  const handleReset = () => {
    const v = viewerRef.current;
    if (!v?.viewport) return;
    v.viewport.goHome();
  };

  if (!resolvedUrl) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4 bg-[#141518]">
        <div className="text-sm font-medium text-[#E3E3E3]">
          Sin lámina seleccionada para zoom profundo OpenSeadragon
        </div>
        <p className="text-xs text-[#9AA0A6] max-w-md">
          Ingerí una imagen desde local, Google Drive/Fotos o Wikimedia Commons (1600px) con{' '}
          <code className="px-1.5 py-0.5 rounded bg-[#282A2C] text-[#A8C7FA]">@visual</code> o{' '}
          <code className="px-1.5 py-0.5 rounded bg-[#282A2C] text-[#A8C7FA]">@wiki</code>.
        </p>
        <button
          type="button"
          onClick={onOpenVisualModal}
          className="px-4 py-2 rounded-full bg-[#A8C7FA] hover:bg-[#C2E7FF] text-[#041E49] text-xs font-semibold cursor-pointer transition"
        >
          Abrir @visual / @wiki
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0E0F12] relative">
      {/* Barra flotante de controles de zoom */}
      <div className="absolute top-3 left-3 z-20 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#1E1F20]/92 backdrop-blur-md border border-white/10 shadow-xl text-xs">
        <span className="font-mono text-[10px] text-[#A8C7FA] px-1.5">
          OpenSeadragon · {zoomLevel}x
        </span>
        <button
          type="button"
          onClick={() => handleZoomBy(1.5)}
          className="w-6 h-6 rounded-full bg-[#282A2C] hover:bg-[#35383C] text-white flex items-center justify-center cursor-pointer"
          title="Acercar"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => handleZoomBy(0.67)}
          className="w-6 h-6 rounded-full bg-[#282A2C] hover:bg-[#35383C] text-white flex items-center justify-center cursor-pointer"
          title="Alejar"
        >
          −
        </button>
        <button
          type="button"
          onClick={handleReset}
          className="px-2 py-0.5 rounded-full bg-[#282A2C] hover:bg-[#35383C] text-[10px] text-[#C4C7C5] cursor-pointer"
          title="Encuadre completo"
        >
          1:1
        </button>
        <button
          type="button"
          onClick={onOpenVisualModal}
          className="px-2.5 py-0.5 rounded-full bg-[#004A77] hover:bg-[#005B94] text-[10px] text-[#C2E7FF] cursor-pointer"
        >
          + Lámina
        </button>
      </div>

      {viewerError && (
        <div className="absolute top-14 left-3 z-20 px-3 py-1.5 rounded-xl bg-red-950/70 border border-red-500/30 text-xs text-red-200">
          {viewerError}
        </div>
      )}

      {/* Lienzo OpenSeadragon */}
      <div ref={containerRef} className="flex-1 w-full h-full min-h-[320px]" />

      {/* Metadatos + Tira de miniaturas de evidencia_visual */}
      <div className="shrink-0 bg-[#131314] border-t border-white/[0.08] px-4 py-2.5 flex items-center justify-between gap-4 overflow-x-auto">
        <div className="min-w-0 shrink-0 max-w-xs">
          <div className="text-xs font-medium text-white truncate">
            {currentMeta?.alt_text || 'Lámina activa'}
          </div>
          <div className="text-[10px] font-mono text-[#9AA0A6] truncate">
            {currentMeta ? `${currentMeta.origen || 'R2'} · ${currentMeta.licencia || 'Archivo TGP'}` : resolvedUrl}
          </div>
        </div>

        {evidencias.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto py-0.5">
            {evidencias.map((ev) => {
              const isSel = ev.url_publica === resolvedUrl;
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => onSelectImage(ev.url_publica, ev)}
                  title={ev.alt_text}
                  className={`w-12 h-9 rounded-lg overflow-hidden border shrink-0 cursor-pointer transition ${
                    isSel ? 'border-[#A8C7FA] ring-1 ring-[#A8C7FA]/50' : 'border-white/10 opacity-70 hover:opacity-100'
                  }`}
                >
                  <img src={ev.url_publica} alt={ev.alt_text} className="w-full h-full object-cover" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
