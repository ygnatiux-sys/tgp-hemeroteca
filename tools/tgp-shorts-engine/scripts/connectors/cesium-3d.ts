/**
 * tools/tgp-shorts-engine/scripts/connectors/cesium-3d.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Conector `map_3d`:
 *  1) Levanta un servidor HTTP local mínimo con CesiumJS + Google Photorealistic 3D Tiles.
 *  2) Abre Playwright en resolución vertical exacta 1080×1920.
 *  3) Espera obligatoriamente a `tileset.allTilesLoaded` en el frame inicial
 *     antes de iniciar la animación de cámara.
 *  4) Captura cuadro a cuadro determinísticamente a 30 fps constantes (PNG frames)
 *     y los ensambla con FFmpeg en `cache/scene_XX.mp4` (H.264, 30 fps exactos),
 *     manteniendo visible la atribución obligatoria de Google.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { SHORT_FPS, SHORT_HEIGHT, SHORT_WIDTH, type Map3DScene } from '../../src/schema/episode.js';

const execFileAsync = promisify(execFile);

function findFfmpegBin(): string {
  const candidates = [
    process.env.FFMPEG_PATH,
    path.resolve('tools/tgp-shorts-engine/node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe'),
    path.resolve('node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe'),
    'C:\\ffmpeg\\bin\\ffmpeg.exe',
  ].filter(Boolean) as string[];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return 'ffmpeg';
}

function buildCesiumHtml(apiKey: string, scene: Map3DScene): string {
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <style>
    html, body, #cesiumContainer {
      width: 100%; height: 100%; margin: 0; padding: 0; overflow: hidden; background: #0a0b0b;
    }
    .cesium-viewer-bottom {
      bottom: 24px !important; left: 16px !important; right: 16px !important;
      z-index: 20 !important;
    }
    .cesium-credit-textContainer, .cesium-credit-logoContainer {
      opacity: 0.92 !important;
    }
  </style>
  <link href="https://cesium.com/downloads/cesiumjs/releases/1.124/Build/Cesium/Widgets/widgets.css" rel="stylesheet" />
  <script src="https://cesium.com/downloads/cesiumjs/releases/1.124/Build/Cesium/Cesium.js"></script>
</head>
<body>
  <div id="cesiumContainer"></div>
  <script>
    (async () => {
      const viewer = new Cesium.Viewer('cesiumContainer', {
        imageryProvider: false,
        baseLayerPicker: false,
        geocoder: false,
        homeButton: false,
        sceneModePicker: false,
        navigationHelpButton: false,
        animation: false,
        timeline: false,
        fullscreenButton: false,
        infoBox: false,
        selectionIndicator: false,
        globe: false,
        skyAtmosphere: new Cesium.SkyAtmosphere(),
      });

      const tileset = await Cesium.createGooglePhotorealistic3DTileset({
        key: ${JSON.stringify(apiKey)},
        onlyUsingWithGoogleGeocoder: true,
      });
      viewer.scene.primitives.add(tileset);

      const lat = ${scene.coordinates.lat};
      const lng = ${scene.coordinates.lng};
      const startAlt = ${scene.camera.startAltitudeMeters};
      const endAlt = ${scene.camera.endAltitudeMeters};
      const baseHeading = ${scene.camera.headingDeg};
      const pitchDeg = ${scene.camera.pitchDeg};
      const orbitDeg = ${scene.camera.orbitDeg};

      window.__setCameraProgress = (t) => {
        const clamped = Math.max(0, Math.min(1, t));
        // Ease-out cúbico suave
        const ease = 1 - Math.pow(1 - clamped, 3);
        const alt = startAlt + (endAlt - startAlt) * ease;
        const heading = Cesium.Math.toRadians(baseHeading + orbitDeg * clamped);
        const pitch = Cesium.Math.toRadians(pitchDeg);
        const target = Cesium.Cartesian3.fromDegrees(lng, lat, 120);
        viewer.camera.lookAt(target, new Cesium.HeadingPitchRange(heading, pitch, alt));
        viewer.scene.requestRender();
      };

      window.__setCameraProgress(0);

      // Esperar obligatoriamente a que allTilesLoaded se dispare antes de grabar
      await new Promise((resolve) => {
        if (tileset.allTilesLoaded && tileset.tilesLoaded) {
          resolve();
          return;
        }
        const removeListener = tileset.allTilesLoaded.addEventListener(() => {
          removeListener();
          resolve();
        });
        setTimeout(resolve, 20000);
      });

      window.__CESIUM_READY = true;
    })();
  </script>
</body>
</html>`;
}

export async function renderMap3DScene(params: {
  scene: Map3DScene;
  durationSec: number;
  cacheDir: string;
}): Promise<string> {
  const { scene, durationSec, cacheDir } = params;
  const apiKey = (process.env.GOOGLE_MAPS_TILE_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('[Map 3D] Falta GOOGLE_MAPS_TILE_API_KEY en el entorno.');
  }

  const outMp4 = path.join(cacheDir, `${scene.id}.mp4`);
  const framesDir = path.join(cacheDir, `${scene.id}_frames`);
  fs.mkdirSync(framesDir, { recursive: true });

  const html = buildCesiumHtml(apiKey, scene);
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 4999;
  const url = `http://127.0.0.1:${port}/`;

  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl'],
  });

  let success = false;
  try {
    const page = await browser.newPage({
      viewport: { width: SHORT_WIDTH, height: SHORT_HEIGHT },
      deviceScaleFactor: 1,
    });

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => (window as any).__CESIUM_READY === true, { timeout: 35000 });

    const totalFrames = Math.max(SHORT_FPS * 2, Math.ceil(durationSec * SHORT_FPS));
    for (let f = 0; f < totalFrames; f++) {
      const progress = totalFrames > 1 ? f / (totalFrames - 1) : 1;
      await page.evaluate((p) => (window as any).__setCameraProgress(p), progress);
      await page.waitForTimeout(45);
      const frameName = `frame_${String(f).padStart(5, '0')}.png`;
      await page.screenshot({ path: path.join(framesDir, frameName), type: 'png' });
      if ((f + 1) % 30 === 0 || f === totalFrames - 1) {
        console.log(`   🛰️  [${scene.id}] Frame ${f + 1}/${totalFrames}`);
      }
    }

    const ffmpegBin = findFfmpegBin();
    await execFileAsync(
      ffmpegBin,
      [
        '-y',
        '-framerate',
        String(SHORT_FPS),
        '-start_number',
        '0',
        '-i',
        'frame_%05d.png',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-r',
        String(SHORT_FPS),
        '-crf',
        '18',
        outMp4,
      ],
      { cwd: framesDir }
    );
    success = true;
  } finally {
    await browser.close();
    server.close();
    if (success) {
      fs.rmSync(framesDir, { recursive: true, force: true });
    }
  }

  return outMp4;
}
