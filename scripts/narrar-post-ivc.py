"""
scripts/narrar-post-ivc.py
Herramienta reutilizable para narrar cualquier artículo .md de Hemeroteca o Alternative
con la voz custom IVC de Xavier Benítez (gemini-3.8-flash-tts + TGP_VOICE_ID),
subir el audio optimizado a Cloudflare R2 (`tgp-storage/audio/<slug>.mp3` o `.wav`)
y devolver la URL + duración exacta.

Uso:
  python scripts/narrar-post-ivc.py --md src/content/hemeroteca/piloto-cronica-2027.md --slug isis-pompeya [--dry-run]
"""

from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tgp-editorial-core"))

from tts_tgp import estimar_costo_tts, generar_audio_tgp  # noqa: E402

R2_BUCKET = "tgp-storage"
R2_PUBLIC_BASE = "https://storage.thegreatpuzzleproject.com"
LOCAL_VOICE_FALLBACK = Path(r"C:\Users\ygnat\Desktop\AUDIOS PERFECTOS\clonacion-vertex\voz_id.txt")


def limpiar_markdown_para_voz(md_text: str) -> str:
    # Separar frontmatter
    parts = md_text.split("---", 2)
    fm = parts[1] if len(parts) >= 3 else ""
    body = parts[2] if len(parts) >= 3 else md_text

    titulo_m = re.search(r'^titulo:\s*"?([^"\n]+)"?', fm, re.MULTILINE)
    sub_m = re.search(r'^subtitulo:\s*"?([^"\n]+)"?', fm, re.MULTILINE)
    titulo = titulo_m.group(1).strip() if titulo_m else ""
    sub = sub_m.group(1).strip() if sub_m else ""

    # Limpiar sintaxis markdown del cuerpo
    clean = re.sub(r"^#{1,6}\s*\d+\s*·\s*", "", body, flags=re.MULTILINE)
    clean = re.sub(r"^#{1,6}\s*", "", clean, flags=re.MULTILINE)
    clean = re.sub(r"^>\s*", "", clean, flags=re.MULTILINE)
    clean = re.sub(r"^\s*[-*]\s+", "", clean, flags=re.MULTILINE)
    clean = re.sub(r"\*\*([^*]+)\*\*", r"\1", clean)
    clean = re.sub(r"\*([^*]+)\*", r"\1", clean)
    clean = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", clean)
    clean = re.sub(r"\n{3,}", "\n\n", clean).strip()

    intro = f"{titulo}. {sub}.\n\n" if titulo else ""
    return f"{intro}{clean}".strip()


def duracion_wav(wav_path: Path) -> tuple[int, str]:
    with wave.open(str(wav_path), "rb") as wf:
        sec = int(round(wf.getnframes() / float(wf.getframerate())))
    m, s = divmod(sec, 60)
    return sec, f"{m:02d}:{s:02d}"


def find_ffmpeg() -> str | None:
    direct = shutil.which("ffmpeg")
    if direct:
        return direct
    for base in [
        Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Packages",
        Path(r"C:\ffmpeg"),
    ]:
        if base.exists():
            for hit in base.rglob("ffmpeg.exe"):
                return str(hit)
    return None


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--md", required=True, help="Ruta del archivo .md a narrar")
    parser.add_argument("--slug", required=True, help="Nombre base del audio en R2 (ej. isis-pompeya)")
    parser.add_argument("--dry-run", action="store_true", help="Solo estima costo sin sintetizar ni subir")
    args = parser.parse_args()

    md_path = Path(args.md).resolve()
    if not md_path.exists():
        print(f"ERROR: No existe {md_path}", file=sys.stderr)
        return 1

    texto = limpiar_markdown_para_voz(md_path.read_text(encoding="utf-8"))
    est = estimar_costo_tts(texto)
    print(f"[IVC Xavier Benítez] Palabras: {est['palabras']} · {est['mensaje']}")

    if args.dry_run:
        return 0

    if not os.getenv("TGP_VOICE_ID") and LOCAL_VOICE_FALLBACK.exists():
        os.environ["TGP_VOICE_ID"] = LOCAL_VOICE_FALLBACK.read_text(encoding="utf-8").strip()

    with tempfile.TemporaryDirectory() as tmpdir:
        wav_path = Path(tmpdir) / f"{args.slug}.wav"
        generar_audio_tgp(texto, str(wav_path))
        sec, dur_str = duracion_wav(wav_path)
        print(f"WAV sintetizado ({wav_path.stat().st_size // 1024} KB · duración real {dur_str})")

        ffmpeg_bin = find_ffmpeg()
        if ffmpeg_bin:
            mp3_path = Path(tmpdir) / f"{args.slug}.mp3"
            subprocess.run(
                [ffmpeg_bin, "-y", "-i", str(wav_path), "-codec:a", "libmp3lame", "-b:a", "128k", str(mp3_path)],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            upload_file = mp3_path
            r2_key = f"audio/{args.slug}.mp3"
            content_type = "audio/mpeg"
            print(f"Comprimido a MP3 128k ({mp3_path.stat().st_size // 1024} KB)")
        else:
            upload_file = wav_path
            r2_key = f"audio/{args.slug}.wav"
            content_type = "audio/wav"
            print("ffmpeg no detectado en PATH; subiendo WAV directamente a R2.")

        subprocess.run(
            f'npx wrangler r2 object put "{R2_BUCKET}/{r2_key}" --remote --file "{upload_file}" --content-type "{content_type}" --cache-control "public, max-age=31536000, immutable"',
            cwd=str(ROOT),
            shell=True,
            check=True,
        )

    r2_url = f"{R2_PUBLIC_BASE}/{r2_key}"
    print(f"AUDIO_R2_URL={r2_url}")
    print(f"AUDIO_DURACION={dur_str}")
    print(f"AUDIO_SEGUNDOS={sec}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
