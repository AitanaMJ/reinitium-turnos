import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { cn } from '@/shared/lib/cn'

const MARGIN = 8
const GAP = 4

interface FloatingPanelProps {
  open: boolean
  /** Elemento junto al que se ubica el panel (normalmente el campo). */
  anchorRef: RefObject<HTMLElement | null>
  onClose: () => void
  children: ReactNode
  className?: string
  /** Ancho mínimo igual al del campo (listas desplegables). */
  matchWidth?: boolean
  align?: 'start' | 'end'
  id?: string
  role?: string
  'aria-label'?: string
  'aria-labelledby'?: string
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>
  /** Alto máximo del panel en px (además del espacio disponible en pantalla). */
  maxHeight?: number
  /**
   * Se llama UNA vez por apertura, ya posicionado y antes de pintarse: sirve para dejar el
   * contenido desplazado donde corresponde (p. ej. el horario elegido) sin saltos visibles.
   */
  onPlaced?: (panel: HTMLDivElement) => void
}

let lastClosedAt = 0

/**
 * true si un panel flotante se cerró hace instantes. Lo usa <Dialog> para que el mismo Escape que
 * cerró un calendario o una lista no cierre también el modal.
 */
export function floatingJustClosed(withinMs = 150): boolean {
  return performance.now() - lastClosedAt < withinMs
}

type Position = { top: number; left: number; maxHeight: number; minWidth?: number; placement: 'bottom' | 'top' }

/**
 * Panel flotante para calendarios, horarios y listas.
 *
 * - Usa la Popover API (`popover="manual"`) cuando está disponible: el panel se dibuja en la capa
 *   superior del navegador, por encima de los modales <dialog>, y ningún `overflow` ni `transform`
 *   de los contenedores lo recorta.
 * - Se mantiene como descendiente del campo en el DOM, así sigue siendo interactivo dentro de un
 *   modal y conserva el orden de tabulación.
 * - Se reubica arriba si abajo no hay lugar, se limita al ancho de la pantalla y sigue al campo al
 *   hacer scroll o cambiar el tamaño de la ventana.
 * - Cierra al hacer clic afuera. (Escape lo maneja cada componente para devolver el foco.)
 */
export function FloatingPanel({
  open,
  anchorRef,
  onClose,
  children,
  className,
  matchWidth = false,
  align = 'start',
  id,
  role,
  onKeyDown,
  maxHeight,
  onPlaced,
  ...aria
}: FloatingPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<Position | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const onPlacedRef = useRef(onPlaced)
  onPlacedRef.current = onPlaced
  const placedOnce = useRef(false)

  const place = useCallback(() => {
    const anchor = anchorRef.current
    const panel = panelRef.current
    if (!anchor || !panel) return
    const rect = anchor.getBoundingClientRect()
    const vw = document.documentElement.clientWidth || window.innerWidth
    const vh = window.innerHeight
    const width = panel.offsetWidth
    const height = panel.scrollHeight
    const below = vh - rect.bottom - GAP - MARGIN
    const above = rect.top - GAP - MARGIN
    const placement = height <= below || below >= above ? 'bottom' : 'top'
    const available = Math.min(maxHeight ?? Infinity, Math.max(120, placement === 'bottom' ? below : above))
    const shown = Math.min(height, available)
    const top = placement === 'bottom' ? rect.bottom + GAP : rect.top - GAP - shown
    const preferred = align === 'end' ? rect.right - width : rect.left
    const left = Math.min(Math.max(MARGIN, preferred), Math.max(MARGIN, vw - width - MARGIN))
    setPos({ top, left, maxHeight: available, minWidth: matchWidth ? rect.width : undefined, placement })
  }, [anchorRef, align, matchWidth, maxHeight])

  useLayoutEffect(() => {
    if (!open) {
      placedOnce.current = false
      return
    }
    if (pos && !placedOnce.current && panelRef.current) {
      placedOnce.current = true
      onPlacedRef.current?.(panelRef.current)
    }
  }, [open, pos])

  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!open || !panel) return
    if (typeof panel.showPopover === 'function' && !panel.matches(':popover-open')) {
      try {
        panel.showPopover()
      } catch {
        /* navegador sin soporte completo: se usa position: fixed */
      }
    }
    place()
    const onMove = () => place()
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (panelRef.current?.contains(target) || anchorRef.current?.contains(target)) return
      onCloseRef.current()
    }
    // Respaldo: si el foco no está dentro del panel (p. ej. quedó en el botón que lo abrió), Escape
    // igual lo cierra. Los componentes manejan antes su propio Escape y devuelven el foco.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      onCloseRef.current()
    }
    window.addEventListener('scroll', onMove, true)
    window.addEventListener('resize', onMove)
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onMove) : null
    ro?.observe(panel)
    return () => {
      lastClosedAt = performance.now()
      setPos(null) // la próxima apertura se posiciona desde cero
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('resize', onMove)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
      ro?.disconnect()
    }
  }, [open, place, anchorRef])

  if (!open) return null

  const style: CSSProperties = {
    position: 'fixed',
    inset: 'auto',
    margin: 0,
    top: pos?.top ?? 0,
    left: pos?.left ?? 0,
    maxHeight: pos?.maxHeight,
    minWidth: pos?.minWidth,
    // opacity (no visibility): el contenido debe poder recibir foco desde el primer render.
    opacity: pos ? 1 : 0,
  }

  return (
    <div
      ref={panelRef}
      // `manual`: el cierre lo controla el componente (clic afuera, Escape, selección).
      popover="manual"
      id={id}
      role={role}
      data-floating-open=""
      data-placement={pos?.placement}
      onKeyDown={onKeyDown}
      style={style}
      className={cn(
        'z-[1000] overflow-auto rounded-sm border border-neutral-200 bg-white p-0 text-carbon shadow-[0_12px_32px_-12px_rgba(10,10,10,0.35)]',
        className,
      )}
      {...aria}
    >
      {children}
    </div>
  )
}
