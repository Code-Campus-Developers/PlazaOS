import type { ReactNode } from 'react'
import { Text } from '../../../components'

interface PageHeaderProps {
  title: string
  description?: string
  action?: ReactNode
}

export function PageHeader({ title, description, action }: PageHeaderProps) {
  return (
    <div className="mb-7 flex flex-col gap-4 border-b-2 border-app-ink/15 pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="border-l-4 border-app-gold pl-4">
        <Text variant="h1">{title}</Text>
        {description ? (
          <Text variant="body" className="mt-1 text-slate-500">
            {description}
          </Text>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  )
}
