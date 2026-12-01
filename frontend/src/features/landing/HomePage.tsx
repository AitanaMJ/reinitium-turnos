import { Hero } from './components/Hero'
import { Experience } from './components/Experience'
import { HowToBook } from './components/HowToBook'
import { FaqSection } from './components/FaqSection'
import { ContactSection } from './components/ContactSection'
import { ServicesSection } from '@/features/services/components/ServicesSection'
import { usePublicServices } from '@/features/services/api'
import { useDocumentMeta } from '@/shared/hooks/useDocumentMeta'

export default function HomePage() {
  useDocumentMeta(
    'REINITIUM — Recuperación deportiva y masajes en Tafí Viejo',
    'Recuperación deportiva, masajes y bienestar en Tafí Viejo, Tucumán. Elegí tu tratamiento y reservá tu turno online.',
  )
  const { data } = usePublicServices()
  return (
    <>
      <Hero serviceNames={(data ?? []).map((s) => s.name)} />
      <ServicesSection />
      <Experience />
      <HowToBook />
      <FaqSection />
      <ContactSection />
    </>
  )
}
