/**
 * Fuente única de verdad para la colección unificada "Fauna Austral & Historia Natural".
 * Agrupa expedientes de fauna provenientes de ensayos-cinematicos, arquetipos-globales
 * y georreferencias sin modificar archivos de contenido Keystatic.
 */
export const FAUNA_SLUGS = [
  'el-aguara-guazu-sudamericano',
  'el-puma-americano',
  'el-condor-andino',
  'el-gato-montes-salvaje-argentino',
  'el-tapir',
  'el-nandu-pampeano',
  'el-tatu-carreta',
  'el-tero',
  'la-perdiz-bonaerense',
  'los-tipos-de-vacas-en-argentina',
  'santuario-de-ballenas-peninsula-de-valdez-patagonia',
] as const;

const FAUNA_SLUG_SET = new Set<string>(FAUNA_SLUGS);

export function normalizeFaunaSlug(slug?: string | null): string {
  if (!slug) return '';
  return String(slug).trim().toLowerCase().replace(/\/index$/, '');
}

export function isFaunaSlug(slug?: string | null): boolean {
  return FAUNA_SLUG_SET.has(normalizeFaunaSlug(slug));
}

export function getFaunaOrder(slug?: string | null): number {
  const idx = FAUNA_SLUGS.indexOf(normalizeFaunaSlug(slug) as (typeof FAUNA_SLUGS)[number]);
  return idx === -1 ? 999 : idx;
}
