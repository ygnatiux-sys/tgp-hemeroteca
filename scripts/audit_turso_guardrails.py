"""
scripts/audit_turso_guardrails.py
Verificador estático y monitor opcional de solo lectura para Turso (tgp-rag-corpus / org: ygnatiux).
NUNCA modifica datos, NUNCA crea índices y NUNCA guarda ni imprime tokens.

Uso:
  python scripts/audit_turso_guardrails.py --dry-run   # Auditoría local de código (0 llamadas remotas)
  python scripts/audit_turso_guardrails.py --usage     # Consulta /usage y /stats si existe TURSO_PLATFORM_TOKEN en el entorno
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
ORG_SLUG = "ygnatiux"
DB_NAME = "tgp-rag-corpus"

# Umbrales del plan gratuito de Turso (500M lecturas/mes y 5 GB compartidos)
ROWS_READ_LIMIT = 500_000_000
STORAGE_BYTES_LIMIT = 5 * 1024 * 1024 * 1024

TARGETS = [
    REPO_ROOT / "workers" / "tgp-rag-search" / "src" / "index.ts",
    REPO_ROOT / "workers" / "tgp-scriptorium" / "src" / "index.ts",
    REPO_ROOT / "src" / "pages" / "api" / "estudio" / "archivo.ts",
    REPO_ROOT / "tgp-mind" / "src" / "services" / "archive-rag.service.ts",
]

RULES = [
    (
        "COUNT_FRAGMENTOS",
        "ALTO",
        re.compile(r"COUNT\s*\(\s*\*\s*\)\s*(?:AS\s+\w+\s*)?FROM\s+fragmentos\b(?!\s+WHERE)", re.I),
        "COUNT(*) sin WHERE sobre fragmentos escanea ~385.213 filas; usar sqlite_sequence.",
    ),
    (
        "VECTOR_SCAN",
        "MEDIO",
        re.compile(r"ORDER\s+BY\s+vector_distance_cos\s*\(", re.I),
        "Ordenar por vector_distance_cos escanea toda la tabla; preferir vector_top_k cuando exista índice ANN.",
    ),
    (
        "HARDCODED_TOKEN",
        "CRITICO",
        re.compile(r"TURSO_AUTH_TOKEN\s*[:=]\s*['\"]eyJ[A-Za-z0-9._-]{20,}['\"]"),
        "Posible token Turso escrito en texto plano dentro del código.",
    ),
]


def scan_code() -> int:
    findings = 0
    print(f"=== AUDITORÍA ESTÁTICA TURSO ({ORG_SLUG}/{DB_NAME}) ===")
    for path in TARGETS:
        if not path.exists():
            continue
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        rel = path.relative_to(REPO_ROOT)
        for idx, line in enumerate(lines, start=1):
            stripped = line.strip()
            if stripped.startswith("//") or stripped.startswith("*"):
                continue
            for code, level, pattern, msg in RULES:
                if pattern.search(line):
                    findings += 1
                    print(f"[{level}] {code} · {rel}:{idx} — {msg}")
    if findings == 0:
        print("OK: cero hallazgos críticos o altos en los archivos revisados.")
    else:
        print(f"Total hallazgos: {findings}")
    return findings


def check_platform_usage() -> None:
    import requests

    token = os.environ.get("TURSO_PLATFORM_TOKEN", "").strip()
    if not token:
        print(
            "\n[OMITIDO --usage] Definí la variable temporal TURSO_PLATFORM_TOKEN "
            "(creada con `turso auth api-tokens mint`) para consultar /usage y /stats."
        )
        return

    headers = {"Authorization": f"Bearer {token}"}
    usage_url = f"https://api.turso.tech/v1/organizations/{ORG_SLUG}/usage"
    stats_url = f"https://api.turso.tech/v1/organizations/{ORG_SLUG}/databases/{DB_NAME}/stats"

    r_usage = requests.get(usage_url, headers=headers, timeout=20)
    r_usage.raise_for_status()
    org = r_usage.json().get("organization", {})
    total = org.get("usage", {})
    rows_read = int(total.get("rows_read", 0))
    rows_written = int(total.get("rows_written", 0))
    storage_bytes = int(total.get("storage_bytes", 0))

    pct_read = (rows_read / ROWS_READ_LIMIT) * 100
    pct_storage = (storage_bytes / STORAGE_BYTES_LIMIT) * 100
    worst = max(pct_read, pct_storage)
    level = "VERDE" if worst < 70 else "AMARILLO" if worst < 85 else "ROJO"

    print(f"\n=== ESTADO OFICIAL TURSO ({ORG_SLUG}) · SEMÁFORO: {level} ===")
    print(f"  rows_read:    {rows_read:,} / {ROWS_READ_LIMIT:,} ({pct_read:.1f}%)")
    print(f"  rows_written: {rows_written:,}")
    print(f"  storage:      {storage_bytes / (1024**3):.2f} GB / 5.00 GB ({pct_storage:.1f}%)")

    if level in ("AMARILLO", "ROJO"):
        r_stats = requests.get(stats_url, headers=headers, timeout=20)
        if r_stats.ok:
            top = r_stats.json().get("top_queries", [])[:5]
            print("\n  Top queries más costosas:")
            for q in top:
                print(f"   - rows_read={q.get('rows_read')} | {str(q.get('query', ''))[:110]}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="Solo auditoría estática local (defecto)")
    ap.add_argument("--usage", action="store_true", help="Consulta oficial /usage y /stats (solo lectura)")
    args = ap.parse_args()

    scan_code()
    if args.usage:
        check_platform_usage()

    print(
        "\nNota respaldo manual: no usar .dump diario automático (escanea toda la base). "
        f"Solo bajo demanda: turso db shell {DB_NAME} .dump > backup.sql"
    )


if __name__ == "__main__":
    sys.exit(main() or 0)
