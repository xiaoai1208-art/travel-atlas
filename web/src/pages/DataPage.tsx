import { DatabaseBackup } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { PageHeader } from '../components/ui/PageHeader'
import { LandmarkReview } from '../features/landmarks/LandmarkReview'
import { BackupPanel } from '../features/backup/BackupPanel'
import { useT } from '../i18n/I18nProvider'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/States'
import { AdminOnly } from '../features/auth/RequireAuth'
import { UserAdmin } from '../features/auth/UserAdmin'

export function DataPage() {
  const t = useT()
  return (
    <Container>
      <PageHeader eyebrow={t('nav.data')} eyebrowIcon={<DatabaseBackup />} title={t('nav.data')} description={t('data.description')} />
      {/* Backups hold everyone's data, so only the administrator (the first account) manages them. */}
      <AdminOnly
        fallback={
          <Card>
            <EmptyState icon={<DatabaseBackup />} title={t('data.adminOnly')} description={t('data.adminOnlyBody')} />
          </Card>
        }
      >
        <div className="space-y-5">
          <UserAdmin />
          <BackupPanel />
          <LandmarkReview />
        </div>
      </AdminOnly>
    </Container>
  )
}
