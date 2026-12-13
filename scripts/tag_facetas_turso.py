"""
scripts/tag_facetas_turso.py
Etiquetador facetado idempotente y reanudable para las tablas livianas de catálogo en Turso:
  - libros (1.514 filas)
  - semillas_tgp (1.216 filas)
NUNCA toca fragmentos / fragmentos_fts (385.213 filas), D1 ni Google Cloud Storage.

Uso:
  python scripts/tag_facetas_turso.py --dry-run   # 0 escrituras en Turso: muestra 20 libros + 10 semillas
  python scripts/tag_facetas_turso.py --apply     # Aplica ALTER TABLE idempotente y actualiza solo filas pendientes
"""

import argparse
import concurrent.futures
import json
import os
import re
import sys
import threading
import time
from pathlib import Path
from typing import Any

import requests

REPO_ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = REPO_ROOT / ".env"
DEV_VARS_FILE = REPO_ROOT / "workers" / "tgp-scriptorium" / ".dev.vars"
LOCAL_BOOKS_DIR = Path(r"C:\Users\ygnat\TGP_Obsidian_Biblioteca\_Biblioteca_TGP")
LOCAL_SEEDS_JSONL = Path(
    r"C:\Users\ygnat\.gemini\antigravity\brain\a6ebb812-8de4-4eee-8552-de3953472c67\scratch\semillas_tgp_pro31_1216.jsonl"
)

RUBROS_CERRADOS = [
    "Historia",
    "Filosofia",
    "Arqueologia",
    "Antropologia",
    "Ciencia_Astronomia_y_Epistemologia",
    "Geografia_Geologia_y_Paleociencias",
    "Mitologia_y_Religiones",
    "Esoterismo_y_Hermetismo",
    "Tradicion_Alternativa",
    "Literatura_y_Arte",
]
RUBROS_SET = set(RUBROS_CERRADOS)

ESTATUTOS_LIBROS = {"clasico_antiguo", "academico_critico", "tradicion_alternativa"}
ESTATUTOS_SEMILLAS = {"pensamiento_propio", "nota_propia"}

MODELS_TO_TRY = ["gemini-3.8-flash", "gemini-2.5-flash", "gemini-2.0-flash"]


def load_kv_file(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.exists():
        return out
    for raw in path.read_text(encoding="utf-8-sig", errors="replace").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def load_config(require_turso: bool = True) -> tuple[str, str, str]:
    env_map = {}
    env_map.update(load_kv_file(ENV_FILE))
    env_map.update(load_kv_file(DEV_VARS_FILE))
    turso_url = os.environ.get("TURSO_DATABASE_URL") or env_map.get("TURSO_DATABASE_URL", "")
    turso_token = os.environ.get("TURSO_AUTH_TOKEN") or env_map.get("TURSO_AUTH_TOKEN", "")
    gemini_key = os.environ.get("GEMINI_API_KEY") or env_map.get("GEMINI_API_KEY", "")
    if require_turso and (not turso_url or not turso_token):
        raise RuntimeError(
            "Faltan TURSO_DATABASE_URL / TURSO_AUTH_TOKEN en workers/tgp-scriptorium/.dev.vars"
        )
    if not gemini_key:
        raise RuntimeError("Falta GEMINI_API_KEY en .env")
    return turso_url.strip(), turso_token.strip(), gemini_key.strip()


def parse_local_book_md(path: Path) -> dict[str, Any]:
    txt = path.read_text(encoding="utf-8", errors="replace")
    def _fm(key: str) -> str:
        m = re.search(rf'^{key}:\s*"?(.*?)"?\s*$', txt, flags=re.M)
        return m.group(1).strip() if m else ""
    disc_m = re.search(r"\*\*Disciplina / Escuela:\*\*\s*(.+)", txt)
    temas_m = re.search(r"\*\*Temas:\*\*\s*(.+)", txt)
    clean_links = lambda s: re.sub(r"\[\[|\]\]", "", s).strip()
    return {
        "book_hash": _fm("book_hash") or path.stem,
        "titulo_canonico": _fm("titulo") or path.stem,
        "autor": _fm("autor"),
        "editorial": _fm("editorial"),
        "disciplina_escuela": clean_links(disc_m.group(1)) if disc_m else "",
        "temas_clave": clean_links(temas_m.group(1)) if temas_m else "",
    }


def fetch_dry_run_sample_local() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    all_books = [parse_local_book_md(p) for p in sorted(LOCAL_BOOKS_DIR.glob("*.md"))]
    alt_kw = ("velikovsky", "berlitz", "hancock", "guirao", "cremo", "blavatsky", "donnelly", "däniken", "daniken")
    clas_kw = ("platón", "platon", "heródoto", "herodoto", "aristóteles", "aristoteles", "gredos", "corpus hermeticum")

    chosen: dict[str, dict[str, Any]] = {}
    for b in all_books:
        hay = f"{b['autor']} {b['titulo_canonico']} {b['editorial']}".lower()
        if any(k in hay for k in alt_kw) and len(chosen) < 7:
            chosen[b["book_hash"]] = b
    for b in all_books:
        hay = f"{b['autor']} {b['titulo_canonico']} {b['editorial']}".lower()
        if any(k in hay for k in clas_kw) and len(chosen) < 13:
            chosen[b["book_hash"]] = b
    for b in all_books:
        if len(chosen) >= 20:
            break
        chosen[b["book_hash"]] = b

    gem_seeds, cgp_seeds = [], []
    with LOCAL_SEEDS_JSONL.open("r", encoding="utf-8", errors="replace") as fh:
        for ln in fh:
            if not ln.strip():
                continue
            s = json.loads(ln)
            if s.get("source") == "gemini" and len(gem_seeds) < 5:
                gem_seeds.append(s)
            elif s.get("source") == "chatgpt" and len(cgp_seeds) < 5:
                cgp_seeds.append(s)
            if len(gem_seeds) >= 5 and len(cgp_seeds) >= 5:
                break
    return list(chosen.values())[:20], (gem_seeds + cgp_seeds)[:10]


def turso_pipeline(url: str, token: str, statements: list[dict[str, Any]]) -> list[dict[str, Any]]:
    endpoint = url.replace("libsql://", "https://").rstrip("/") + "/v2/pipeline"
    reqs = [{"type": "execute", "stmt": s} for s in statements] + [{"type": "close"}]
    r = requests.post(
        endpoint,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        json={"requests": reqs},
        timeout=60,
    )
    r.raise_for_status()
    data = r.json()
    for res in data.get("results", []):
        if res.get("type") == "error":
            raise RuntimeError(f"Turso SQL error: {res.get('error')}")
    return data["results"]


def rows_to_dicts(result_item: dict[str, Any]) -> list[dict[str, Any]]:
    res = result_item.get("response", {}).get("result", {})
    cols = [c["name"] for c in res.get("cols", [])]
    out = []
    for row in res.get("rows", []):
        rec = {}
        for i, c in enumerate(cols):
            cell = row[i]
            rec[c] = cell.get("value") if isinstance(cell, dict) and cell.get("type") != "null" else None
        out.append(rec)
    return out


def ensure_columns(url: str, token: str, table: str) -> None:
    info = rows_to_dicts(turso_pipeline(url, token, [{"sql": f"PRAGMA table_info({table})"}])[0])
    existing = {r["name"] for r in info}
    alters = []
    for col, col_type in [
        ("rubros_json", "TEXT"),
        ("corpus_estatuto", "TEXT"),
        ("ejes_tgp_json", "TEXT"),
    ]:
        if col not in existing:
            alters.append({"sql": f"ALTER TABLE {table} ADD COLUMN {col} {col_type}"})
    if alters:
        turso_pipeline(url, token, alters)
        print(f"[SCHEMA] {table}: agregadas {len(alters)} columnas nuevas.")
    else:
        print(f"[SCHEMA] {table}: columnas facetadas ya existen (idempotente).")


def call_gemini_json(gemini_key: str, prompt: str) -> tuple[dict[str, Any], str]:
    last_err = ""
    for attempt in range(4):
        for model in MODELS_TO_TRY:
            try:
                r = requests.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={gemini_key}",
                    headers={"Content-Type": "application/json"},
                    json={
                        "contents": [{"parts": [{"text": prompt}]}],
                        "generationConfig": {
                            "responseMimeType": "application/json",
                            "temperature": 0.1,
                            "maxOutputTokens": 8192,
                        },
                    },
                    timeout=90,
                )
                if r.status_code in (429, 503):
                    last_err = f"{model} HTTP {r.status_code}: {r.text[:180]}"
                    continue
                if not r.ok:
                    last_err = f"{model} HTTP {r.status_code}: {r.text[:180]}"
                    continue
                data = r.json()
                txt = data["candidates"][0]["content"]["parts"][0]["text"]
                return json.loads(txt), model
            except Exception as e:
                last_err = f"{model}: {e}"
        wait_s = 15 * (attempt + 1)
        print(f"  [backoff 429/503] esperando {wait_s}s antes de reintentar...", flush=True)
        time.sleep(wait_s)
    raise RuntimeError(f"Gemini falló tras reintentos: {last_err}")


def classify_books_batch(gemini_key: str, batch: list[dict[str, Any]]) -> tuple[dict[str, dict[str, Any]], str]:
    items = [
        {
            "id": b["book_hash"],
            "titulo": b.get("titulo_canonico") or "",
            "autor": b.get("autor") or "",
            "editorial": b.get("editorial") or "",
            "disciplina_previa": b.get("disciplina_escuela") or "",
            "temas": b.get("temas_clave") or "",
        }
        for b in batch
    ]
    prompt = f"""Sos el bibliotecólogo epistémico de The Great Puzzle Project (TGP).
Clasificá cada libro de la lista JSON en 3 coordenadas funcionales (NUNCA peyorativas ni rankings de prestigio):

1. "rubros": array de 1 a 2 strings elegidos ESTRICTAMENTE de este catálogo cerrado de 10 rubros:
{json.dumps(RUBROS_CERRADOS, ensure_ascii=False)}

2. "corpus_estatuto": uno solo de estos 3 valores exactos según función documental en la historia de las ideas:
   - "clasico_antiguo": fuentes primarias antiguas, clásicas, medievales o textos sagrados/canónicos/crónicas fundacionales (ej. Platón, Heródoto, Aristóteles, Nag Hammadi, Corpus Hermeticum, Biblia, Popol Vuh, crónicas coloniales, ediciones críticas de textos antiguos como Gredos/Loeb).
   - "academico_critico": historiografía, arqueología, filología, antropología, filosofía académica y estudios científicos o universitarios modernos.
   - "tradicion_alternativa": autores fundacionales o divulgación de historia de las ideas alternativas, catastrofismo, paleocontacto, difusión transoceánica, ocultismo moderno o esoterismo (ej. Immanuel Velikovsky, Charles Berlitz, Graham Hancock, Pedro Guirao, Erich von Däniken, Michael Cremo, H.P. Blavatsky, Ignatius Donnelly, Zecharia Sitchin, Robert Bauval).

3. "ejes_tgp": array de 0 a 2 códigos cortos de Campos Semánticos si aplican ("CS01".."CS10") o ejes transversales breves (ej. "Memoria_y_Archivo", "Cosmologia_Antigua", "Megalitismo", "Tradicion_Hermetica").

LIBROS A CLASIFICAR:
{json.dumps(items, ensure_ascii=False)}

Devolvé ÚNICAMENTE JSON válido con formato:
{{"items": [{{"id": "book_hash", "rubros": ["Historia"], "corpus_estatuto": "academico_critico", "ejes_tgp": []}}]}}"""

    parsed, model_used = call_gemini_json(gemini_key, prompt)
    out: dict[str, dict[str, Any]] = {}
    rows_list = parsed if isinstance(parsed, list) else parsed.get("items", [])
    for row in rows_list:
        bid = str(row.get("id") or "")
        rubros = [r for r in (row.get("rubros") or []) if r in RUBROS_SET][:2]
        if not rubros:
            rubros = ["Historia"]
        est = str(row.get("corpus_estatuto") or "").strip()
        if est not in ESTATUTOS_LIBROS:
            est = "academico_critico"
        ejes = [str(e).strip() for e in (row.get("ejes_tgp") or []) if str(e).strip()][:3]
        out[bid] = {"rubros": rubros, "corpus_estatuto": est, "ejes_tgp": ejes}
    return out, model_used


def classify_seeds_batch(gemini_key: str, batch: list[dict[str, Any]]) -> tuple[dict[str, dict[str, Any]], str]:
    items = [
        {
            "id": s["folio"],
            "source": s.get("source") or "",
            "anio": s.get("anio"),
            "titulo": s.get("titulo") or "",
            "ejes_previos": s.get("ejes_tgp") or "",
            "categoria_previa": s.get("categoria_previa") or "",
        }
        for s in batch
    ]
    prompt = f"""Sos el bibliotecólogo epistémico de The Great Puzzle Project (TGP).
Clasificá cada semilla de pensamiento propio (archivo 2023-2026) en:
1. "rubros": array de 1 a 2 strings elegidos ESTRICTAMENTE de:
{json.dumps(RUBROS_CERRADOS, ensure_ascii=False)}
2. "corpus_estatuto": siempre "pensamiento_propio" (salvo que explícitamente diga nota destilada nueva -> "nota_propia").
3. "ejes_tgp": array de 1 a 3 ejes transversales o códigos CS01..CS10 derivados de "ejes_previos" y "titulo".

SEMILLAS A CLASIFICAR:
{json.dumps(items, ensure_ascii=False)}

Devolvé ÚNICAMENTE JSON válido con formato:
{{"items": [{{"id": "folio", "rubros": ["Filosofia"], "corpus_estatuto": "pensamiento_propio", "ejes_tgp": ["CS01"]}}]}}"""

    parsed, model_used = call_gemini_json(gemini_key, prompt)
    out: dict[str, dict[str, Any]] = {}
    rows_list = parsed if isinstance(parsed, list) else parsed.get("items", [])
    for row in rows_list:
        fid = str(row.get("id") or "")
        rubros = [r for r in (row.get("rubros") or []) if r in RUBROS_SET][:2]
        if not rubros:
            rubros = ["Filosofia"]
        est = str(row.get("corpus_estatuto") or "pensamiento_propio").strip()
        if est not in ESTATUTOS_SEMILLAS:
            est = "pensamiento_propio"
        ejes = [str(e).strip() for e in (row.get("ejes_tgp") or []) if str(e).strip()][:3]
        out[fid] = {"rubros": rubros, "corpus_estatuto": est, "ejes_tgp": ejes}
    return out, model_used


def fetch_dry_run_sample(url: str, token: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    q_alt = """
        SELECT book_hash, titulo_canonico, autor, editorial, disciplina_escuela, temas_clave
        FROM libros
        WHERE LOWER(COALESCE(autor,'') || ' ' || COALESCE(titulo_canonico,'')) LIKE '%velikovsky%'
           OR LOWER(COALESCE(autor,'') || ' ' || COALESCE(titulo_canonico,'')) LIKE '%berlitz%'
           OR LOWER(COALESCE(autor,'') || ' ' || COALESCE(titulo_canonico,'')) LIKE '%hancock%'
           OR LOWER(COALESCE(autor,'') || ' ' || COALESCE(titulo_canonico,'')) LIKE '%guirao%'
           OR LOWER(COALESCE(autor,'') || ' ' || COALESCE(titulo_canonico,'')) LIKE '%cremo%'
           OR LOWER(COALESCE(autor,'') || ' ' || COALESCE(titulo_canonico,'')) LIKE '%blavatsky%'
           OR LOWER(COALESCE(autor,'') || ' ' || COALESCE(titulo_canonico,'')) LIKE '%donnelly%'
        LIMIT 7
    """
    q_clas = """
        SELECT book_hash, titulo_canonico, autor, editorial, disciplina_escuela, temas_clave
        FROM libros
        WHERE LOWER(COALESCE(autor,'') || ' ' || COALESCE(titulo_canonico,'')) LIKE '%platón%'
           OR LOWER(COALESCE(autor,'') || ' ' || COALESCE(titulo_canonico,'')) LIKE '%platon%'
           OR LOWER(COALESCE(autor,'') || ' ' || COALESCE(titulo_canonico,'')) LIKE '%heródoto%'
           OR LOWER(COALESCE(autor,'') || ' ' || COALESCE(titulo_canonico,'')) LIKE '%herodoto%'
           OR LOWER(COALESCE(autor,'') || ' ' || COALESCE(titulo_canonico,'')) LIKE '%aristóteles%'
           OR LOWER(COALESCE(editorial,'')) LIKE '%gredos%'
        LIMIT 6
    """
    q_acad = """
        SELECT book_hash, titulo_canonico, autor, editorial, disciplina_escuela, temas_clave
        FROM libros
        ORDER BY book_hash
        LIMIT 25
    """
    q_seeds = """
        SELECT folio, source, anio, titulo, ejes_tgp, categoria_previa
        FROM semillas_tgp
        WHERE source = 'gemini'
        ORDER BY folio
        LIMIT 5
    """
    q_seeds_cgp = """
        SELECT folio, source, anio, titulo, ejes_tgp, categoria_previa
        FROM semillas_tgp
        WHERE source = 'chatgpt'
        ORDER BY folio
        LIMIT 5
    """
    res = turso_pipeline(
        url,
        token,
        [{"sql": q_alt}, {"sql": q_clas}, {"sql": q_acad}, {"sql": q_seeds}, {"sql": q_seeds_cgp}],
    )
    books_by_hash: dict[str, dict[str, Any]] = {}
    for idx in (0, 1, 2):
        for r in rows_to_dicts(res[idx]):
            if len(books_by_hash) >= 20:
                break
            books_by_hash[r["book_hash"]] = r
    seeds = rows_to_dicts(res[3]) + rows_to_dicts(res[4])
    return list(books_by_hash.values())[:20], seeds[:10]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="Muestra 20 libros + 10 semillas sin escribir en Turso")
    ap.add_argument("--apply", action="store_true", help="Aplica ALTER TABLE y etiqueta todas las filas pendientes")
    ap.add_argument("--batch-size", type=int, default=65)
    args = ap.parse_args()

    if not args.dry_run and not args.apply:
        args.dry_run = True

    url, token, gemini_key = load_config(require_turso=bool(args.apply))

    if args.dry_run:
        if url and token:
            books, seeds = fetch_dry_run_sample(url, token)
            origin_mode = "Turso directo"
        else:
            books, seeds = fetch_dry_run_sample_local()
            origin_mode = "Espejos locales (1.514 libros Obsidian + 1.216 semillas JSONL)"
        print(f"=== DRY-RUN FACETAS (0 ESCRITURAS EN TURSO) | fuente={origin_mode} | libros={len(books)} semillas={len(seeds)} ===")
        b_tags, model_b = classify_books_batch(gemini_key, books)
        s_tags, model_s = classify_seeds_batch(gemini_key, seeds)
        print(f"Modelo utilizado: libros={model_b} | semillas={model_s}\n")
        print("--- 20 LIBROS DE MUESTRA ---")
        for i, b in enumerate(books, 1):
            t = b_tags.get(b["book_hash"], {})
            print(
                f"{i:02d} | {t.get('corpus_estatuto','?'):21s} | {', '.join(t.get('rubros',[])):44s} | "
                f"{(b.get('autor') or '-')[:26]:26s} | {(b.get('titulo_canonico') or '-')[:48]}"
            )
        print("\n--- 10 SEMILLAS DE MUESTRA ---")
        for i, s in enumerate(seeds, 1):
            t = s_tags.get(s["folio"], {})
            print(
                f"{i:02d} | {s.get('source','?'):7s} {s.get('anio')} | {t.get('corpus_estatuto','?'):18s} | "
                f"{', '.join(t.get('rubros',[])):42s} | {s['folio']} | {(s.get('titulo') or '-')[:44]}"
            )
        return

    # --apply: idempotente y reanudable
    ensure_columns(url, token, "libros")
    ensure_columns(url, token, "semillas_tgp")

    pending_books = rows_to_dicts(
        turso_pipeline(
            url,
            token,
            [
                {
                    "sql": """
                        SELECT book_hash, titulo_canonico, autor, editorial, disciplina_escuela, temas_clave
                        FROM libros
                        WHERE rubros_json IS NULL OR TRIM(rubros_json) = ''
                        ORDER BY book_hash
                    """
                }
            ],
        )[0]
    )
    print(f"[APPLY] Libros pendientes de etiquetar: {len(pending_books)}")
    lock = threading.Lock()
    done_books = [0]

    def process_books_chunk(chunk: list[dict[str, Any]]) -> None:
        tags, model_used = classify_books_batch(gemini_key, chunk)
        stmts = []
        for b in chunk:
            t = tags.get(b["book_hash"])
            if not t:
                continue
            stmts.append(
                {
                    "sql": "UPDATE libros SET rubros_json = ?, corpus_estatuto = ?, ejes_tgp_json = ? WHERE book_hash = ?",
                    "args": [
                        {"type": "text", "value": json.dumps(t["rubros"], ensure_ascii=False)},
                        {"type": "text", "value": t["corpus_estatuto"]},
                        {"type": "text", "value": json.dumps(t["ejes_tgp"], ensure_ascii=False)},
                        {"type": "text", "value": b["book_hash"]},
                    ],
                }
            )
        if stmts:
            turso_pipeline(url, token, stmts)
        with lock:
            done_books[0] += len(chunk)
            print(f"  [libros] {done_books[0]}/{len(pending_books)} OK ({model_used})", flush=True)

    book_chunks = [pending_books[s : s + args.batch_size] for s in range(0, len(pending_books), args.batch_size)]
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
        list(ex.map(process_books_chunk, book_chunks))

    pending_seeds = rows_to_dicts(
        turso_pipeline(
            url,
            token,
            [
                {
                    "sql": """
                        SELECT folio, source, anio, titulo, ejes_tgp, categoria_previa
                        FROM semillas_tgp
                        WHERE rubros_json IS NULL OR TRIM(rubros_json) = ''
                        ORDER BY folio
                    """
                }
            ],
        )[0]
    )
    print(f"[APPLY] Semillas pendientes de etiquetar: {len(pending_seeds)}")
    done_seeds = [0]

    def process_seeds_chunk(chunk: list[dict[str, Any]]) -> None:
        tags, model_used = classify_seeds_batch(gemini_key, chunk)
        stmts = []
        for s in chunk:
            t = tags.get(s["folio"])
            if not t:
                continue
            stmts.append(
                {
                    "sql": "UPDATE semillas_tgp SET rubros_json = ?, corpus_estatuto = ?, ejes_tgp_json = ? WHERE folio = ?",
                    "args": [
                        {"type": "text", "value": json.dumps(t["rubros"], ensure_ascii=False)},
                        {"type": "text", "value": t["corpus_estatuto"]},
                        {"type": "text", "value": json.dumps(t["ejes_tgp"], ensure_ascii=False)},
                        {"type": "text", "value": s["folio"]},
                    ],
                }
            )
        if stmts:
            turso_pipeline(url, token, stmts)
        with lock:
            done_seeds[0] += len(chunk)
            print(f"  [semillas_tgp] {done_seeds[0]}/{len(pending_seeds)} OK ({model_used})", flush=True)

    seed_chunks = [pending_seeds[s : s + args.batch_size] for s in range(0, len(pending_seeds), args.batch_size)]
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
        list(ex.map(process_seeds_chunk, seed_chunks))

    print("[APPLY] Facetas completadas al 100 %.")


if __name__ == "__main__":
    main()
