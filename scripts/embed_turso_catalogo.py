"""
scripts/embed_turso_catalogo.py
Generador de embeddings compactos `F32_BLOB(768)` con `gemini-embedding-001` (outputDimensionality=768)
exclusivamente para las 2 tablas livianas de catálogo en Turso:
  - libros (1.514 filas)
  - semillas_tgp (1.216 filas)
NUNCA toca fragmentos / fragmentos_fts (385.213 filas), D1 ni Google Cloud Storage.

Uso:
  python scripts/embed_turso_catalogo.py --dry-run   # 0 escrituras: prueba 1 vector 768d y reporta peso estimado
  python scripts/embed_turso_catalogo.py --apply     # Crea columna emb F32_BLOB(768), vectoriza pendientes e indexa
"""

import argparse
import json
import os
import time
from pathlib import Path
from typing import Any

import requests

REPO_ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = REPO_ROOT / ".env"
DEV_VARS_FILE = REPO_ROOT / "workers" / "tgp-scriptorium" / ".dev.vars"

EMBED_MODEL = "gemini-embedding-001"
EMBED_DIMS = 768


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


def turso_pipeline(url: str, token: str, statements: list[dict[str, Any]], timeout_s: int = 90) -> list[dict[str, Any]]:
    endpoint = url.replace("libsql://", "https://").rstrip("/") + "/v2/pipeline"
    reqs = [{"type": "execute", "stmt": s} for s in statements] + [{"type": "close"}]
    r = requests.post(
        endpoint,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        json={"requests": reqs},
        timeout=timeout_s,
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


def batch_embed(gemini_key: str, texts: list[str]) -> list[list[float]]:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{EMBED_MODEL}:batchEmbedContents?key={gemini_key}"
    payload = {
        "requests": [
            {
                "model": f"models/{EMBED_MODEL}",
                "content": {"parts": [{"text": t[:2200]}]},
                "taskType": "RETRIEVAL_DOCUMENT",
                "outputDimensionality": EMBED_DIMS,
            }
            for t in texts
        ]
    }
    for attempt in range(4):
        r = requests.post(url, headers={"Content-Type": "application/json"}, json=payload, timeout=90)
        if r.status_code in (429, 503):
            wait_s = 15 * (attempt + 1)
            print(f"  [embed backoff {r.status_code}] esperando {wait_s}s...", flush=True)
            time.sleep(wait_s)
            continue
        r.raise_for_status()
        data = r.json()
        return [e["values"] for e in data["embeddings"]]
    r.raise_for_status()
    return []


def ensure_vector_column(url: str, token: str, table: str) -> None:
    info = rows_to_dicts(turso_pipeline(url, token, [{"sql": f"PRAGMA table_info({table})"}])[0])
    existing = {r["name"] for r in info}
    if "emb" not in existing:
        turso_pipeline(url, token, [{"sql": f"ALTER TABLE {table} ADD COLUMN emb F32_BLOB({EMBED_DIMS})"}])
        print(f"[SCHEMA] {table}: columna emb F32_BLOB({EMBED_DIMS}) agregada.")
    else:
        print(f"[SCHEMA] {table}: columna emb ya existe (idempotente).")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="Prueba 1 vector 768d sin escribir en Turso")
    ap.add_argument("--apply", action="store_true", help="Vectoriza pendientes en libros y semillas_tgp")
    ap.add_argument("--verify", action="store_true", help="Verifica conteos reales y prueba búsqueda coseno 768d")
    ap.add_argument("--batch-size", type=int, default=100)
    args = ap.parse_args()

    if not args.dry_run and not args.apply and not args.verify:
        args.dry_run = True

    url, token, gemini_key = load_config(require_turso=bool(args.apply or args.verify))

    if args.verify:
        res = turso_pipeline(
            url,
            token,
            [
                {"sql": "SELECT COUNT(*) AS cnt FROM libros"},
                {"sql": "SELECT COUNT(*) AS cnt FROM libros WHERE emb IS NOT NULL"},
                {"sql": "SELECT COUNT(*) AS cnt FROM libros WHERE rubros_json IS NOT NULL AND TRIM(rubros_json) != ''"},
                {"sql": "SELECT COUNT(*) AS cnt FROM semillas_tgp"},
                {"sql": "SELECT COUNT(*) AS cnt FROM semillas_tgp WHERE emb IS NOT NULL"},
                {"sql": "SELECT COUNT(*) AS cnt FROM semillas_tgp WHERE rubros_json IS NOT NULL AND TRIM(rubros_json) != ''"},
                {"sql": "SELECT COUNT(*) AS cnt FROM fragmentos"},
            ],
        )
        counts = [int(rows_to_dicts(r)[0]["cnt"]) for r in res[:7]]
        print(
            f"=== VERIFICACIÓN TURSO ===\n"
            f"libros:       total={counts[0]} | emb_768d={counts[1]} | facetas={counts[2]}\n"
            f"semillas_tgp: total={counts[3]} | emb_768d={counts[4]} | facetas={counts[5]}\n"
            f"fragmentos:   total={counts[6]} (INTACTO)"
        )
        q_text = "eterno retorno tiempo ciclico cosmologia"
        vec = batch_embed(gemini_key, [q_text])[0]
        t0 = time.time()
        r_vec = turso_pipeline(
            url,
            token,
            [
                {
                    "sql": "SELECT folio, titulo, ROUND(vector_distance_cos(emb, vector32(?)), 4) AS dist FROM semillas_tgp WHERE emb IS NOT NULL ORDER BY dist ASC LIMIT 4",
                    "args": [{"type": "text", "value": json.dumps(vec)}],
                },
                {
                    "sql": "SELECT book_hash, titulo_canonico, autor, ROUND(vector_distance_cos(emb, vector32(?)), 4) AS dist FROM libros WHERE emb IS NOT NULL ORDER BY dist ASC LIMIT 4",
                    "args": [{"type": "text", "value": json.dumps(vec)}],
                },
            ],
        )
        ms = int((time.time() - t0) * 1000)
        print(f"\n=== PRUEBA VECTOR COSENO EXACTO ({ms} ms) para '{q_text}' ===")
        print("--- Top 4 Semillas ---")
        for row in rows_to_dicts(r_vec[0]):
            print(f"  dist={row['dist']} | {row['folio']} | {row['titulo'][:65]}")
        print("--- Top 4 Libros ---")
        for row in rows_to_dicts(r_vec[1]):
            print(f"  dist={row['dist']} | {row['autor']} — {row['titulo_canonico'][:55]}")
        return

    if args.dry_run:
        if url and token:
            res = turso_pipeline(
                url,
                token,
                [
                    {"sql": "SELECT COUNT(*) AS cnt FROM libros"},
                    {"sql": "SELECT COUNT(*) AS cnt FROM semillas_tgp"},
                    {"sql": "SELECT titulo_canonico, autor, temas_clave FROM libros LIMIT 1"},
                ],
            )
            n_libros = int(rows_to_dicts(res[0])[0]["cnt"])
            n_seeds = int(rows_to_dicts(res[1])[0]["cnt"])
            sample = rows_to_dicts(res[2])[0]
            sample_text = f"{sample.get('titulo_canonico','')} | {sample.get('autor','')} | {sample.get('temas_clave','')}"
        else:
            n_libros, n_seeds = 1514, 1216
            sample_text = "Las Orientaciones de las Iglesias de Ibiza y Formentera | A. César González-García | Arqueoastronomía, Orientación canónica"
        vec = batch_embed(gemini_key, [sample_text])[0]
        bytes_per_vec = len(vec) * 4
        total_mb = ((n_libros + n_seeds) * bytes_per_vec) / (1024 * 1024)
        print("=== DRY-RUN VECTOR 768D (0 ESCRITURAS EN TURSO) ===")
        print(f"Modelo:             {EMBED_MODEL}")
        print(f"Dimensiones reales: {len(vec)} (F32_BLOB = {bytes_per_vec} bytes/fila)")
        print(f"Muestra probada:    {sample_text[:95]}")
        print(f"Primeros 5 valores: {[round(v, 5) for v in vec[:5]]}")
        print(f"Universo catálogo:  {n_libros} libros + {n_seeds} semillas = {n_libros + n_seeds} filas")
        print(f"Peso total est.:    ~{total_mb:.2f} MB (fragmentos 385.213 INTACTOS)")
        return

    ensure_vector_column(url, token, "libros")
    ensure_vector_column(url, token, "semillas_tgp")

    books = rows_to_dicts(
        turso_pipeline(
            url,
            token,
            [
                {
                    "sql": """
                        SELECT book_hash, titulo_canonico, autor, disciplina_escuela, temas_clave, resumen_2_lineas
                        FROM libros
                        WHERE emb IS NULL
                        ORDER BY book_hash
                    """
                }
            ],
        )[0]
    )
    print(f"[APPLY] Libros pendientes de vectorizar: {len(books)}")
    for start in range(0, len(books), args.batch_size):
        chunk = books[start : start + args.batch_size]
        texts = [
            f"{b.get('titulo_canonico','')} | Autor: {b.get('autor','')} | "
            f"Disciplina: {b.get('disciplina_escuela','')} | Temas: {b.get('temas_clave','')} | "
            f"{b.get('resumen_2_lineas','')}"
            for b in chunk
        ]
        vecs = batch_embed(gemini_key, texts)
        stmts = [
            {
                "sql": "UPDATE libros SET emb = vector32(?) WHERE book_hash = ?",
                "args": [
                    {"type": "text", "value": json.dumps(vec)},
                    {"type": "text", "value": b["book_hash"]},
                ],
            }
            for b, vec in zip(chunk, vecs)
        ]
        turso_pipeline(url, token, stmts)
        print(f"  [libros emb] {min(start + args.batch_size, len(books))}/{len(books)} OK")
        time.sleep(0.25)

    seeds = rows_to_dicts(
        turso_pipeline(
            url,
            token,
            [
                {
                    "sql": """
                        SELECT folio, titulo, ejes_tgp, ficha_md
                        FROM semillas_tgp
                        WHERE emb IS NULL
                        ORDER BY folio
                    """
                }
            ],
        )[0]
    )
    print(f"[APPLY] Semillas pendientes de vectorizar: {len(seeds)}")
    for start in range(0, len(seeds), args.batch_size):
        chunk = seeds[start : start + args.batch_size]
        texts = [
            f"{s.get('titulo','')} | Ejes: {s.get('ejes_tgp','')} | {(s.get('ficha_md') or '')[:900]}"
            for s in chunk
        ]
        vecs = batch_embed(gemini_key, texts)
        stmts = [
            {
                "sql": "UPDATE semillas_tgp SET emb = vector32(?) WHERE folio = ?",
                "args": [
                    {"type": "text", "value": json.dumps(vec)},
                    {"type": "text", "value": s["folio"]},
                ],
            }
            for s, vec in zip(chunk, vecs)
        ]
        turso_pipeline(url, token, stmts)
        print(f"  [semillas emb] {min(start + args.batch_size, len(seeds))}/{len(seeds)} OK")
        time.sleep(0.25)

    print("[APPLY] Creando/verificando índice idx_libros_emb...", flush=True)
    turso_pipeline(
        url,
        token,
        [{"sql": "CREATE INDEX IF NOT EXISTS idx_libros_emb ON libros(libsql_vector_idx(emb))"}],
        timeout_s=300,
    )
    print("[APPLY] idx_libros_emb OK. Creando/verificando idx_semillas_emb...", flush=True)
    turso_pipeline(
        url,
        token,
        [{"sql": "CREATE INDEX IF NOT EXISTS idx_semillas_emb ON semillas_tgp(libsql_vector_idx(emb))"}],
        timeout_s=300,
    )
    print("[APPLY] Índices vectoriales idx_libros_emb e idx_semillas_emb listos.", flush=True)


if __name__ == "__main__":
    main()
