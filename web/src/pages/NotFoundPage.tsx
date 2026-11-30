import { MapPinOff } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { Card } from '../components/ui/Card'
import { ButtonLink } from '../components/ui/Button'
import { EmptyState } from '../components/ui/States'
import { useT } from '../i18n/I18nProvider'

export function NotFoundPage() {
  const t = useT()
  return (
    <Container className="pt-14">
      <Card>
        <EmptyState
          icon={<MapPinOff />}
          title={t('page.notFound')}
          description={t('page.notFoundBody')}
          action={<ButtonLink to="/">{t('page.backHome')}</ButtonLink>}
        />
      </Card>
    </Container>
  )
}
