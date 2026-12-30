import { useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { Button, Card, StatusBadge, Table, Text } from '../../components'
import type { TableColumn } from '../../components'
import { useProfile } from '../../hooks/useProfile'
import { usePayments } from '../../hooks/usePayments'
import { useMaintenance } from '../../hooks/useMaintenance'
import { useAnnouncements } from '../../hooks/useAnnouncements'
import { useNotifications } from '../../hooks/useNotifications'
import { useRentCharges } from '../../hooks/useRentCharges'
import { paymentService, type Payment } from '../../lib/services/paymentService'
import type { MaintenanceRequest } from '../../lib/services/maintenanceService'
import { getRentChargeSummary } from '../../lib/services/rentChargeService'
import { formatNaira } from '../../lib/formatNaira'

const paymentColumns: TableColumn<Payment>[] = [
  { key: 'date', header: 'Date' },
  { key: 'amount', header: 'Amount' },
]

const maintenanceColumns: TableColumn<MaintenanceRequest>[] = [
  { key: 'title', header: 'Title' },
  { key: 'status', header: 'Status' },
]

export function TenantHome() {
  const navigate = useNavigate()
  const [downloadingHistory, setDownloadingHistory] = useState(false)
  const [downloadError, setDownloadError] = useState(false)
  const { data: profile } = useProfile()
  const payments = usePayments()
  const maintenance = useMaintenance()
  const announcements = useAnnouncements()
  const notifications = useNotifications()
  const rentCharges = useRentCharges()

  const recentPayments = payments.data?.data.slice(0, 3) ?? []
  const recentMaintenance = maintenance.data?.data.slice(0, 3) ?? []
  const latestAnnouncements = announcements.data?.data.slice(0, 3) ?? []
  const notificationsList = notifications.data ?? []

  // Next due date and balance are derived from pending/failed payments —
  // there's no dedicated "next due"/"balance" API field yet.
  const rentSummary = getRentChargeSummary(rentCharges.data?.data ?? [])

  async function downloadPaymentHistory() {
    setDownloadingHistory(true)
    setDownloadError(false)
    try {
      await paymentService.downloadHistory()
    } catch {
      setDownloadError(true)
    } finally {
      setDownloadingHistory(false)
    }
  }

  return (
    <div className="page-container !pt-2 dashboard-font-plus-two">
      <div className="mb-7 flex flex-col gap-4 border-b-2 border-app-ink/15 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="border-l-4 border-app-gold pl-4">
          <Text variant="h1">Welcome back, {profile?.name ?? 'Tenant'}</Text>
          <Text variant="body" className="mt-1 text-slate-500">
            {profile?.unit} · Lease: {profile?.leaseStart ?? '—'} to {profile?.leaseEnd ?? '—'}
          </Text>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => navigate('/tenant/payments')}>Pay Rent</Button>
          <Button variant="secondary" onClick={() => navigate('/tenant/maintenance/new')}>
            Submit Maintenance
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:auto-rows-fr xl:grid-cols-3">
        <Card padding={false} className="stat-card stat-primary h-full">
          <Text variant="caption" className="text-slate-500">
            Rent Summary
          </Text>
          <div className="mt-3 flex flex-col gap-2">
            {rentCharges.isError ? (
              <div className="flex items-center justify-between">
                <Text variant="bodySmall" className="text-danger">Failed to load rent summary.</Text>
                <Button variant="secondary" onClick={() => rentCharges.refetch()}>Retry</Button>
              </div>
            ) : null}
            <div className="flex items-center justify-between">
              <Text variant="body">Yearly rent</Text>
              <Text variant="body" className="font-semibold text-slate-900">
                {profile?.monthlyRent != null ? formatNaira(profile.monthlyRent) : '—'}
              </Text>
            </div>
            <div className="flex items-center justify-between">
              <Text variant="body">Next due</Text>
              <Text variant="body" className="font-semibold text-slate-900">
                {formatDueCharge(rentSummary.nextDue?.dueDate)}
              </Text>
            </div>
            <div className="flex items-center justify-between">
              <Text variant="body">Balance</Text>
              <Text variant="body" className="font-semibold text-danger">
                {formatNaira(rentSummary.balance)}
              </Text>
            </div>
            <div className="mt-2 grid grid-cols-4 gap-1 border-t border-slate-100 pt-3">
              <div className="min-w-0">
                <Text variant="caption" className="block whitespace-nowrap text-[11px]">Paid</Text>
                <Text variant="h3" className="text-success">{payments.data?.statusCounts.paid ?? (payments.isLoading ? '…' : '—')}</Text>
              </div>
              <div className="min-w-0">
                <Text variant="caption" className="block whitespace-nowrap text-[11px]">Pending</Text>
                <Text variant="h3" className="text-warning">{payments.data?.statusCounts.pending ?? (payments.isLoading ? '…' : '—')}</Text>
              </div>
              <div className="min-w-0">
                <Text variant="caption" className="block whitespace-nowrap text-[11px]">Failed</Text>
                <Text variant="h3" className="text-danger">{payments.data?.statusCounts.failed ?? (payments.isLoading ? '…' : '—')}</Text>
              </div>
              <div className="min-w-0">
                <Text variant="caption" className="block whitespace-nowrap text-[11px]">Refunded</Text>
                <Text variant="h3" className="text-slate-600">{payments.data?.statusCounts.refunded ?? (payments.isLoading ? '…' : '—')}</Text>
              </div>
            </div>
          </div>
        </Card>

        <Card className="h-full">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Text variant="h3">Payment history</Text>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => navigate('/tenant/payments')}>View all</Button>
              <Button
                variant="secondary"
                size="sm"
                loading={downloadingHistory}
                disabled={downloadingHistory}
                onClick={() => void downloadPaymentHistory()}
              >
                {downloadingHistory ? 'Preparing…' : 'Download CSV'}
              </Button>
            </div>
          </div>
          {downloadError ? <Text variant="bodySmall" className="mt-2 text-danger">Unable to download history. Please try again.</Text> : null}
          <div className="mt-3">
            {payments.isError ? (
              <div className="flex items-center justify-between">
                <Text variant="bodySmall" className="text-danger">Failed to load recent payments.</Text>
                <Button variant="secondary" onClick={() => payments.refetch()}>Retry</Button>
              </div>
            ) : (
              <Table
                columns={paymentColumns}
                data={recentPayments}
                getRowKey={(r) => r.id}
              />
            )}
          </div>
        </Card>

        <Card className="h-full">
          <Text variant="h3">Recent maintenance</Text>
          <div className="mt-3">
            {maintenance.isError ? (
              <div className="flex items-center justify-between">
                <Text variant="bodySmall" className="text-danger">Failed to load maintenance.</Text>
                <Button variant="secondary" onClick={() => maintenance.refetch()}>Retry</Button>
              </div>
            ) : (
              <Table
                columns={maintenanceColumns}
                data={recentMaintenance}
                getRowKey={(r) => r.id}
              />
            )}
          </div>
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card className="h-full">
          <Text variant="h3">Announcements</Text>
          <div className="mt-3 space-y-3">
            {announcements.isError ? (
              <div className="flex items-center justify-between">
                <Text variant="bodySmall" className="text-danger">Failed to load announcements.</Text>
                <Button variant="secondary" onClick={() => announcements.refetch()}>Retry</Button>
              </div>
            ) : (
              latestAnnouncements.map((a) => (
                <div key={a.id} className="flex flex-col gap-3 rounded-lg border border-slate-100 p-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <Text variant="h3" className="truncate">{a.title}</Text>
                    <Text variant="bodySmall" className="mt-1 text-slate-500">
                      {a.body}
                    </Text>
                  </div>
                  {a.important ? <StatusBadge variant="warning" label="Important" dot /> : null}
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="h-full">
          <Text variant="h3">Notifications</Text>
          <div className="mt-3 space-y-3">
            {notificationsList.slice(0, 5).map((n) => (
              <div key={n.id} className={`flex flex-col gap-2 rounded-lg border border-slate-100 p-3 sm:flex-row sm:items-center sm:justify-between ${n.read ? 'opacity-60' : ''}`}>
                <div className="min-w-0">
                  <Text variant="body" className="truncate">{n.title}</Text>
                  <Text variant="bodySmall" className="text-slate-500">{n.date}</Text>
                </div>
                <div className="text-xs text-slate-500">{n.type}</div>
              </div>
            ))}
            {notificationsList.length === 0 ? (
              <Text variant="bodySmall" className="text-slate-500">No notifications</Text>
            ) : null}
          </div>
        </Card>
      </div>
    </div>
  )
}

function formatDueCharge(dueDate: string | undefined): string {
  if (!dueDate) return '—'
  return new Date(`${dueDate}T00:00:00`).toLocaleDateString()
}
