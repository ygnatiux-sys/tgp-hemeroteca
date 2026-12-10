// workers/tgp-revistero/public/flipbook-bezier.js
// Flipbook A5 Dark Edition (PageFlip) + Escenario 3D Three.js con Curva Cúbica de Bézier (100% Cliente / CDN, 0 bytes en Worker)

import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

let flipInstance = null;
let isLandscape = false;
let isPerspective = true;
let bezierReady = false;
let bezierMesh = null;
let bezierGeo = null;
let basePositions = null;
let bezierTexLoader = null;
let curlFactor = 0.35;

function syncChassisState(pageIndex) {
  const chassis = document.getElementById('tgp-book-chassis');
  const indicator = document.getElementById('mag-page-indicator');
  if (!chassis || !flipInstance) return;
  const total = flipInstance.getPageCount();
  const isCover = pageIndex === 0;
  const isBack = pageIndex >= total - 1;
  const rot = isPerspective ? 'rotateX(5.5deg) rotateY(-0.8deg)' : 'rotateX(0deg) rotateY(0deg)';
  if (window.innerWidth < 840) {
    chassis.style.transform = 'none';
    chassis.setAttribute('data-state', 'spread');
  } else if (isCover) {
    chassis.style.transform = `translateX(-25%) ${rot}`;
    chassis.setAttribute('data-state', 'cover');
  } else if (isBack) {
    chassis.style.transform = `translateX(25%) ${rot}`;
    chassis.setAttribute('data-state', 'back-cover');
  } else {
    chassis.style.transform = `translateX(0%) ${rot}`;
    chassis.setAttribute('data-state', 'spread');
  }
  if (indicator) {
    indicator.textContent = isCover ? 'Portada' : isBack ? 'Contratapa' : `Pliego ${pageIndex}/${total - 1}`;
  }
}

function mountPageFlip() {
  const host = document.getElementById('flipbook-host');
  const chassis = document.getElementById('tgp-book-chassis');
  if (!host || !chassis || !window.St?.PageFlip) return;

  const images = window.TGP_Revistero?.getSelectedImages() || [];
  const title = window.TGP_Revistero?.getQueryTitle() || 'Monografía Visual TGP';
  if (!images.length) {
    host.innerHTML = `<div style="color:var(--muted);font-size:13px;padding:60px;">Seleccioná imágenes en Mesa de Luz primero.</div>`;
    return;
  }

  const hdr = document.getElementById('mag-header-title');
  if (hdr) hdr.textContent = title;
  const badge = document.getElementById('mag-format-badge');
  if (badge) badge.textContent = isLandscape ? 'A5 210×148 mm (Apaisado)' : 'A5 148×210 mm (Vertical)';

  if (flipInstance) {
    try { flipInstance.destroy(); } catch {}
    flipInstance = null;
  }

  const isMobile = window.innerWidth < 840;
  const vh = window.innerHeight || 860;
  const h = isLandscape
    ? (isMobile ? 254 : Math.max(340, Math.min(430, Math.round(vh * 0.48))))
    : (isMobile ? 452 : Math.max(480, Math.min(620, Math.round(vh * 0.68))));
  const w = isLandscape ? Math.round(h * 1.4189) : Math.round(h * 0.7047);

  chassis.style.width = isMobile ? `${w}px` : `${w * 2}px`;
  chassis.style.height = `${h}px`;

  const cover = images[0];
  const pagesHtml = [
    `<div class="page-sheet page-right" data-density="hard">
      <div style="display:flex;justify-content:space-between;font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--gold);border-bottom:1px solid rgba(255,255,255,0.12);padding-bottom:8px;">
        <span>TGP SCRIPTORIUM · VOL. 01</span><span>${isLandscape ? 'A5 LANDSCAPE' : 'A5 EDITION'}</span>
      </div>
      <img src="${cover.exportUrl || cover.thumbUrl || cover.url}" alt="${title}" />
      <div>
        <div style="font-family:'IBM Plex Mono',monospace;font-size:9.5px;color:var(--gold);text-transform:uppercase;letter-spacing:0.2em;">Monografía Visual · Fascículo 01</div>
        <h2 style="font-family:'Gloock',serif;font-size:1.75rem;margin-top:5px;line-height:1.08;">${title}</h2>
      </div>
      <div style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted);display:flex;justify-content:space-between;border-top:1px solid rgba(255,255,255,0.12);padding-top:8px;">
        <span>${images.length} Láminas Curadas</span><span style="color:var(--gold);">TAPA FRONTAL</span>
      </div>
    </div>`,
    ...images.slice(0, 12).map(
      (img, i) => `
      <div class="page-sheet ${i % 2 === 0 ? 'page-left' : 'page-right'}">
        <div style="display:flex;justify-content:space-between;font-family:'IBM Plex Mono',monospace;font-size:9.5px;color:var(--muted);border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:6px;">
          <span>LÁMINA #${String(i + 1).padStart(2, '0')}</span><span>${img.license || 'CC'}</span>
        </div>
        <img src="${img.exportUrl || img.thumbUrl || img.url}" alt="${img.cleanTitle}" />
        <div>
          <strong style="font-family:'Gloock',serif;font-size:1.15rem;display:block;">${img.cleanTitle}</strong>
          <p style="font-size:11.5px;color:#b4bcc8;margin-top:5px;line-height:1.45;">${(img.description || 'Registro documental curado en TGP Imprenta.').slice(0, 150)}</p>
        </div>
        <div style="font-family:'IBM Plex Mono',monospace;font-size:9.5px;color:var(--muted);">Foto: ${img.author}</div>
      </div>`
    ),
    `<div class="page-sheet page-left" data-density="hard">
      <div style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--gold);border-bottom:1px solid rgba(255,255,255,0.12);padding-bottom:8px;">COLOFÓN EDITORIAL</div>
      <div style="margin:auto 0;">
        <h3 style="font-family:'Gloock',serif;font-size:1.55rem;">The Great Puzzle Project</h3>
        <p style="font-size:12px;color:#b4bcc8;margin-top:10px;line-height:1.6;">Edición digital maquetada en TGP Imprenta &amp; Revistero a $0/mes sobre Cloudflare R2 + D1.</p>
      </div>
      <div style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted);border-top:1px solid rgba(255,255,255,0.12);padding-top:8px;">CONTRATAPA</div>
    </div>`,
  ].join('');

  host.innerHTML = `<div id="pf-book">${pagesHtml}</div>`;
  const bookEl = document.getElementById('pf-book');
  flipInstance = new window.St.PageFlip(bookEl, {
    width: w,
    height: h,
    size: 'fixed',
    maxShadowOpacity: 0.48,
    showCover: true,
    usePortrait: isMobile,
    flippingTime: 700,
  });
  flipInstance.loadFromHTML(bookEl.querySelectorAll('.page-sheet'));
  flipInstance.on('flip', (e) => syncChassisState(Number(e.data || 0)));
  syncChassisState(0);

  updateBezierTexture(cover.exportUrl || cover.thumbUrl || cover.url);
}

// Pliego 3D con deformación por Curva Cúbica de Bézier B(t) = (1-t)^3 P0 + 3(1-t)^2 t P1 + 3(1-t) t^2 P2 + t^3 P3
function evalCubicBezier(t, p0, p1, p2, p3) {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    z: uuu * p0.z + 3 * uu * t * p1.z + 3 * u * tt * p2.z + ttt * p3.z,
  };
}

function applyBezierCurl(amount) {
  if (!bezierGeo || !basePositions) return;
  const pos = bezierGeo.attributes.position;
  const width = 3.2;
  const p0 = { x: -width / 2, z: 0 };
  const p1 = { x: -width * 0.16, z: amount * 0.55 };
  const p2 = { x: width * 0.22, z: amount * 1.15 };
  const p3 = { x: width / 2 - amount * 0.45, z: amount * 0.35 };

  for (let i = 0; i < pos.count; i++) {
    const bx = basePositions[i * 3];
    const by = basePositions[i * 3 + 1];
    const t = (bx + width / 2) / width;
    const pt = evalCubicBezier(Math.max(0, Math.min(1, t)), p0, p1, p2, p3);
    pos.setXYZ(i, pt.x, by, pt.z);
  }
  pos.needsUpdate = true;
  bezierGeo.computeVertexNormals();
}

function initThreeBezierStage() {
  if (bezierReady) return;
  const canvasHost = document.getElementById('three-bezier-host');
  if (!canvasHost) return;
  bezierReady = true;

  const w = canvasHost.clientWidth || 640;
  const h = 320;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 50);
  camera.position.set(0, 0.2, 4.3);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(w, h);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  canvasHost.innerHTML = '';
  canvasHost.appendChild(renderer.domElement);

  const amb = new THREE.AmbientLight(0xffffff, 0.78);
  const key = new THREE.DirectionalLight(0xfff1d6, 1.35);
  key.position.set(2.5, 3.2, 4.0);
  scene.add(amb, key);

  bezierGeo = new THREE.PlaneGeometry(3.2, 2.15, 48, 24);
  basePositions = Float32Array.from(bezierGeo.attributes.position.array);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xe6dfd3,
    roughness: 0.42,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  bezierMesh = new THREE.Mesh(bezierGeo, mat);
  bezierMesh.rotation.x = -0.14;
  scene.add(bezierMesh);

  bezierTexLoader = new THREE.TextureLoader();
  applyBezierCurl(curlFactor);

  const slider = document.getElementById('bezier-slider');
  slider?.addEventListener('input', () => {
    curlFactor = Number(slider.value);
    applyBezierCurl(curlFactor);
  });

  function animate() {
    requestAnimationFrame(animate);
    if (bezierMesh) bezierMesh.rotation.y = Math.sin(Date.now() * 0.0007) * 0.16;
    renderer.render(scene, camera);
  }
  animate();
}

function updateBezierTexture(imgUrl) {
  if (!bezierMesh || !bezierTexLoader || !imgUrl) return;
  const safeUrl = imgUrl.startsWith('https://storage.thegreatpuzzleproject.com/')
    ? imgUrl
    : `/api/media-proxy?url=${encodeURIComponent(imgUrl)}`;
  bezierTexLoader.load(safeUrl, (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    bezierMesh.material.map = tex;
    bezierMesh.material.color.setHex(0xffffff);
    bezierMesh.material.needsUpdate = true;
  });
}

window.addEventListener('tgp:mount-flipbook', () => {
  initThreeBezierStage();
  mountPageFlip();
});

document.getElementById('flip-prev')?.addEventListener('click', () => flipInstance?.flipPrev());
document.getElementById('flip-next')?.addEventListener('click', () => flipInstance?.flipNext());
document.getElementById('flip-persp')?.addEventListener('click', () => {
  isPerspective = !isPerspective;
  const chassis = document.getElementById('tgp-book-chassis');
  chassis?.classList.toggle('view-flat', !isPerspective);
  document.getElementById('flip-persp').textContent = isPerspective ? '📐 3D' : '🔍 Plano';
  if (flipInstance) syncChassisState(flipInstance.getCurrentPageIndex());
});
document.getElementById('flip-orient')?.addEventListener('click', () => {
  isLandscape = !isLandscape;
  document.getElementById('flip-orient').textContent = isLandscape ? '📄 Vertical' : '🖼️ Apaisado';
  mountPageFlip();
});
document.getElementById('flip-print')?.addEventListener('click', () => window.print());
