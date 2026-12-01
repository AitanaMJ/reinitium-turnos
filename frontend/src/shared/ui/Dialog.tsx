import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/shared/lib/cn'
import { floatingJustClosed } from '@/shared/ui/FloatingPanel'

interface DialogProps {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  size?: 'md' | 'lg' | 'xl'
  side?: boolean
  /** En celulares ocupa toda la pantalla (formularios largos). */
  mobileFullScreen?: boolean
}

/**
 * Diálogo accesible basado en <dialog> nativo (foco atrapado, Escape, backdrop).
 *
 * Se ancla arriba (no centrado verticalmente) para que no "salte" cuando cambia la altura de su
 * contenido, y el encabezado y los botones de acción quedan fijos mientras el cuerpo se desplaza.
 */
export function Dialog({ open, onClose, title, description, children, footer, size = 'md', side = false, mobileFullScreen = false }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) el.showModal()
    if (!open && el.open) el.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        // Escape con un calendario/lista abierto cierra sólo ese panel, no el diálogo.
        if (ref.current?.querySelector('[data-floating-open]') || floatingJustClosed()) return
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
      className={cn(
        'm-0 w-full bg-white p-0 text-carbon backdrop:bg-carbon/60 backdrop:backdrop-blur-[2px]',
        side
          ? 'ml-auto h-dvh max-h-dvh max-w-2xl'
          : cn(
              'mx-auto mt-[4dvh] max-h-[92dvh] rounded-sm',
              size === 'md' ? 'max-w-lg' : size === 'lg' ? 'max-w-2xl' : 'max-w-4xl',
              mobileFullScreen && 'max-sm:mt-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-none max-sm:rounded-none',
            ),
      )}
    >
      {open && (
        <div className={cn('flex flex-col', side ? 'h-full' : cn('max-h-[92dvh]', mobileFullScreen && 'max-sm:h-dvh max-sm:max-h-dvh'))}>
          <header className="flex shrink-0 items-start justify-between gap-4 border-b border-neutral-200 px-5 py-4">
            <div className="min-w-0">
              <h2 id={titleId} className="font-display text-2xl font-bold uppercase tracking-wide">
                {title}
              </h2>
              {description && <p className="mt-0.5 text-sm text-ink-soft">{description}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="-mr-2 grid size-10 shrink-0 place-items-center rounded-sm text-neutral-500 hover:bg-neutral-100 hover:text-carbon"
              aria-label="Cerrar"
            >
              <X className="size-5" aria-hidden />
            </button>
          </header>
          <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-5">{children}</div>
          {footer && (
            <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-neutral-200 bg-white px-5 py-4">{footer}</footer>
          )}
        </div>
      )}
    </dialog>
  )
}
