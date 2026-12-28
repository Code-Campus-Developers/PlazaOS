import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Card, Text } from '../../components'
import { api } from '../../lib/api'
import { formatNaira } from '../../lib/formatNaira'
import { PageHeader } from './components/PageHeader'

type PaymentStatus = 'paid' | 'pending' | 'failed' | 'refunded'

interface AdminReport {
  period: { from: string; to: string }
  units: { total: number; occupied: number; vacant: number }
  tenants: { total: number; active: number }
  payments: Record<PaymentStatus, { count: number; amount: number }>
  maintenance: { open: number; inProgress: number; resolved: number }
  outstandingRent: number
}

function dateInputValue(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function downloadCsv(report: AdminReport) {
  const rows = [
    ['Metric', 'Value'],
    ['Period', `${report.period.from} to ${report.period.to}`],
    ['Total units', String(report.units.total)],
    ['Occupied units', String(report.units.occupied)],
    ['Vacant units', String(report.units.vacant)],
    ['Total tenants', String(report.tenants.total)],
    ['Active tenants', String(report.tenants.active)],
    ['Payments collected', String(report.payments.paid.amount)],
    ['Paid transactions', String(report.payments.paid.count)],
    ['Pending payments', String(report.payments.pending.amount)],
    ['Failed payments', String(report.payments.failed.amount)],
    ['Refunded payments', String(report.payments.refunded.amount)],
    ['Outstanding rent', String(report.outstandingRent)],
    ['Open maintenance', String(report.maintenance.open)],
    ['In-progress maintenance', String(report.maintenance.inProgress)],
    ['Resolved maintenance', String(report.maintenance.resolved)],
  ]
  const csv = rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `plazaos-report-${report.period.from}-to-${report.period.to}.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <Card>
      <Text variant="caption" className="text-slate-500">{label}</Text>
      <Text variant="h2" className="mt-2">{value}</Text>
    </Card>
  )
}

export function Reports() {
  const [to] = useState(() => dateInputValue(new Date()))
  const [from, setFrom] = useState(() => {
    const date = new Date()
    date.setDate(date.getDate() - 29)
    return dateInputValue(date)
  })
  const [endDate, setEndDate] = useState(to)
  const isValidRange = from <= endDate
  const report = useQuery({
    queryKey: ['admin-reports', from, endDate],
    queryFn: () => api.get<AdminReport>(`/admin/reports?from=${encodeURIComponent(from)}&to=${encodeURIComponent(endDate)}`),
    enabled: isValidRange,
  })
  const occupancyRate = useMemo(() => {
    const total = report.data?.units.total ?? 0
    return total ? `${Math.round(((report.data?.units.occupied ?? 0) / total) * 100)}%` : '0%'
  }, [report.data?.units])

  return (
    <div>
      <PageHeader title="Reports & Analytics" />
      <Card className="mb-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-wrap gap-4">
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              From
              <input
                type="date"
                value={from}
                max={endDate}
                onChange={(event) => setFrom(event.target.value)}
                className="min-h-11 rounded-md border border-slate-300 bg-white px-3"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              To
              <input
                type="date"
                value={endDate}
                min={from}
                onChange={(event) => setEndDate(event.target.value)}
                className="min-h-11 rounded-md border border-slate-300 bg-white px-3"
              />
            </label>
          </div>
          <Button
            variant="secondary"
            disabled={!report.data}
            onClick={() => report.data && downloadCsv(report.data)}
          >
            Download CSV
          </Button>
        </div>
      </Card>

      {!isValidRange ? <Text variant="body" className="mb-4 text-danger">Choose a valid date range.</Text> : null}
      {report.isError ? (
        <div className="mb-4 flex items-center justify-between">
          <Text variant="body" className="text-danger">Unable to load reports.</Text>
          <Button variant="secondary" onClick={() => void report.refetch()}>Retry</Button>
        </div>
      ) : null}
      {report.isLoading ? <Text variant="body" className="mb-4">Loading report…</Text> : null}

      {report.data ? (
        <div className="space-y-6">
          <section aria-label="Plaza overview">
            <Text variant="h3" className="mb-3">Plaza overview</Text>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Metric label="Total units" value={report.data.units.total} />
              <Metric label="Occupied units" value={report.data.units.occupied} />
              <Metric label="Vacant units" value={report.data.units.vacant} />
              <Metric label="Occupancy rate" value={occupancyRate} />
              <Metric label="Active tenants" value={report.data.tenants.active} />
              <Metric label="Outstanding rent" value={formatNaira(report.data.outstandingRent)} />
            </div>
          </section>

          <section aria-label="Payments for selected period">
            <Text variant="h3" className="mb-3">Payments · {from} to {endDate}</Text>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {(['paid', 'pending', 'failed', 'refunded'] as const).map((status) => (
                <Metric
                  key={status}
                  label={`${status[0].toUpperCase()}${status.slice(1)} (${report.data.payments[status].count})`}
                  value={formatNaira(report.data.payments[status].amount)}
                />
              ))}
            </div>
          </section>

          <section aria-label="Maintenance for selected period">
            <Text variant="h3" className="mb-3">Maintenance · {from} to {endDate}</Text>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Metric label="Open" value={report.data.maintenance.open} />
              <Metric label="In progress" value={report.data.maintenance.inProgress} />
              <Metric label="Resolved" value={report.data.maintenance.resolved} />
            </div>
          </section>
        </div>
      ) : null}
    </div>
  )
}
