"""
scripts/sync_semillas_r2.py
Sincronizador idempotente (UPSERT por folio) desde Turso `semillas_tgp` hacia Cloudflare R2:
  r2://tgp-storage/semillas-tgp/<origen>/<folio>.md

Reglas estrictas:
- Sin subcarpetas temáticas físicas (solo `<origen>/<folio>.md`: gemini / chatgpt / nota_propia).
- CERO creación de tablas en D1 (sin `semillas_index`).
- CERO toque a `fragmentos` (385.213) ni a Google Cloud Storage (Iowa).
- Incremental por MD5/ETag: re-ejecutarlo tras etiquetar las 241 semillas pendientes sube solo las modificadas.

Uso:
  python scripts/sync_semillas_r2.py --dry-run
  python scripts/sync_semillas_r2.py --apply
"""

import argparse
import concurrent.futures
import hashlib
import json
import os
import threading
from pathlib import Path
from typing import Any

import boto3
import requests

REPO_ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = REPO_ROOT / ".env"
DEV_VARS_FILE = REPO_ROOT / "workers" / "tgp-scriptorium" / ".dev.vars"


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


def load_config() -> dict[str, str]:
    cfg: dict[str, str] = {}
    cfg.update(load_kv_file(ENV_FILE))
    cfg.update(load_kv_file(DEV_VARS_FILE))
    for k in (
        "TURSO_DATABASE_URL",
        "TURSO_AUTH_TOKEN",
        "R2_ACCOUNT_ID",
        "R2_ACCESS_KEY_ID",
        "R2_SECRET_ACCESS_KEY",
        "R2_BUCKET_NAME",
    ):
        if os.environ.get(k):
            cfg[k] = os.environ[k]
    missing = [
        k
        for k in ("TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY")
        if not cfg.get(k)
    ]
    if missing:
        raise RuntimeError(f"Faltan variables requeridas: {', '.join(missing)}")
    cfg["R2_BUCKET_NAME"] = cfg.get("R2_BUCKET_NAME") or "tgp-storage"
    return cfg


def turso_query(url: str, token: str, sql: str) -> list[dict[str, Any]]:
    endpoint = url.replace("libsql://", "https://").rstrip("/") + "/v2/pipeline"
    r = requests.post(
        endpoint,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        json={"requests": [{"type": "execute", "stmt": {"sql": sql}}, {"type": "close"}]},
        timeout=90,
    )
    r.raise_for_status()
    data = r.json()
    res = data["results"][0]
    if res.get("type") == "error":
        raise RuntimeError(f"Turso SQL error: {res.get('error')}")
    inner = res["response"]["result"]
    cols = [c["name"] for c in inner["cols"]]
    out = []
    for row in inner["rows"]:
        rec = {}
        for i, c in enumerate(cols):
            cell = row[i]
            rec[c] = cell.get("value") if isinstance(cell, dict) and cell.get("type") != "null" else None
        out.append(rec)
    return out


def parse_json_list(raw: Any, fallback_csv: str = "") -> list[str]:
    if isinstance(raw, str) and raw.strip():
        try:
            arr = json.loads(raw)
            if isinstance(arr, list):
                return [str(x).strip() for x in arr if str(x).strip()]
        except Exception:
            pass
    if fallback_csv:
        return [x.strip() for x in fallback_csv.replace("|", ",").split(",") if x.strip()][:5]
    return []


def build_seed_markdown(row: dict[str, Any]) -> tuple[str, str]:
    folio = str(row.get("folio") or "").strip()
    source = str(row.get("source") or "gemini").strip().lower()
    estatuto = str(row.get("corpus_estatuto") or "pensamiento_propio").strip()
    origen_folder = "nota_propia" if estatuto == "nota_propia" else ("chatgpt" if source == "chatgpt" else "gemini")
    fecha_orig = str(row.get("fecha_original") or f"{row.get('anio') or 2025}-{int(row.get('mes') or 1):02d}-01")
    origen_tipo = str(row.get("origen_tipo") or "pura").strip()
    modelo = str(row.get("modelo_curacion") or "gemini-3.1-pro-preview").strip()
    titulo = str(row.get("titulo") or folio).strip()
    rubros = parse_json_list(row.get("rubros_json"))
    ejes = parse_json_list(row.get("ejes_tgp_json"), str(row.get("ejes_tgp") or ""))
    body = str(row.get("ficha_md") or "").strip()

    safe_title = titulo.replace('"', '\\"')
    yaml_lines = [
        "---",
        f'folio: "{folio}"',
        f'origen: "{source}"',
        f'fecha_original: "{fecha_orig}"',
        f'origen_tipo: "{origen_tipo}"',
        f'corpus_estatuto: "{estatuto}"',
        f"rubros: {json.dumps(rubros, ensure_ascii=False)}",
        f"ejes_tgp: {json.dumps(ejes, ensure_ascii=False)}",
        f'modelo_curacion: "{modelo}"',
        "---",
        "",
    ]
    if not body.startswith("# "):
        content = "\n".join(yaml_lines) + f"# {titulo}\n\n{body}\n"
    else:
        content = "\n".join(yaml_lines) + f"{body}\n"
    r2_key = f"semillas-tgp/{origen_folder}/{folio}.md"
    return r2_key, content


def list_existing_etags(s3: Any, bucket: str, prefix: str = "semillas-tgp/") -> dict[str, str]:
    etags: dict[str, str] = {}
    paginator = s3.get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
        for obj in page.get("Contents", []):
            etags[obj["Key"]] = str(obj.get("ETag") or "").strip('"')
    return etags


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="Muestra conteo y 2 muestras .md sin subir a R2")
    ap.add_argument("--apply", action="store_true", help="Sube incrementalmente (UPSERT por folio) a R2 semillas-tgp/")
    ap.add_argument("--force", action="store_true", help="Sobrescribe incluso si el MD5 coincide")
    args = ap.parse_args()

    if not args.dry_run and not args.apply:
        args.dry_run = True

    cfg = load_config()
    rows = turso_query(
        cfg["TURSO_DATABASE_URL"],
        cfg["TURSO_AUTH_TOKEN"],
        """
        SELECT folio, source, anio, mes, fecha_original, origen_tipo,
               titulo, ejes_tgp, ficha_md, modelo_curacion,
               rubros_json, corpus_estatuto, ejes_tgp_json
        FROM semillas_tgp
        ORDER BY folio
        """,
    )
    print(f"=== SYNC SEMILLAS -> R2 (semillas-tgp/) | filas leídas desde Turso: {len(rows)} ===")

    prepared = [build_seed_markdown(r) for r in rows if r.get("folio")]
    by_folder: dict[str, int] = {}
    for k, _ in prepared:
        folder = k.split("/")[1]
        by_folder[folder] = by_folder.get(folder, 0) + 1
    print(f"Distribución por carpeta origen: {by_folder}")

    if args.dry_run:
        print("\n--- MUESTRA 1 ---")
        print(f"Key: {prepared[0][0]}\n{prepared[0][1][:480]}\n...")
        print("\n--- MUESTRA 2 ---")
        print(f"Key: {prepared[-1][0]}\n{prepared[-1][1][:480]}\n...")
        print("\n[DRY-RUN] Cero escrituras en R2.")
        return

    s3 = boto3.client(
        "s3",
        endpoint_url=f"https://{cfg['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com",
        aws_access_key_id=cfg["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=cfg["R2_SECRET_ACCESS_KEY"],
        region_name="auto",
    )
    bucket = cfg["R2_BUCKET_NAME"]
    existing = {} if args.force else list_existing_etags(s3, bucket, "semillas-tgp/")

    to_upload: list[tuple[str, bytes]] = []
    skipped = 0
    for key, text in prepared:
        raw_bytes = text.encode("utf-8")
        md5 = hashlib.md5(raw_bytes).hexdigest()
        if not args.force and existing.get(key) == md5:
            skipped += 1
            continue
        to_upload.append((key, raw_bytes))

    print(f"[R2] Bucket: {bucket} | Existentes sin cambios (skip): {skipped} | A subir (UPSERT): {len(to_upload)}")
    lock = threading.Lock()
    uploaded = [0]

    def _put(item: tuple[str, bytes]) -> None:
        key, raw_bytes = item
        s3.put_object(
            Bucket=bucket,
            Key=key,
            Body=raw_bytes,
            ContentType="text/markdown; charset=utf-8",
        )
        with lock:
            uploaded[0] += 1
            if uploaded[0] % 150 == 0 or uploaded[0] == len(to_upload):
                print(f"  [R2 UPSERT] {uploaded[0]}/{len(to_upload)} OK", flush=True)

    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
        list(ex.map(_put, to_upload))

    print(f"[R2] Sincronización completada: {uploaded[0]} subidos, {skipped} sin cambios, total={len(prepared)}.")


if __name__ == "__main__":
    main()
