# Mapeo de Secretos — `tgp-shorts-engine` en Cloud Run (`tgp-mind`)

Este proyecto **recicla los secretos que ya existen** en Secret Manager de `tgp-mind` para no duplicar credenciales ni costos:

## Secretos ya existentes que se reutilizan
- `TGP_VOICE_ID` (en local puede venir como `TGP_CUSTOM_VOICE_ID` o `TGP_VOICE_ID`)
- `GEMINI_API_KEY`
- `CLOUDFLARE_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET_NAME`

## Secreto nuevo que tenés que crear manualmente en Secret Manager
- `GOOGLE_MAPS_TILE_API_KEY` (tu clave restringida a **Map Tiles API**)

Link directo para crearlo: [Secret Manager (`tgp-mind`)](https://console.cloud.google.com/security/secret-manager/create?project=tgp-mind)

## Flag aditivo para Cloud Run (sin pisar las variables actuales de `remotion-engine`)
```bash
gcloud run services update remotion-engine \
  --region=us-central1 \
  --project=tgp-mind \
  --update-secrets="GOOGLE_MAPS_TILE_API_KEY=GOOGLE_MAPS_TILE_API_KEY:latest,TGP_VOICE_ID=TGP_VOICE_ID:latest,GEMINI_API_KEY=GEMINI_API_KEY:latest"
```
*(Nota: `--update-secrets` es aditivo y no borra ni sobrescribe las variables de entorno previas de `remotion-engine`).*
