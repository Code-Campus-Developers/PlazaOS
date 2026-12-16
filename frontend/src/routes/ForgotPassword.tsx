import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AuthShell } from './AuthShell'
import { authService } from '../lib/services/authService'

export function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setError(null)

    try {
      await authService.forgotPassword(email)
      window.setTimeout(() => {
        setSubmitting(false)
        setSubmitted(true)
      }, 300)
    } catch (err) {
      setSubmitting(false)
      setError(err instanceof Error ? err.message : 'Failed to send reset email. Please try again.')
    }
  }

  if (submitted) {
    return (
      <AuthShell plateLabel="PLAZA OS · CHECK YOUR EMAIL">
        <div className="py-2 text-center">
          <h1 className="font-display text-2xl font-bold tracking-tight text-app-ink">Check your email</h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-500">
            If an account exists for that address, we've sent a link to reset the password. It expires in 30 minutes.
          </p>

          <Link to="/login" className="mt-6 inline-block text-[13px] font-medium text-app-blue hover:underline">
            ← Back to sign in
          </Link>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell plateLabel="PLAZA OS · RESET PASSWORD">
      <h1 className="font-display text-2xl font-bold tracking-tight text-app-ink">Reset your password</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-500">Enter your email and we'll send you a link to reset it.</p>

      {error && (
        <p className="mt-4 rounded-md border-2 border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      <form onSubmit={handleSubmit} className="mt-7 space-y-5" noValidate>
        <div>
          <label htmlFor="email" className="mb-2 block font-mono text-[11px] uppercase tracking-[0.14em] text-slate-500">
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-md border-2 border-app-ink/25 bg-app-paper px-4 py-3 text-[15px] text-app-ink outline-none transition-colors placeholder:text-slate-400 focus:border-app-blue focus:ring-2 focus:ring-app-blue/20"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-md border-2 border-app-ink bg-app-blue px-4 py-3.5 text-[15px] font-semibold text-white shadow-button transition-colors hover:bg-app-blue-dark focus:outline-none focus-visible:ring-2 focus-visible:ring-app-blue-light focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? 'Sending…' : 'Send reset link'}
        </button>
      </form>

      <p className="mt-6 border-t border-app-ink/15 pt-5 text-center text-[13px] leading-relaxed text-slate-500">
        <Link to="/login" className="font-medium text-app-blue hover:underline">
          ← Back to sign in
        </Link>
      </p>
    </AuthShell>
  )
}
