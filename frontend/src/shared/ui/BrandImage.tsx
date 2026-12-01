import { useState } from 'react'
import { Camera } from 'lucide-react'
import { cn } from '@/shared/lib/cn'

interface BrandImageProps {
  src?: string | null
  alt: string
  /** Texto del placeholder cuando la foto todavía no fue provista por el cliente. */
  placeholder: string
  className?: string
  imgClassName?: string
  priority?: boolean
}

/**
 * Muestra la fotografía si existe; si falta o falla la carga, muestra un placeholder
 * explícitamente identificado (no se inventan fotos del establecimiento ni de personas).
 */
export function BrandImage({ src, alt, placeholder, className, imgClassName, priority }: BrandImageProps) {
  const [failed, setFailed] = useState(false)
  const showImage = Boolean(src) && !failed

  return (
    <div className={cn('relative overflow-hidden bg-graphite', className)}>
      {showImage ? (
        <img
          src={src ?? undefined}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : 'auto'}
          onError={() => setFailed(true)}
          className={cn('size-full object-cover', imgClassName)}
        />
      ) : (
        <div
          role="img"
          aria-label={`${alt} (foto pendiente)`}
          className="grain absolute inset-0 flex flex-col items-center justify-center gap-3 overflow-hidden bg-graphite p-6 text-center"
        >
          <svg className="absolute inset-0 size-full opacity-[0.18]" viewBox="0 0 400 500" preserveAspectRatio="none" aria-hidden>
            <path d="M-20 420 C 80 300, 160 380, 230 250 S 360 120, 440 60" stroke="#FF6900" strokeWidth="2" fill="none" />
            <path d="M-20 470 C 90 350, 170 430, 240 300 S 370 170, 440 110" stroke="#F5F5F0" strokeWidth="1" fill="none" />
          </svg>
          <Camera className="relative size-7 text-energy" aria-hidden />
          <p className="relative font-display text-sm font-semibold uppercase tracking-[0.25em] text-ice/80">Foto pendiente</p>
          <p className="relative max-w-[18rem] text-xs text-muted">{placeholder}</p>
        </div>
      )}
    </div>
  )
}
