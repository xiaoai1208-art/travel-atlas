import { useState } from 'react'
import { KeyRound, LogOut, Save, ShieldCheck, Trash2, UserRound } from 'lucide-react'
import { useNavigate } from 'react-router'
import { Container } from '../components/layout/Container'
import { PageHeader } from '../components/ui/PageHeader'
import { Card, CardTitle } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { TextField } from '../components/ui/Field'
import { useI18n } from '../i18n/I18nProvider'
import { Notice, useErrorText } from '../features/auth/AuthShell'
import { PASSWORD_MIN, useChangePassword, useDeleteAccount, useLogout, useMe, useUpdateProfile } from '../features/auth/queries'

function Profile() {
  const { t } = useI18n()
  const user = useMe().data?.user
  const update = useUpdateProfile()
  const errorText = useErrorText()
  const [name, setName] = useState(user?.name ?? '')
  if (!user) return null
  return (
    <Card className="p-5">
      <CardTitle icon={<UserRound />}>{t('account.profile')}</CardTitle>
      <form
        className="mt-4 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          update.mutate({ name })
        }}
      >
        <TextField label={t('auth.email')} value={user.email} readOnly hint={t('account.emailHint')} />
        <TextField label={t('auth.name')} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} hint={t('auth.nameHint')} />
        {update.isError && <Notice tone="error">{errorText(update.error)}</Notice>}
        {update.isSuccess && <Notice tone="success">{t('account.saved')}</Notice>}
        <div>
          <Button type="submit" loading={update.isPending} disabled={!name.trim() || name.trim() === user.name} icon={<Save className="size-4" />}>
            {t('action.save')}
          </Button>
        </div>
      </form>
      {user.isAdmin && (
        <p className="mt-4 inline-flex items-center gap-1.5 text-[12px] text-ink-soft">
          <ShieldCheck className="size-4 text-sage-500" aria-hidden /> {t('account.admin')}
        </p>
      )}
    </Card>
  )
}

function Password() {
  const { t } = useI18n()
  const change = useChangePassword()
  const errorText = useErrorText()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const short = next.length > 0 && next.length < PASSWORD_MIN
  return (
    <Card className="p-5">
      <CardTitle icon={<KeyRound />}>{t('account.password')}</CardTitle>
      <form
        className="mt-4 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (next.length < PASSWORD_MIN) return
          change.mutate(
            { current, next },
            {
              onSuccess: () => {
                setCurrent('')
                setNext('')
              },
            },
          )
        }}
      >
        <TextField label={t('account.currentPassword')} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        <TextField
          label={t('auth.newPassword')}
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          error={short ? t('auth.err.passwordShort') : undefined}
          hint={t('account.passwordHint', { n: PASSWORD_MIN })}
        />
        {change.isError && <Notice tone="error">{errorText(change.error)}</Notice>}
        {change.isSuccess && <Notice tone="success">{t('account.passwordChanged')}</Notice>}
        <div>
          <Button type="submit" loading={change.isPending} disabled={!current || next.length < PASSWORD_MIN} icon={<KeyRound className="size-4" />}>
            {t('account.changePassword')}
          </Button>
        </div>
      </form>
    </Card>
  )
}

/** Danger zone: delete the account and everything in it, after typing the password. */
function DeleteAccount() {
  const { t } = useI18n()
  const del = useDeleteAccount()
  const errorText = useErrorText()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  return (
    <Card className="border-danger/30 p-5">
      <CardTitle icon={<Trash2 />}>{t('account.delete')}</CardTitle>
      <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">{t('account.deleteBody')}</p>
      {!open ? (
        <div className="mt-4">
          <Button variant="danger" size="sm" icon={<Trash2 className="size-3.5" />} onClick={() => setOpen(true)}>
            {t('account.delete')}
          </Button>
        </div>
      ) : (
        <form
          className="mt-4 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            del.mutate({ password }, { onSuccess: () => navigate('/', { replace: true }) })
          }}
        >
          <TextField label={t('account.deleteConfirm')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          {del.isError && <Notice tone="error">{errorText(del.error)}</Notice>}
          <div className="flex gap-2">
            <Button type="submit" variant="danger" size="sm" loading={del.isPending} disabled={!password} icon={<Trash2 className="size-3.5" />}>
              {t('account.deleteCta')}
            </Button>
            <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(false)}>
              {t('action.cancel')}
            </Button>
          </div>
        </form>
      )}
    </Card>
  )
}

export function AccountPage() {
  const { t } = useI18n()
  const logout = useLogout()
  const navigate = useNavigate()
  return (
    <Container className="pb-16">
      <PageHeader eyebrow={t('account.title')} eyebrowIcon={<UserRound />} title={t('account.title')} description={t('account.description')} />
      <div className="grid max-w-3xl gap-5">
        <Profile />
        <Password />
        <DeleteAccount />
        <div>
          <Button variant="secondary" loading={logout.isPending} onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/', { replace: true }) })} icon={<LogOut className="size-4" />}>
            {t('auth.logout')}
          </Button>
        </div>
      </div>
    </Container>
  )
}
