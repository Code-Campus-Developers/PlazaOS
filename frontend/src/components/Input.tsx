import { useId, type InputHTMLAttributes, type ReactNode } from 'react'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  error?: string
  helperText?: string
  action?: ReactNode
}

export function Input({ label, error, helperText, className = '', id, action, ...props }: InputProps) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const describedBy = error ? `${inputId}-error` : helperText ? `${inputId}-helper` : undefined

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-[13px] font-semibold text-app-ink">
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`min-h-[44px] w-full rounded-md border-2 bg-app-paper px-3 text-[15px] text-app-ink placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-app-blue-light ${
            error ? 'border-danger' : 'border-app-ink/25'
          } ${action ? 'pr-10' : ''} ${className}`}
          {...props}
        />
        {action ? <div className="absolute inset-y-0 right-0 flex items-center pr-3">{action}</div> : null}
      </div>
      {error ? (
        <span id={`${inputId}-error`} className="text-xs font-medium text-danger">
          {error}
        </span>
      ) : helperText ? (
        <span id={`${inputId}-helper`} className="text-xs text-slate-500">
          {helperText}
        </span>
      ) : null}
    </div>
  )
}
