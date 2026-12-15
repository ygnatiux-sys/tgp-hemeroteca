// ─────────────────────────────────────────────────────────────────────────────
// TGP MIND — Rutas de Google Photos Picker API v1
// ─────────────────────────────────────────────────────────────────────────────
import { Hono } from 'hono';
import {
  createPickerSession,
  pollPickerSession,
  getPickerItems,
  listMyPhotos,
} from '../servicios/google-photos.js';

export const pickerRoutes = new Hono();

pickerRoutes.post('/api/picker/session', async (c) => {
  try {
    return c.json(await createPickerSession());
  } catch (e: any) {
    return c.json({ error: e?.message || 'Error creando sesión' }, 500);
  }
});

pickerRoutes.get('/api/picker/poll/:sessionId', async (c) => {
  try {
    return c.json(await pollPickerSession(c.req.param('sessionId')));
  } catch {
    return c.json({ ready: false });
  }
});

pickerRoutes.get('/api/picker/items/:sessionId', async (c) => {
  try {
    return c.json({ items: await getPickerItems(c.req.param('sessionId')) });
  } catch (e: any) {
    return c.json({ error: e?.message || 'Error obteniendo items' }, 500);
  }
});

pickerRoutes.get('/api/my-photos', async (c) => {
  try {
    return c.json({ photos: await listMyPhotos(24) });
  } catch {
    return c.json({ photos: [] });
  }
});

// ── Google Drive API v3 (Docs, Sheets, CSV, Markdown) ────────────────────────
async function getDriveAccessToken(): Promise<string> {
  const clientId = (process.env.GOOGLE_CLIENT_ID || process.env.PUBLIC_GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const refreshToken = (process.env.GOOGLE_DRIVE_REFRESH_TOKEN || process.env.GOOGLE_REFRESH_TOKEN || '').trim();
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Faltan credenciales OAuth de Google en Cloud Run.');
  }
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const data: any = await res.json();
  if (!res.ok || !data?.access_token) {
    throw new Error(`OAuth Drive HTTP ${res.status}: ${data?.error_description || data?.error || 'sin token'}`);
  }
  return data.access_token;
}

pickerRoutes.get('/api/drive/files', async (c) => {
  try {
    const qRaw = (c.req.query('q') || '').trim().replace(/'/g, "\\'");
    const accessToken = await getDriveAccessToken();
    const mimeFilter =
      "(mimeType='application/vnd.google-apps.document' or mimeType='application/vnd.google-apps.spreadsheet' or mimeType='text/csv' or mimeType='text/markdown' or mimeType='text/plain')";
    const q = qRaw
      ? `trashed=false and ${mimeFilter} and name contains '${qRaw}'`
      : `trashed=false and ${mimeFilter}`;

    const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType,modifiedTime,webViewLink)&orderBy=modifiedTime desc&pageSize=20`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data: any = await res.json();
    if (!res.ok) {
      const msg = data?.error?.message || `Drive API HTTP ${res.status}`;
      const needsScope = res.status === 401 || res.status === 403;
      return c.json(
        {
          ok: false,
          needsDriveScope: needsScope,
          error: needsScope
            ? `El refresh token actual no incluye permisos de Google Drive (drive.readonly): ${msg}`
            : msg,
          files: [],
        },
        res.status as any
      );
    }
    return c.json({ ok: true, files: data?.files || [] });
  } catch (e: any) {
    return c.json({ ok: false, error: e?.message || 'Error consultando Google Drive', files: [] }, 500);
  }
});

pickerRoutes.get('/api/drive/read/:fileId', async (c) => {
  try {
    const fileId = c.req.param('fileId');
    const mimeType = c.req.query('mimeType') || '';
    const accessToken = await getDriveAccessToken();

    let targetUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
    if (mimeType === 'application/vnd.google-apps.document') {
      targetUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/plain`;
    } else if (mimeType === 'application/vnd.google-apps.spreadsheet') {
      targetUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/csv`;
    }

    const res = await fetch(targetUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return c.json({ ok: false, error: `Drive read HTTP ${res.status}: ${errText.slice(0, 200)}` }, res.status as any);
    }
    const content = (await res.text()).slice(0, 24000);
    return c.json({ ok: true, fileId, content });
  } catch (e: any) {
    return c.json({ ok: false, error: e?.message || 'Error leyendo archivo de Drive' }, 500);
  }
});
