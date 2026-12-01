/**
 * Rutas de las fotografías del sitio. Para usar las fotos reales del cliente, copialas en
 * `public/images/` con estos nombres (ver public/images/README.md). Si un archivo no existe,
 * se muestra un placeholder identificado como "Foto pendiente".
 */
export const SITE_IMAGES = {
  hero: '/images/hero.jpg',
  experience1: '/images/experiencia-1.jpg',
  experience2: '/images/experiencia-2.jpg',
  space: '/images/espacio.jpg',
} as const

/** Logo: `public/brand/logo.svg` si existe; el del panel (settings.logo_url) tiene prioridad. */
export const LOGO_FILE = '/brand/logo.svg'
