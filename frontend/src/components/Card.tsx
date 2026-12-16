import type { HTMLAttributes, ReactNode } from 'react'

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode
  className?: string
  header?: ReactNode
  footer?: ReactNode
  padding?: boolean
}

export function Card({ children, className = '', header, footer, padding = true, ...props }: CardProps) {
  return (
    <div
      className={`rounded-lg border-2 border-app-ink bg-app-paper shadow-card ${className}`}
      {...props}
    >
      {header ? (
        <div className={`flex items-center justify-between border-b border-app-ink/15 ${padding ? 'px-5 py-3.5' : 'px-5 py-3.5'}`}>
          {header}
        </div>
      ) : null}
      <div className={padding ? 'p-5' : ''}>{children}</div>
      {footer ? (
        <div className={`border-t border-app-ink/15 ${padding ? 'px-5 py-3.5' : 'px-5 py-3.5'}`}>
          {footer}
        </div>
      ) : null}
    </div>
  )
}