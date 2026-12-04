# Bóveda de Componentes Reutilizables TGP (`01` – `09`)

Este directorio indexa y clasifica todos los escaparates cinemáticos, líneas de tiempo GSAP y layouts desarrollados para **The Great Puzzle Project** que fueron retirados de vistas sobrecargadas (`/about/`, `/archivo/`, `/`) para aplicar el criterio **Menos es Más**, conservando el **100 % del código intacto** y sumando **`0 KB`** al bundle de las páginas donde no se importan.

---

## Catálogo Clasificado y Numerado

### `01` — `Vault01_MazoCartasGSAP`
- **Archivo:** `src/components/MazoCartasGSAP.astro`
- **Mecánica:** Abanico interactivo de 5 cartas fotográficas con apertura progresiva por GSAP ScrollTrigger y botón CTA inferior.
- **Uso rápido:**
```astro
---
import { Vault01_MazoCartasGSAP } from '../components/vault-reusable';
---
<Vault01_MazoCartasGSAP
  cartas={[{ src: '/img.webp', alt: 'Título', href: '/hemeroteca/slug/' }]}
  titulo="Del Archivo"
  subtitulo="Explorar la Hemeroteca"
  cta={{ label: "Ver archivo completo", href: "/archivo/" }}
/>
```

### `02` — `Vault02_ToboganPosts`
- **Archivo:** `src/components/ToboganPosts.astro`
- **Mecánica:** Cascada diagonal continua controlada por scroll para exhibir de 8 a 12 portadas en movimiento.
- **Uso rápido:**
```astro
---
import { Vault02_ToboganPosts } from '../components/vault-reusable';
---
<Vault02_ToboganPosts
  posts={posts}
  titulo="Hemeroteca en Movimiento"
  subtitulo="Ensayos cartografiados"
  descripcion="Descripción breve de la serie."
  cta={{ label: "Explorar Hemeroteca", href: "/archivo/" }}
  badge="Acervo Visual"
/>
```

### `03` — `Vault03_WikiGsapTimeline`
- **Archivo:** `src/components/WikiGsapTimeline.astro`
- **Mecánica:** Visor documental con línea de tiempo GSAP para fotografías arqueológicas de alta resolución con atribución de autor y licencia CC/Wikimedia.
- **Uso rápido:**
```astro
---
import { Vault03_WikiGsapTimeline } from '../components/vault-reusable';
---
<Vault03_WikiGsapTimeline
  title="La Pirámide de Tikal"
  subtitle="Mesoamérica • Patrimonio de la Humanidad"
  images={wikiImages}
/>
```

### `04` — `Vault04_ShowcaseBatch`
- **Archivo:** `src/components/ShowcaseBatch.astro`
- **Mecánica:** Grilla editorial por lotes de 3 tarjetas estilo HBO Max con carga progresiva en cliente y soporte completo Dark/Light Mode.
- **Uso rápido:**
```astro
---
import { Vault04_ShowcaseBatch } from '../components/vault-reusable';
---
<Vault04_ShowcaseBatch />
```

### `05` — `Vault05_TgpHeroTriptych`
- **Archivo:** `src/components/TgpHeroTriptych.astro`
- **Mecánica:** Escenario Cinema Max superior combinado con 4 tarjetas Bento inferiores sincronizadas con transiciones atómicas.
- **Uso rápido:**
```astro
---
import { Vault05_TgpHeroTriptych } from '../components/vault-reusable';
---
<Vault05_TgpHeroTriptych posts={posts} />
```

### `06` — `Vault06_AppleBentoArchetypes`
- **Archivo:** `src/components/AppleBentoArchetypes.astro`
- **Mecánica:** Banner institucional panorámico estilo Apple TV+ con composición de arquetipos y llamado a la acción central.
- **Uso rápido:**
```astro
---
import { Vault06_AppleBentoArchetypes } from '../components/vault-reusable';
---
<Vault06_AppleBentoArchetypes
  badgeLabel="ARCHIVO HISTÓRICO · TGP"
  tagline="Cada época. Sin fragmentos perdidos."
  subtext="Acceso libre y sin registro."
  ctaHref="/colecciones/"
  ctaLabel="Explorar las Colecciones"
/>
```

### `07` — `Vault07_CollectionRestTray`
- **Archivo:** `src/components/CollectionRestTray.astro`
- **Mecánica:** Carril horizontal deslizable de tarjetas secundarias para listados extensos por año o subcategoría.
- **Uso rápido:**
```astro
---
import { Vault07_CollectionRestTray } from '../components/vault-reusable';
---
<Vault07_CollectionRestTray
  essays={essays}
  categoryKey="historia"
  categoryLabel="Historia"
/>
```

### `08` — `Vault08_ScrollNarrative`
- **Archivo:** `src/components/ScrollNarrative.astro`
- **Mecánica:** Secuencia narrativa sticky de `300vh` a pantalla completa (Olmecas → Moái → Göbekli Tepe).
- **Uso rápido:**
```astro
---
import { Vault08_ScrollNarrative } from '../components/vault-reusable';
---
<Vault08_ScrollNarrative />
```

### `09` — `Vault09_LayoutsCinematicFX`
- **Archivos:**
  - `src/layouts/CinematicFX/LayoutObsidiana.astro`
  - `src/layouts/CinematicFX/LayoutDeriva.astro`
  - `src/layouts/CinematicFX/LayoutUmbral.astro`
  - `src/components/CinematicDossier.astro`
- **Mecánica:** Layouts experimentales de atmósfera envolvente (`Obsidiana`, `Deriva`, `Umbral`) y visor de fragmentos a pantalla completa (`CinematicDossier`), listos para micrositios o ediciones especiales.
