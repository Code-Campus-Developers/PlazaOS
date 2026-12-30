import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { ChevronDown, KeyRound } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { Button, Card, Input, Text } from '../../components'
import { useChangePassword } from '../../hooks/useChangePassword'
import { useProfile } from '../../hooks/useProfile'
import { MIN_PASSWORD_LENGTH, validatePassword } from '../../lib/passwordPolicy'

type FormValues = {
  name: string
  phone?: string
}

type PasswordFormValues = {
  currentPassword: string
  newPassword: string
  confirmPassword: string
}

export function Profile() {
  const { data: profile, isLoading, isError, refetch, update, uploadAvatar } = useProfile()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const changePassword = useChangePassword()
  const { register, handleSubmit, setValue, formState } = useForm<FormValues>({
    defaultValues: { name: '', phone: '' },
  })
  const passwordForm = useForm<PasswordFormValues>({
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  })
  const newPassword = passwordForm.watch('newPassword')
  const [showCurrentPassword, setShowCurrentPassword] = useState(false)
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)

  useEffect(() => {
    if (profile) {
      setValue('name', profile.name)
      setValue('phone', profile.phone ?? '')
    }
  }, [profile, setValue])

  async function onSubmit(values: FormValues) {
    try {
      await update.mutateAsync(values)
    } catch (err) {
      console.error(err)
    }
  }

  async function onPasswordSubmit(values: PasswordFormValues) {
    try {
      await changePassword.mutateAsync({ currentPassword: values.currentPassword, newPassword: values.newPassword })
      passwordForm.reset()
    } catch {
      // The mutation state supplies feedback without exposing sensitive details.
    }
  }

  function onPhotoSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (file) uploadAvatar.mutate(file)
  }

  return (
    <div className="mx-auto w-full max-w-7xl">
      <div className="mb-6 flex border-b-2 border-app-ink/15 pb-5">
        <Text variant="h1" className="border-l-4 border-app-gold pl-4">Profile</Text>
      </div>

      <Card className="max-w-lg">
        {isLoading ? (
          <Text variant="body">Loading your profile…</Text>
        ) : isError ? (
          <div className="flex flex-col gap-3">
            <Text variant="bodySmall" className="text-danger">Unable to load profile.</Text>
            <Button variant="secondary" onClick={() => refetch()}>Retry</Button>
          </div>
        ) : (
          <>
            <h2 className="mb-4 text-xl font-semibold text-app-ink">Profile Information</h2>
            <div className="mb-4 flex flex-col items-center border-b border-app-ink/10 pb-4 text-center">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-app-ink bg-app-gold text-lg font-bold text-app-ink">
                {profile?.profileImageUrl ? (
                  <img src={profile.profileImageUrl} alt="Profile" className="h-full w-full object-cover" />
                ) : (
                  profile?.name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()
                )}
              </div>
              <div className="min-w-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={onPhotoSelected}
                />
                <div className="mt-2 flex flex-col items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    loading={uploadAvatar.isPending}
                    disabled={uploadAvatar.isPending}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {uploadAvatar.isPending ? 'Uploading…' : 'Click to change photo'}
                  </Button>
                </div>
                {uploadAvatar.isError ? (
                  <Text variant="bodySmall" className="mt-2 text-danger">
                    {uploadAvatar.error instanceof Error ? uploadAvatar.error.message : 'Unable to upload profile photo.'}
                  </Text>
                ) : null}
              </div>
            </div>

            {profile?.role === 'tenant' ? (
              <div className="mb-4 grid grid-cols-1 gap-2 rounded-md bg-slate-50 p-3 sm:grid-cols-2">
                <div>
                  <Text variant="caption" className="text-slate-500">Assigned unit</Text>
                  <Text variant="body">{profile.unit ?? '—'}</Text>
                </div>
                <div>
                  <Text variant="caption" className="text-slate-500">Lease</Text>
                  <Text variant="body">{profile.leaseStart ?? '—'} to {profile.leaseEnd ?? '—'}</Text>
                </div>
                <div>
                  <Text variant="caption" className="text-slate-500">Billing frequency</Text>
                  <Text variant="body">{profile.billingFrequency === 'quarterly' ? 'Quarterly' : 'Annual'}</Text>
                </div>
              </div>
            ) : null}

            <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3">
            <Input label="Full Name" {...register('name', { required: true })} disabled={formState.isSubmitting} />
            <Input label="Email" value={profile?.email ?? ''} disabled helperText="Email can only be changed by an admin." />
            <Input label="Phone" {...register('phone')} disabled={formState.isSubmitting} />
            <div className="flex flex-col gap-2">
              {update.error ? (
                <Text variant="bodySmall" className="text-danger">Unable to save profile. Please try again.</Text>
              ) : update.isSuccess ? (
                <Text variant="bodySmall" className="text-success">Profile updated.</Text>
              ) : null}
              <Button type="submit" loading={formState.isSubmitting || update.isPending} className="w-full">
                {update.isPending ? 'Saving…' : 'Save Changes'}
              </Button>
            </div>
            </form>
            <details className="group mt-4 border-t border-app-ink/15 pt-3">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-base font-semibold text-app-ink">
              <span className="flex items-center gap-2"><KeyRound size={18} aria-hidden="true" />Change Password</span>
              <ChevronDown size={18} aria-hidden="true" className="transition-transform group-open:rotate-180" />
            </summary>
            <Text variant="bodySmall" className="mt-1 text-slate-500">Use at least {MIN_PASSWORD_LENGTH} characters with uppercase, lowercase, a number, and a symbol.</Text>
            <form onSubmit={passwordForm.handleSubmit(onPasswordSubmit)} className="mt-4 flex flex-col gap-4">
               <Input
                 label="Current password"
                 type={showCurrentPassword ? 'text' : 'password'}
                 autoComplete="current-password"
                 disabled={changePassword.isPending}
                 error={passwordForm.formState.errors.currentPassword?.message}
                 action={
                   <button
                     type="button"
                     onClick={() => setShowCurrentPassword((prev) => !prev)}
                     aria-label={showCurrentPassword ? 'Hide password' : 'Show password'}
                     className="flex h-full w-10 items-center justify-center text-slate-500 hover:text-slate-700"
                   >
                     {showCurrentPassword ? (
                       <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                         <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                         <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                         <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                         <line x1="2" x2="22" y1="2" y2="22" />
                       </svg>
                     ) : (
                       <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                         <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                         <circle cx="12" cy="12" r="3" />
                       </svg>
                     )}
                   </button>
                 }
                 {...passwordForm.register('currentPassword', { required: 'Your current password is required.' })}
               />
               <Input
                 label="New password"
                 type={showNewPassword ? 'text' : 'password'}
                 autoComplete="new-password"
                 disabled={changePassword.isPending}
                 error={passwordForm.formState.errors.newPassword?.message}
                 action={
                   <button
                     type="button"
                     onClick={() => setShowNewPassword((prev) => !prev)}
                     aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                     className="flex h-full w-10 items-center justify-center text-slate-500 hover:text-slate-700"
                   >
                     {showNewPassword ? (
                       <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                         <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                         <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                         <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                         <line x1="2" x2="22" y1="2" y2="22" />
                       </svg>
                     ) : (
                       <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                         <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                         <circle cx="12" cy="12" r="3" />
                       </svg>
                     )}
                   </button>
                 }
                 {...passwordForm.register('newPassword', {
                   required: 'A new password is required.',
                   validate: (value) => validatePassword(value) ?? true,
                 })}
               />
               <Input
                 label="Confirm new password"
                 type={showConfirmPassword ? 'text' : 'password'}
                 autoComplete="new-password"
                 disabled={changePassword.isPending}
                 error={passwordForm.formState.errors.confirmPassword?.message}
                 action={
                   <button
                     type="button"
                     onClick={() => setShowConfirmPassword((prev) => !prev)}
                     aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                     className="flex h-full w-10 items-center justify-center text-slate-500 hover:text-slate-700"
                   >
                     {showConfirmPassword ? (
                       <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                         <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                         <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                         <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                         <line x1="2" x2="22" y1="2" y2="22" />
                       </svg>
                     ) : (
                       <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                         <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                         <circle cx="12" cy="12" r="3" />
                       </svg>
                     )}
                   </button>
                 }
                 {...passwordForm.register('confirmPassword', {
                   required: 'Please confirm your new password.',
                   validate: (value) => value === newPassword || 'Passwords do not match.',
                 })}
               />
              {changePassword.isError ? <Text variant="bodySmall" className="text-danger">Unable to change password. Please try again.</Text> : null}
              {changePassword.isSuccess ? <Text variant="bodySmall" className="text-success">Password changed.</Text> : null}
              <div className="flex justify-end">
                 <Button type="submit" loading={changePassword.isPending}>
                  {changePassword.isPending ? 'Changing password…' : 'Change password'}
                </Button>
              </div>
            </form>
            </details>
          </>
        )}
      </Card>
    </div>
  )
}
