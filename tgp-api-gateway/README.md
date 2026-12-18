# TGP API Gateway (`api.thegreatpuzzleproject.com`)

Puerta de datos estructurados (solo lectura) para agentes de IA y futura monetización vía **Cloudflare Monetization Gateway (x402)**.

- **Lectura humana (SIEMPRE GRATIS):** `thegreatpuzzleproject.com`, `alternative.thegreatpuzzleproject.com`, `grafo.thegreatpuzzleproject.com` y `storage.thegreatpuzzleproject.com` no pasan por este Worker.
- **Carril de datos (`/v1/*`):**
  - `GET /v1/health` y `GET /v1/catalog` (siempre gratis).
  - `GET /v1/grafo/nodos?q=&limit=50`
  - `GET /v1/grafo/conexiones?nodeId=&onlyRuptures=true&limit=100`
  - `GET /v1/lexico/buscar?q=&macroarea=&limit=25`
  - `GET /v1/export/grafo`

## Cómo activar el cobro cuando Cloudflare apruebe Argentina
1. En el panel de Cloudflare Monetization Gateway, creá la regla de pago apuntando únicamente a `api.thegreatpuzzleproject.com/v1/*` (excluyendo `/v1/health` y `/v1/catalog`).
2. Cambiá `"MONETIZATION_ENABLED": "true"` en `wrangler.jsonc`.
3. Ejecutá `npx wrangler deploy` dentro de esta carpeta.
