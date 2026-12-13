# BLUEPRINT DE PENDIENTES FINOS — TGP SCRIPTORIUM

> Documento local de hoja de ruta para ejecutar una vez concluido el desacople de talleres (`Etapas 2, 3 y 4`).
> **Estado:** Registrado en rama `feat/split-talleres-privados` sin alterar hoy `STRATUM_CASE_SQL` ni las tablas de Turso.

---

## 1. Regla Estricta de Estratos Bibliográficos (Depuración de `academica_secundaria`)

### Problema detectado
Actualmente `STRATUM_CASE_SQL` en `workers/tgp-scriptorium/src/index.ts` evalúa principalmente `disciplina_escuela` y `archivo_origen`. Cuando un ensayo de divulgación heterodoxa o literatura de misterio fue catalogado en Fase 4 con disciplinas genéricas (`"Historia"`, `"Cartografía"`, `"Ensayo"`, `"Divulgación"`), cae por defecto en `ELSE 'academica_secundaria'` y puede aparecer dentro del **Estrato 1** (ejemplos detectados: *El enigma de los mapas de Piri Reis* de Pedro Guirao, *Nuestros verdaderos orígenes*).

### Solución planificada (Próxima Etapa)
1. **Auditoría de solo lectura sobre los 1.514 libros de Turso (`libros`)** cruzando las 6 columnas reales (`autor`, `editorial`, `titulo_canonico`, `disciplina_escuela`, `temas_clave`, `resumen_2_lineas`).
2. **Ampliación de la regla `recepcion_heterodoxa` (o columna física indexada `capa_epistemica` en `libros`):**
   - **Colecciones y editoriales comerciales de misterio / esoterismo:** *Martínez Roca* (colección *Fontana Fantástica* / *Otros Mundos*), *Plaza & Janés* (*Otros Mundos*), *Edaf*, *Obelisco*, *Sirio*, *Luciérnaga*, *Robinbook*, *Kier*, *Mirach*.
   - **Autores canónicos de recepción heterodoxa / hiperdifusionismo / paleocontacto:** Pedro Guirao, Erich von Däniken, Graham Hancock, Zecharia Sitchin, Charles Berlitz, Robert Bauval, J. J. Benítez, Louis Pauwels, Jacques Bergier, Robert Charroux, Andrew Tomas, Ignatius Donnelly, Helena Blavatsky, Michael Cremo, Colin Wilson, John Anthony West, Fernando Jiménez del Oso, Andreas Faber-Kaiser.
   - **Patrones léxicos de título/temas (excluyendo ediciones críticas filológicas ya capturadas en `primaria_filologica`):** `enigma de`, `misterios de`, `verdaderos orígenes`, `arqueología prohibida`, `continentes perdidos`, `civilizaciones desaparecidas`, `astronautas`, `atlántida` (salvo Platón / estudios filológicos clásicos).
3. **Validación HITL:** Exhibir listado completo de libros reclasificados antes de aplicar y verificar con la consulta testigo `"Atlántida"` que en `Erudito Estricto` y en el bloque Estrato 1 de `Unificado 6+4` solo entren fuentes primarias filológicas e historiografía académica verificada.

---

## 2. Rediseño Visual Minimalista Material You (2026/2027) + Editor WYSIWYG en Pantalla

### Objetivo estético y ergonómico (sobre la base ya modularizada `styles.css` + `app-rag.js` + `atelier.js` + `cronologia.js`)
1. **Superficies tonales Material You sobre paleta Dark Academia TGP:**
   - Conservar tonos carbón/obsidiana (`#121413`), cobre (`#c89d54`), ámbar y pergamino, reemplazando bordes duros recargados por elevación tonal suave, radios amplios (`18px–24px`), botones cápsula (*pill*) y mayor aire tipográfico en `Literata`.
2. **Poda de controles fijos (Paneles plegables):**
   - Agrupar los selectores finos (`autor`, `época`, `disciplina`, `idioma`, `ola`) y controles secundarios detrás de un único botón discreto **`Filtros`** con *popover* flotante bajo demanda.
3. **Edición directa en pantalla (WYSIWYG sobre el informe generado):**
   - Hacer clic sobre cualquier ficha/informe generado para editarlo *in situ* con una barra flotante mínima (*Negrita*, *Cursiva*, *Subtítulo*, *Borrar bloque*) antes de enviarlo al Atelier (`#ING`) o exportar el `.md` a R2 + Obsidian.
4. **Columna derecha de evidencia bajo demanda:**
   - Permitir colapsar la columna derecha (`Fuentes` + `Carril 2`) para lectura a pantalla amplia y abrirla automáticamente al hacer clic sobre cualquier referencia `[FUENTE X]`.

---

## 3. Rutas Externas Temporalmente Deshabilitadas en Sidebar Izquierda (Cero `404`)

Mientras se completan las **Etapas 2, 3 y 4** del desacople de talleres:
- **`Imprenta / Revistero`** → Se habilita apuntando a `https://revistero.thegreatpuzzleproject.com` al cerrar **Etapa 2 (Freno 2)**.
- **`TGP Grapher (Grafo)`** → Permanece etiquetado como *"En migración (Etapa 3)"* hasta purgar pestañas duplicadas en `grafo.thegreatpuzzleproject.com`.
- **`Bóveda Obsidian`** → Reemplazado definitivamente como enlace web (que daba `404`) por el botón funcional **`📥 Exportar .md (Obsidian + R2)`** en cada informe y capítulo compilado.
