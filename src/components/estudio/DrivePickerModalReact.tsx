// src/components/estudio/DrivePickerModalReact.tsx
// Modal @drive con Radix Dialog: busca y lee Google Docs, Sheets, CSV y Markdown desde Google Drive API v3
// (vía proxy seguro /api/estudio/drive -> Cloud Run tgp-mind) + carga directa local de .csv / .md / .txt.

import React, { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

interface Props {
  open: boolean;
  initialQuery?: string;
  onOpenChange: (open: boolean) => void;
  onImportContent: (title: string, content: string, sourceLabel: string) => void;
}

function formatMimeBadge(mime: string): string {
  if (mime.includes('document')) return 'Google Doc';
  if (mime.includes('spreadsheet')) return 'Google Sheet (CSV)';
  if (mime.includes('csv')) return 'CSV';
  if (mime.includes('markdown')) return 'Markdown';
  return 'Texto';
}

export const DrivePickerModalReact: React.FC<Props> = ({
  open,
  initialQuery = '',
  onOpenChange,
  onImportContent,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [readingId, setReadingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsScope, setNeedsScope] = useState(false);
  const localInputRef = useRef<HTMLInputElement | null>(null);

  async function searchDrive(overrideQ?: string) {
    const q = (overrideQ ?? query).trim();
    setLoading(true);
    setErrorMsg(null);
    setNeedsScope(false);
    try {
      const res = await fetch(`/api/estudio/drive?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!data.ok) {
        setNeedsScope(Boolean(data.needsDriveScope));
        throw new Error(data.error || 'No se pudo consultar Google Drive.');
      }
      setFiles(data.files || []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error consultando Google Drive.');
      setFiles([]);
    } finally {
      setLoading(false);
    }
  }

  async function readDriveFile(file: DriveFileItem) {
    setReadingId(file.id);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/estudio/drive?fileId=${encodeURIComponent(file.id)}&mimeType=${encodeURIComponent(file.mimeType)}`
      );
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Error leyendo archivo de Drive.');
      onImportContent(file.name, String(data.content || ''), `Google Drive (${formatMimeBadge(file.mimeType)})`);
      onOpenChange(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo leer el contenido.');
    } finally {
      setReadingId(null);
    }
  }

  async function handleLocalDocFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    onImportContent(file.name, text.slice(0, 24000), 'Archivo local');
    onOpenChange(false);
  }

  useEffect(() => {
    if (open) {
      if (initialQuery) setQuery(initialQuery);
      searchDrive(initialQuery);
    }
  }, [open, initialQuery]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[94vw] max-w-2xl max-h-[82vh] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-[#1E1F20] border border-white/10 shadow-2xl flex flex-col overflow-hidden text-[#E3E3E3] outline-none">
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#A8C7FA]">
                @drive · Google Drive API v3 (Docs / Sheets / CSV / MD)
              </div>
              <Dialog.Title className="text-sm font-medium text-white">
                Selector de Documentos y CSVs
              </Dialog.Title>
            </div>
            <Dialog.Close className="w-8 h-8 rounded-full hover:bg-[#282A2C] text-[#9AA0A6] hover:text-white flex items-center justify-center cursor-pointer">
              ✕
            </Dialog.Close>
          </div>

          <div className="p-5 space-y-4 overflow-y-auto">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                searchDrive();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por nombre en tu Google Drive (Docs, Sheets, CSV)..."
                className="flex-1 px-3.5 py-2 rounded-full bg-[#131314] border border-white/10 text-xs text-white outline-none focus:border-[#A8C7FA]/50"
              />
              <button
                type="submit"
                disabled={loading}
                className="px-4 py-2 rounded-full bg-[#A8C7FA] hover:bg-[#C2E7FF] text-[#041E49] text-xs font-semibold cursor-pointer transition disabled:opacity-50"
              >
                {loading ? 'Buscando...' : 'Buscar'}
              </button>
              <input
                ref={localInputRef}
                type="file"
                accept=".csv,.md,.txt,.json"
                className="hidden"
                onChange={handleLocalDocFile}
              />
              <button
                type="button"
                onClick={() => localInputRef.current?.click()}
                className="px-3.5 py-2 rounded-full bg-[#282A2C] hover:bg-[#33363A] border border-white/10 text-xs text-[#E3E3E3] cursor-pointer transition"
                title="Cargar un .csv, .md o .txt desde tu PC"
              >
                Local .CSV/.MD
              </button>
            </form>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-500/30 text-xs text-amber-200 space-y-1.5">
                <div>⚠️ {errorMsg}</div>
                {needsScope && (
                  <div className="text-[11px] text-amber-100/80">
                    Tip: el token OAuth actual en Cloud Run solo tiene permiso de Google Photos. Para listar Google Drive en vivo, basta agregar el scope <code className="text-white">drive.readonly</code> al refresh token (o usar el botón <strong>Local .CSV/.MD</strong> mientras tanto).
                  </div>
                )}
              </div>
            )}

            {loading ? (
              <div className="text-xs text-[#9AA0A6] py-6 text-center">Consultando Google Drive API v3...</div>
            ) : files.length === 0 && !errorMsg ? (
              <div className="text-xs text-[#9AA0A6] py-6 text-center">
                No se encontraron documentos con ese filtro.
              </div>
            ) : (
              <div className="space-y-2">
                {files.map((f) => (
                  <div
                    key={f.id}
                    className="p-3 rounded-xl bg-[#131314] border border-white/[0.07] hover:border-[#A8C7FA]/35 flex items-center justify-between gap-3 transition"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white truncate">{f.name}</div>
                      <div className="text-[10px] font-mono text-[#9AA0A6] mt-0.5">
                        {formatMimeBadge(f.mimeType)}
                        {f.modifiedTime ? ` · ${f.modifiedTime.slice(0, 10)}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(readingId)}
                      onClick={() => readDriveFile(f)}
                      className="px-3 py-1.5 rounded-full bg-[#004A77] hover:bg-[#005B94] text-[#C2E7FF] text-[11px] font-medium shrink-0 cursor-pointer transition disabled:opacity-50"
                    >
                      {readingId === f.id ? 'Leyendo...' : 'Inyectar al Copiloto'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
