import { DatabaseBackup } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { PageHeader } from '../components/ui/PageHeader'
import { LandmarkReview } from '../features/landmarks/LandmarkReview'
import { BackupPanel } from '../features/backup/BackupPanel'
import { useT } from '../i18n/I18nProvider'

export function DataPage() {
  const t = useT()
  return (
    <Container>
      <PageHeader eyebrow={t('nav.data')} eyebrowIcon={<DatabaseBackup />} title={t('nav.data')} description={t('data.description')} />
      <div className="space-y-5">
        <BackupPanel />
        <LandmarkReview />
      </div>
    </Container>
  )
}
