import type { ReactNode } from 'react'

interface AuthShellProps {
  plateLabel: string
  plateVariant?: 'default' | 'success'
  children: ReactNode
}

export function AuthShell({ plateLabel, plateVariant = 'default', children }: AuthShellProps) {
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-app-canvas p-6">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.3]"
        style={{
          backgroundImage:
            'linear-gradient(#E2E8F0 1px, transparent 1px), linear-gradient(90deg, #E2E8F0 1px, transparent 1px)',
          backgroundSize: '72px 72px',
        }}
      />

      <div className="relative w-full max-w-[420px]">
        <div
          className={`flex items-center justify-center rounded-t-xl px-4 py-2 font-mono text-[11px] tracking-[0.18em] transition-colors duration-300 ${
            plateVariant === 'success'
              ? 'border-2 border-app-ink bg-app-gold text-app-ink'
              : 'border-2 border-app-ink bg-app-ink text-white/70'
          }`}
        >
          {plateLabel}
        </div>

        <div className="rounded-b-lg border-2 border-t-0 border-app-ink bg-app-paper p-8 shadow-card">
          {children}
        </div>
      </div>
    </div>
  )
}