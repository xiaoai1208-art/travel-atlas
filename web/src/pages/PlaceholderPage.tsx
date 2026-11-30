import type { ReactNode } from 'react'
import { Hammer } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { EmptyState } from '../components/ui/States'
import { useT } from '../i18n/I18nProvider'
import type { MessageKey } from '../i18n/zh'

/**
 * Honest stand-in for a page whose module has not been built yet.
 * It has no buttons, so nothing on it pretends to work.
 */
export function PlaceholderPage({ title, description, icon, phase }: { title: MessageKey; description: MessageKey; icon: ReactNode; phase: number }) {
  const t = useT()
  return (
    <Container>
      <PageHeader eyebrow={t(title)} eyebrowIcon={icon} title={t(title)} description={t(description)} />
      <Card>
        <EmptyState icon={<Hammer />} title={t('page.inProgress')} description={t('page.inProgressBody', { phase })} />
      </Card>
    </Container>
  )
}
