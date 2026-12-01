import { useState } from 'react'
import { cn } from '@/shared/lib/cn'
import { LOGO_FILE } from '@/shared/config/assets'

/**
 * Logo de REINITIUM. Usa (en orden): logo cargado en el panel → public/brand/logo.svg →
 * wordmark tipográfico provisorio. Reemplazable sin tocar código.
 */
export function Logo({ src, className, tone = 'light' }: { src?: string | null; className?: string; tone?: 'light' | 'dark' }) {
  const [candidates, setCandidates] = useState(() => [src, LOGO_FILE].filter((s): s is string => Boolean(s)))
  const current = candidates[0]

  if (current) {
    return (
      <img
        src={current}
        alt="REINITIUM"
        className={cn('h-8 w-auto', className)}
        onError={() => setCandidates((c) => c.slice(1))}
      />
    )
  }
  return (
    <span
      className={cn(
        'inline-flex items-end gap-1 font-display text-[1.7rem] leading-none font-extrabold tracking-[0.06em]',
        tone === 'light' ? 'text-ice' : 'text-carbon',
        className,
      )}
    >
      REINITIUM
      <span className="mb-[0.2rem] inline-block h-[0.32rem] w-4 bg-energy" aria-hidden />
    </span>
  )
}
