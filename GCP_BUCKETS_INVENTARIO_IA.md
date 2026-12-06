# Inventario Maestro de Proyectos, Buckets GCS y Tablas BigQuery — Referencia IA (TGP)

> **Última auditoría CLI verificada:** 2026-12-05 (autenticado como `ygnatiux@gmail.com` y `thegreatpuzzleproject@gmail.com`)  
> **Propósito:** Mapa de referencia definitivo para agentes de IA sobre dónde viven los PDFs originales, el texto extraído, los chunks listos para IA, las bases vectoriales y las tablas BigQuery de **The Great Puzzle Project**.

---

## 1. Cuentas `gcloud` en Local (Windows)

| Cuenta | Uso / Proyectos accesibles |
| :--- | :--- |
| `ygnatiux@gmail.com` *(activa por defecto)* | `the-great-puzzle-project-2025` (GCS + BigQuery), `tgp-mind` (GCS) |
| `thegreatpuzzleproject@gmail.com` | `tgp-paralelo-alternativo` (GCS), `project-76a13f12-dd16-49af-8e5`, `gen-lang-client-0424300999` |
| `contacto@thegreatpuzzleproject.com` | Sin permisos `storage.objects.list` en `the-great-puzzle-project-2025` ni `tgp-mind` |
| `vertex-web-final@tgp-mind.iam.gserviceaccount.com` | Service Account de `tgp-mind` |

---

## 2. Proyecto `the-great-puzzle-project-2025` (*The Great Puzzle Project 2025*)

### A. BigQuery — Dataset `the-great-puzzle-project-2025:RAW_DATA_TGP_2025`
*Auditado 100 % vía `bq ls` y `bq show`:*

1. **`the-great-puzzle-project-2025:RAW_DATA_TGP_2025.biblioteca_universal_TGP26`**
   - **Filas:** `14,283` | **Tamaño:** `774,450,959 bytes` (~`738.6 MB`)
   - **Esquema:**
     - `nombre_archivo` (`STRING`)
     - `contenido_texto` (`STRING`)
   - **Qué es:** Biblioteca de libros/documentos ya extraídos en texto plano listos para consulta o migración.

2. **`the-great-puzzle-project-2025:RAW_DATA_TGP_2025.cerebro_completo`**
   - **Filas:** `1,207,151` | **Tamaño:** `301,893,701 bytes` (~`287.9 MB`)
   - **Esquema:**
     - `fuente_archivo` (`STRING`)
     - `plataforma` (`STRING`)
     - `trimestre` (`STRING`)
     - `tipo` (`STRING`)
     - `texto` (`STRING`)
   - **Qué es:** Más de 1.2 millones de registros históricos/conversacionales segmentados por plataforma y trimestre.

---

### B. Cloud Storage (GCS) en `the-great-puzzle-project-2025`

1. **`gs://tgp-archive-us-central1-2026/`** (`Region: us-central1`, Iowa · Standard)
   - **`TGP_PROCESADOS/02_CHUNKS_PARA_IA/`** — **`790.63 MiB`** ⭐ **CHUNKS LISTOS PARA IA / MIGRACIÓN D1**
     - Archivos shardeados: `chunk-000000000000.json`, `chunk-000000000001.json`, `chunk-000000000002.json`, ...
   - **`TGP_PROCESADOS/01_TEXTO_CRUDO/`** — **`635.06 MiB`** (texto crudo extraído)
   - **`TGP_PROCESADOS/historial_takeout.json`** — `2 B`
   - **`TGP_Cerebro_Vectorial/`** ⭐ **CEREBRO VECTORIAL CHROMADB**
     - `chroma.sqlite3` — **`990.7 MB`** (`9 ene 2026`)
     - `97984f73-e0aa-46ce-88a7-cc5f8560b71a/` — Índice HNSW (`data_level0.bin` `189.6 MB`, `index_metadata.pickle` `10.4 MB`, `link_lists.bin` `971.6 KB`, `length.bin` `452.6 KB`, `header.bin` `100 B`)
   - **`tmp-avatar/`** — temporales de avatares

2. **`gs://tgp-ideas-storage-2025/`** (`Multi-region: us` · Standard) — **BIBLIOTECA ORIGINAL DE PDFs**
   - Carpetas temáticas confirmadas: `02_tradicion_occidental/` (`alquimia/`, `arte_musica/`, `cabala/`, `esoterismo_victoriano/`, `filosofia/`, `filosofia_contemporanea/`, `gnosis_historica/`, `literatura/`, `masoneria/`, `mitologia_comparada/`, `psicologia_profunda/`, `tarot_simbologia/`), `anomalias_arqueologicas/`, `anunnaki_sumeria/`, `arqueologia_galicia/`, `arqueologia_prehispanica/`, `atlantida/`, `autores_60s_90s/`, `conspiraciones/`, `egipto_alternativo/`, `historia_alternativa/`, `lenguas_antiguas/`, `megalitos/`, `ooparts_y_tecnologia/`, `tesla_files/` + PDFs individuales (Graham Hancock, Immanuel Velikovsky, etc.).

3. **`gs://tgp-datalake-2026-master-672/`** (`Region: us-central1`, Iowa · Standard)
   - **88 archivos `.jsonl`** cronológicos (`TGP_Gemini_1957_Q1.jsonl` … `TGP_Gemini_2018_Q2.jsonl`, `24 ene 2026`).

---

## 3. Proyecto `tgp-mind` (*TGP Mind*)

1. **`gs://tgp-mind-memoria-iowa/`** (`Region: us-central1`, Iowa · Standard)
   - **`TGP_PROCESADOS/`** — **`1.40 GiB`** ⭐ (copia/consolidado procesado más grande en Iowa)
   - **`corpus/`** — **`10.22 MiB`** (corpus maestro en `.md` / `.txt`):
     - `01_TGP_Arquitectura_Web_Dev_Patrones.md`
     - `02_TGP_Editorial_Arqueologia_Filosofia.md`
     - `03_TGP_Soluciones_Bugs_y_DevOps.md`
     - `04_TGP_Codice_Maestro_Doctrina_Xavier_Benitez.md`
     - `05_TGP_Catalogo_Obra_Tesis_Dossiers_Xavier_Benitez.md`
     - `Corpus_Base_TGP_Teoria_Historica mayo 2026.txt`
     - `MANIFIESTO ORIGINAL DE TGP-MIND.txt`
   - `MANIFIESTO ORIGINAL DE TGP-MIND.txt` (`4.10 KiB`) en raíz
   - `audio/` (`0 B`)
2. **`gs://tgp-editorial-vault-tgp-mind/`** (`us-central1`) → `tgp-editorial/`
3. **`gs://tgp-mind-batch-temp-2026/`** (`us-central1`) → `fase2/`
4. **`gs://tgp-mind-agent-assist-artifacts/`** (`Multi-region: us`)
5. **`gs://tgp-mind_cloudbuild/`** (`Multi-region: us`)
6. **`gs://tgp-video-final/`** (`us-central1`)
7. **`gs://run-sources-tgp-mind-us-central1/`** (`us-central1`)
8. **`713934653057_740098304_us_c...`** (x3 buckets Vertex/staging en `us-central1`)

---

## 4. Proyecto `tgp-paralelo-alternativo` (*cuenta `thegreatpuzzleproject@gmail.com`*)

1. **`gs://tgp-alternativo-paralelo/`** (`Region: us-central1`, Iowa) — **~204.6 MiB totales**
   - `chatgpt2026_fase2/input/` (`46.16 MiB` → `batch_input.jsonl`)
   - `chatgpt2026_fase2/output/` (`48.07 MiB` → `predictions.jsonl`)
   - `fase3/lote_a_puras/` (`39.82 MiB` → `input.jsonl` + `predictions.jsonl`)
   - `fase3/lote_a_reintento/` (`19.92 MiB`)
   - `fase3/lote_b_mixtas/` (`50.62 MiB`)
2. **`gs://run-sources-tgp-paralelo-alternativo-us-central1/`** (`us-central1`)

---

## 5. Otros Proyectos del Ecosistema (Consola GCP)
- **`tgp-voces-2026`**: `ai-studio-bucket-567358274178-...` (`us-east1`), `run-sources-tgp-voces-2026-us-c...` (`us-central1`)
- **`gen-lang-client-0266261007`** (*HEMEROTECA 2026*): `ai-studio-bucket-322657792252-...` (`us-east1`)
- **`project-76a13f12-dd16-49af-8e5`**: `gs://tgp-paralelo-alternativo/` (`us-central1`, vacío)

---

## 6. Nota de Migración a Cloudflare D1 / R2
- **Para migrar los chunks de libros sin reprocesar los 172 PDFs en Colab**, existen 3 fuentes ya listas:
  1. **Chunks JSON directos:** `gs://tgp-archive-us-central1-2026/TGP_PROCESADOS/02_CHUNKS_PARA_IA/` (`790.63 MiB`, formato `chunk-*.json`).
  2. **BigQuery SQL/JSON:** `the-great-puzzle-project-2025:RAW_DATA_TGP_2025.biblioteca_universal_TGP26` (`14,283` filas, `nombre_archivo` + `contenido_texto`).
  3. **ChromaDB SQLite:** `gs://tgp-archive-us-central1-2026/TGP_Cerebro_Vectorial/chroma.sqlite3` (`990.7 MB`).
- **Base D1 activa del proyecto (`wrangler.toml`):** `tgp-panlingua` (ID `a4c11340-cec3-4273-b6d0-5691a100f09a`).
