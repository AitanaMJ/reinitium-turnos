import { useEffect } from 'react'

const SUFFIX = 'REINITIUM'

/** Título y descripción por página (SPA). `noindex` para páginas privadas. */
export function useDocumentMeta(title: string, description?: string, noindex = false) {
  useEffect(() => {
    document.title = title.includes(SUFFIX) ? title : `${title} · ${SUFFIX}`
    if (description) {
      document.querySelector('meta[name="description"]')?.setAttribute('content', description)
    }
    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]')
    if (noindex) {
      if (!robots) {
        robots = document.createElement('meta')
        robots.name = 'robots'
        document.head.appendChild(robots)
      }
      robots.content = 'noindex, nofollow'
    } else {
      robots?.remove()
    }
  }, [title, description, noindex])
}
