"""Módulo reutilizable de síntesis de voz TGP (Xavier Rioplatense) sobre Vertex AI / Gemini TTS."""

from __future__ import annotations

import base64
import math
import os
import wave
from pathlib import Path
from typing import Dict

from google import genai
from google.genai import types

DEFAULT_PROJECT_ID = os.getenv("TGP_GCP_PROJECT", "tgp-mind")
TTS_MODEL = "gemini-3.8-flash-tts"

# Tarifas llenas de referencia 2027 para gemini-3.8-flash-tts (USD por 1M de tokens)
TARIFA_INPUT_TEXTO_USD_M = 0.50
TARIFA_OUTPUT_AUDIO_USD_M = 18.00
PALABRAS_POR_MINUTO = 145.0
TOKENS_POR_PALABRA = 1.35
TOKENS_AUDIO_POR_SEGUNDO = 25.0


def _obtener_voice_id(project_id: str = DEFAULT_PROJECT_ID) -> str:
    """Lee TGP_VOICE_ID desde entorno (Cloud Run) o desde Google Secret Manager en ejecución local."""
    env_val = (os.getenv("TGP_VOICE_ID") or "").strip()
    if env_val:
        return env_val

    try:
        from google.cloud import secretmanager
    except ImportError as exc:
        raise RuntimeError(
            "TGP_VOICE_ID no está en el entorno y falta 'google-cloud-secret-manager' en este Python."
        ) from exc

    client = secretmanager.SecretManagerServiceClient()
    name = f"projects/{project_id}/secrets/TGP_VOICE_ID/versions/latest"
    response = client.access_secret_version(request={"name": name})
    voice_id = response.payload.data.decode("utf-8").strip()
    if not voice_id:
        raise RuntimeError("El secreto TGP_VOICE_ID en Secret Manager está vacío.")
    return voice_id


def estimar_costo_tts(texto: str) -> Dict[str, object]:
    """Calcula offline palabras, duración estimada y costo máximo aproximado en USD sin llamar a ninguna API."""
    palabras = len((texto or "").split())
    duracion_seg = max(1, round((palabras / PALABRAS_POR_MINUTO) * 60)) if palabras > 0 else 0
    minutos = duracion_seg // 60
    segundos = duracion_seg % 60

    tokens_texto_in = math.ceil(palabras * TOKENS_POR_PALABRA)
    tokens_audio_out = math.ceil(duracion_seg * TOKENS_AUDIO_POR_SEGUNDO)

    costo_texto = (tokens_texto_in / 1_000_000) * TARIFA_INPUT_TEXTO_USD_M
    costo_audio = (tokens_audio_out / 1_000_000) * TARIFA_OUTPUT_AUDIO_USD_M
    costo_total = costo_texto + costo_audio

    mensaje = (
        f"Este audio (~{minutos} min {segundos} seg) saldrá aprox. "
        f"USD {costo_total:.4f} de tu crédito mensual."
    )

    return {
        "palabras": palabras,
        "duracion_segundos": duracion_seg,
        "duracion_texto": f"{minutos} min {segundos} seg",
        "tokens_texto_estimados": tokens_texto_in,
        "tokens_audio_estimados": tokens_audio_out,
        "costo_usd": round(costo_total, 6),
        "mensaje": mensaje,
    }


def _guardar_wav(raw: bytes, out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if raw[:4] == b"RIFF":
        out_path.write_bytes(raw)
        return
    with wave.open(str(out_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(24000)
        wf.writeframes(raw)


def generar_audio_tgp(texto: str, archivo_salida: str, project_id: str = DEFAULT_PROJECT_ID) -> str:
    """Sintetiza el texto usando gemini-3.8-flash-tts con TGP_VOICE_ID y devuelve la ruta del archivo WAV."""
    if not (texto or "").strip():
        raise ValueError("El texto para sintetizar no puede estar vacío.")

    voice_id = _obtener_voice_id(project_id=project_id)
    client = genai.Client(enterprise=True, project=project_id, location="global")

    response = client.models.generate_content(
        model=TTS_MODEL,
        contents=texto.strip(),
        config=types.GenerateContentConfig(
            response_modalities=["AUDIO"],
            speech_config=types.SpeechConfig(
                voice_config=types.VoiceConfig(voice=voice_id)
            ),
        ),
    )

    audio_bytes = None
    for part in response.parts or []:
        if getattr(part, "inline_data", None) and part.inline_data.data:
            data = part.inline_data.data
            audio_bytes = base64.b64decode(data) if isinstance(data, str) else bytes(data)
            break

    if not audio_bytes:
        raise RuntimeError("gemini-3.8-flash-tts no devolvió bytes de audio.")

    destino = Path(archivo_salida).resolve()
    _guardar_wav(audio_bytes, destino)
    return str(destino)
