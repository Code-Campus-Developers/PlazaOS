import type { ButtonHTMLAttributes } from 'react'
import { Loader2, type LucideIcon } from 'lucide-react'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: 'sm' | 'md' | 'lg'
  leftIcon?: LucideIcon
  rightIcon?: LucideIcon
  loading?: boolean
}

const baseClasses =
  'inline-flex items-center justify-center gap-2 rounded-md border-2 border-transparent font-semibold text-[15px] leading-none transition-all duration-150 ease-out disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-blue-light focus-visible:ring-offset-2'

const sizeClasses: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'min-h-[36px] px-3 text-[13px]',
  md: 'min-h-[44px] px-4 text-[15px]',
  lg: 'min-h-[52px] px-6 text-[16px]',
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'border-app-ink bg-app-blue text-white shadow-button hover:bg-app-blue-dark hover:shadow-none active:translate-x-[2px] active:translate-y-[2px]',
  secondary: 'border-app-ink bg-app-paper text-app-ink shadow-card hover:bg-app-gold active:translate-x-[2px] active:translate-y-[2px] active:shadow-none',
  ghost: 'text-app-ink hover:bg-app-blue/10 active:scale-[0.98]',
  destructive: 'border-danger/30 bg-app-paper text-danger hover:bg-danger/5 active:scale-[0.98]',
}

export function Button({
  variant = 'primary',
  size = 'md',
  leftIcon: LeftIcon,
  rightIcon: RightIcon,
  loading = false,
  className = '',
  children,
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      className={`${baseClasses} ${sizeClasses[size]} ${variantClasses[variant]} ${className}`}
      {...props}
      disabled={loading || disabled}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : LeftIcon ? (
        <LeftIcon className="h-4 w-4" />
      ) : null}
      {children}
      {RightIcon && !loading ? <RightIcon className="h-4 w-4" /> : null}
    </button>
  )
}
