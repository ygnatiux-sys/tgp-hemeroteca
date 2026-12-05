# Inventario Maestro de Proyectos y Buckets GCP — Referencia IA (TGP)

> **Última auditoría:** 2026-12-05  
> **Propósito:** Mapa de referencia rápida para agentes de IA sobre qué proyectos, cuentas y buckets de Google Cloud Storage (GCS) existen en el ecosistema de **The Great Puzzle Project**, dónde viven los lotes `.jsonl` / chunks de libros y qué cuenta autentica cada proyecto.

---

## 1. Cuentas `gcloud` Detectadas en Local (Windows)

| Cuenta en `gcloud auth list` | Identidad efectiva en IAM | Proyectos accesibles actualmente por CLI |
| :--- | :--- | :--- |
| `thegreatpuzzleproject@gmail.com` | `thegreatpuzzleproject@gmail.com` | `tgp-paralelo-alternativo`, `project-76a13f12-dd16-49af-8e5`, `gen-lang-client-0424300999` |
| `ygnatiux@gmail.com` *(activa por defecto)* | `contacto@thegreatpuzzleproject.com` | `project-e28e5a5c-090e-45f7-906` *(sin buckets)* |
| `vertex-web-final@tgp-mind.iam.gserviceaccount.com` | Service Account | Sin permiso `storage.buckets.list` en `tgp-mind` |

> **Bloqueo detectado (403):** Los proyectos `the-great-puzzle-project-2025`, `tgp-mind`, `tgp-voces-2026` y `HEMEROTECA 2026` pertenecen a la cuenta dueña con la que iniciás sesión en Google Cloud Console (foto de perfil en navegador). Para habilitar lectura por CLI en esos buckets hay que ejecutar una sola vez `gcloud auth login` eligiendo esa cuenta dueña.

---

## 2. Mapa Completo de Proyectos y Buckets

### A. Proyecto `the-great-puzzle-project-2025` (*The Great Puzzle Project 2025*)
*Estado CLI:* Pendiente de `gcloud auth login` con la cuenta dueña (403 con las cuentas actuales).  
*Buckets confirmados en Consola:*
1. **`gs://tgp-datalake-2026-master-672/`** — `Region: us-central1` (Iowa) · Standard · Creado `24 ene 2026`
2. **`gs://tgp-ideas-storage-2025/`** — `Multi-region: us` · Standard · Creado `2 dic 2025`
3. **`gs://tgp-archive-us-central1-2026/`** — `Region: us-central1` (Iowa) · Standard · Creado `9 ene 2026`

*(Candidatos principales donde buscar los chunks de los 172 PDFs).*

---

### B. Proyecto `tgp-paralelo-alternativo` (*tgp paralelo alternativo*)
*Estado CLI:* **Auditado 100 %** con `--account=thegreatpuzzleproject@gmail.com`.

1. **`gs://tgp-alternativo-paralelo/`** — `Region: us-central1` (Iowa) · **~204.6 MiB totales**
   - `gs://tgp-alternativo-paralelo/chatgpt2026_fase2/input/` (`46.16 MiB` → `batch_input.jsonl`)
   - `gs://tgp-alternativo-paralelo/chatgpt2026_fase2/output/` (`48.07 MiB` → `prediction-model-2026-12-04.../predictions.jsonl`)
   - `gs://tgp-alternativo-paralelo/fase3/lote_a_puras/` (`39.82 MiB` → `input.jsonl` + `predictions.jsonl`)
   - `gs://tgp-alternativo-paralelo/fase3/lote_a_reintento/` (`19.92 MiB` → `parte_1/...`)
   - `gs://tgp-alternativo-paralelo/fase3/lote_b_mixtas/` (`50.62 MiB`)
2. **`gs://run-sources-tgp-paralelo-alternativo-us-central1/`** — `Region: us-central1` (fuentes Cloud Run).

---

### C. Proyecto `tgp-mind` (*TGP Mind*)
*Estado CLI:* Pendiente de `gcloud auth login` con la cuenta dueña (403 con las cuentas actuales).  
*Buckets confirmados en Consola (10 buckets):*
1. **`gs://tgp-mind-memoria-iowa/`** — `Region: us-central1` (Iowa) · Standard · Creado `3 may 2026` *(Candidato principal de memoria/chunks en Iowa)*
2. **`gs://tgp-editorial-vault-tgp-mind/`** — `Region: us-central1` (Iowa) · Standard · Creado `25 oct 2026`
3. **`gs://tgp-mind-batch-temp-2026/`** — `Region: us-central1` (Iowa) · Standard · Creado `3 dic 2026`
4. **`gs://tgp-mind-agent-assist-artifacts/`** — `Multi-region: us` · Standard · Creado `22 oct 2026`
5. **`gs://tgp-mind_cloudbuild/`** — `Multi-region: us` · Standard · Creado `7 may 2026`
6. **`gs://tgp-video-final/`** — `Region: us-central1` (Iowa) · Standard · Creado `7 may 2026`
7. **`gs://run-sources-tgp-mind-us-central1/`** — `Region: us-central1` (fuentes Cloud Run) · Creado `4 may 2026`
8. **`713934653057_740098304_us_c...`** (x3 buckets Vertex/staging en `us-central1`, `16–17 oct 2026`)

---

### D. Otros Proyectos del Ecosistema (Consola GCP)
- **`tgp-voces-2026`** (*TGP-Voces-2026*):
  - `ai-studio-bucket-567358274178-...` (`Region: us-east1`)
  - `run-sources-tgp-voces-2026-us-c...` (`Region: us-central1`)
- **`gen-lang-client-0266261007`** (*HEMEROTECA 2026*):
  - `ai-studio-bucket-322657792252-...` (`Region: us-east1`)
- **`project-76a13f12-dd16-49af-8e5`** (*My First Project* — `thegreatpuzzleproject@gmail.com`):
  - `gs://tgp-paralelo-alternativo/` (`Region: us-central1`) — **vacío**.
- **Otros proyectos visibles en selector (pendientes de auditoría CLI tras login):**
  - `tgp-mind`
  - `agente-tgp-voz`
  - `gen-lang-client-0675235088` (*TGP-Mind*)
  - `gen-lang-client-0575910484` (*Programar VS Code 2026*)

---

## 3. Comando para Desbloquear Auditoría Completa de `the-great-puzzle-project-2025`

Ejecutar una sola vez en terminal y seleccionar la cuenta dueña de `The Great Puzzle Project 2025`:

```powershell
gcloud auth login
```

Luego el agente puede inspeccionar los 3 buckets con:

```powershell
gcloud storage ls -r gs://tgp-datalake-2026-master-672/
gcloud storage ls -r gs://tgp-ideas-storage-2025/
gcloud storage ls -r gs://tgp-archive-us-central1-2026/
```
