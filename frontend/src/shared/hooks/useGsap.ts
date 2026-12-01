import { useLayoutEffect, type DependencyList, type RefObject } from 'react'
import { gsap, prefersReducedMotion } from '@/shared/lib/motion'

/**
 * Ejecuta animaciones GSAP dentro de un contexto con limpieza automática.
 * Con `prefers-reduced-motion: reduce` no se ejecuta nada: el contenido queda visible y estático.
 */
export function useGsap(scope: RefObject<HTMLElement | null>, setup: (ctx: gsap.Context) => void, deps: DependencyList = []) {
  useLayoutEffect(() => {
    if (!scope.current || prefersReducedMotion()) return
    const ctx = gsap.context((self) => setup(self), scope.current)
    return () => ctx.revert()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}
