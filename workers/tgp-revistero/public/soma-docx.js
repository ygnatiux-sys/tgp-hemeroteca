// workers/tgp-revistero/public/soma-docx.js
// Exportador Soma-Wiki a Word (.DOCX real con imágenes incrustadas) corriendo 100% en navegador (0 bytes en el Worker)

import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  ImageRun,
  AlignmentType,
} from 'https://cdn.jsdelivr.net/npm/docx@9.1.0/+esm';

let loadedDossiers = [];

async function loadDossiers() {
  const sel = document.getElementById('soma-select');
  if (!sel) return;
  try {
    const res = await fetch('/api/soma-dossiers');
    const data = await res.json();
    if (!res.ok || !data.ok) return;

    loadedDossiers = [
      ...(data.compiled_chapters || []).map((c) => ({
        id: `ch:${c.chapter_id}`,
        title: `[Capítulo Compilado] ${c.title}`,
        markdown: c.compiled_prose_markdown || '',
      })),
      ...(data.soma_reports || []).map((r) => ({
        id: `rep:${r.id}`,
        title: `[Dossier Soma] ${r.title}`,
        markdown: r.report_markdown || '',
      })),
    ];

    sel.innerHTML = `<option value="__custom__">✍️ Redacción libre / Pegar Markdown propio...</option>`;
    loadedDossiers.forEach((d, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = d.title;
      sel.appendChild(opt);
    });

    if (loadedDossiers.length > 0) {
      sel.value = '0';
      document.getElementById('soma-title').value = loadedDossiers[0].title.replace(/^\[[^\]]+\]\s*/, '');
      document.getElementById('soma-md').value = loadedDossiers[0].markdown;
    }
  } catch {}
}

document.getElementById('soma-select')?.addEventListener('change', (e) => {
  const val = e.target.value;
  if (val === '__custom__') return;
  const d = loadedDossiers[Number(val)];
  if (d) {
    document.getElementById('soma-title').value = d.title.replace(/^\[[^\]]+\]\s*/, '');
    document.getElementById('soma-md').value = d.markdown;
  }
});

async function fetchJpegBytesForDocx(url) {
  const isR2 = url.startsWith('https://storage.thegreatpuzzleproject.com/');
  const fetchUrl = isR2 ? url : `/api/media-proxy?url=${encodeURIComponent(url)}`;
  const res = await fetch(fetchUrl);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  const bmp = await createImageBitmap(blob);
  const targetW = Math.min(900, bmp.width);
  const targetH = Math.round((bmp.height / bmp.width) * targetW);
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(bmp, 0, 0, targetW, targetH);
  bmp.close();
  const jpgBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
  const buf = await jpgBlob.arrayBuffer();
  return { bytes: new Uint8Array(buf), width: 480, height: Math.round((targetH / targetW) * 480) };
}

document.getElementById('btn-generate-docx')?.addEventListener('click', async () => {
  const btn = document.getElementById('btn-generate-docx');
  const status = document.getElementById('soma-status');
  const title = document.getElementById('soma-title').value.trim() || 'Dossier TGP';
  const md = document.getElementById('soma-md').value.trim();
  const includePhotos = document.getElementById('soma-inc-photos').checked;
  const photos = includePhotos ? (window.TGP_Revistero?.getSelectedImages() || []).slice(0, 8) : [];

  const prev = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Maquetando Word .DOCX en navegador...';
  status.textContent = 'Procesando párrafos y láminas...';

  try {
    const children = [
      new Paragraph({
        text: 'THE GREAT PUZZLE PROJECT · SOMA-WIKI',
        alignment: AlignmentType.CENTER,
        spacing: { after: 120 },
      }),
      new Paragraph({
        text: title,
        heading: HeadingLevel.TITLE,
        alignment: AlignmentType.CENTER,
        spacing: { after: 320 },
      }),
    ];

    const lines = md.split('\n');
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith('### ')) {
        children.push(new Paragraph({ text: line.slice(4), heading: HeadingLevel.HEADING_3, spacing: { before: 220, after: 100 } }));
      } else if (line.startsWith('## ')) {
        children.push(new Paragraph({ text: line.slice(3), heading: HeadingLevel.HEADING_2, spacing: { before: 280, after: 120 } }));
      } else if (line.startsWith('# ')) {
        children.push(new Paragraph({ text: line.slice(2), heading: HeadingLevel.HEADING_1, spacing: { before: 300, after: 140 } }));
      } else {
        const clean = line.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*]+)\*/g, '$1');
        children.push(
          new Paragraph({
            children: [new TextRun({ text: clean, size: 23, font: 'Georgia' })],
            spacing: { after: 140 },
          })
        );
      }
    }

    if (photos.length > 0) {
      children.push(
        new Paragraph({
          text: 'Anexo Iconográfico Curado (Wikimedia Commons / R2)',
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 360, after: 180 },
        })
      );

      for (let i = 0; i < photos.length; i++) {
        const p = photos[i];
        status.textContent = `Incrustando lámina ${i + 1}/${photos.length}: ${p.cleanTitle}...`;
        try {
          const imgData = await fetchJpegBytesForDocx(p.r2_url || p.exportUrl || p.thumbUrl || p.url);
          children.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new ImageRun({
                  data: imgData.bytes,
                  transformation: { width: imgData.width, height: imgData.height },
                  type: 'jpg',
                }),
              ],
              spacing: { before: 180, after: 80 },
            }),
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({
                  text: `Figura ${i + 1}. ${p.cleanTitle} — Foto: ${p.author} (${p.license})`,
                  italics: true,
                  size: 19,
                }),
              ],
              spacing: { after: 240 },
            })
          );
        } catch {}
      }
    }

    const doc = new Document({ sections: [{ properties: {}, children }] });
    const blob = await Packer.toBlob(doc);
    const slug = title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || 'dossier-tgp';

    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${slug}.docx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    status.textContent = `✅ Descargado ${slug}.docx (${(blob.size / 1024).toFixed(1)} KB, generado 100% en tu navegador).`;
  } catch (err) {
    status.textContent = `Error generando .DOCX: ${err.message}`;
  } finally {
    btn.disabled = false;
    btn.textContent = prev;
  }
});

window.addEventListener('tgp:load-soma', loadDossiers);
