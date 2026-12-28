import { StatusBadge } from '../StatusBadge'

const STATS = [
  { label: 'Occupancy', value: '92%', change: '+2.4%' },
  { label: 'Revenue', value: '₦48,250', change: '+12%' },
  { label: 'Tenants', value: '128', change: '+3' },
  { label: 'Maintenance', value: '12', change: '-4' },
]

const PAYMENTS = [
  { tenant: 'Acme Corp', unit: 'A-101', amount: '₦2,400', status: 'success' as const },
  { tenant: 'Globex Inc', unit: 'B-204', amount: '₦1,850', status: 'success' as const },
  { tenant: 'Initech', unit: 'C-310', amount: '₦3,100', status: 'info' as const },
  { tenant: 'Umbrella Co', unit: 'D-102', amount: '₦950', status: 'danger' as const },
]

const SIDEBAR_ITEMS = [
  'Dashboard',
  'Tenants',
  'Payments',
  'Maintenance',
  'Reports',
  'Settings',
]

export function DashboardMockup() {
  return (
    <div className="dashboard-mockup overflow-hidden rounded-lg border-2 border-app-ink bg-app-paper shadow-button">
      <div className="flex items-center justify-between border-b-2 border-app-ink bg-app-paper px-4 py-3">
        <div className="flex items-center gap-2">
          <img src="/PlazaOS%20logo.png" alt="PlazaOS" className="h-8 w-auto" />
        </div>
        <div className="hidden md:flex items-center gap-3">
          <div className="h-8 w-48 rounded-lg bg-slate-100" />
          <div className="h-8 w-8 rounded-full bg-slate-200" />
        </div>
      </div>

      <div className="flex">
        <aside className="hidden w-44 flex-col border-r-2 border-app-ink bg-app-ink p-3 md:flex">
          {SIDEBAR_ITEMS.map((item) => (
            <div
              key={item}
              className={`flex items-center rounded-md px-3 py-2 text-sm ${
                item === 'Dashboard' ? 'bg-app-gold font-semibold text-app-ink' : 'text-white/70 hover:bg-white/10 hover:text-white'
              }`}
            >
              {item}
            </div>
          ))}
        </aside>

        <div className="flex-1 p-4">
          <div className="dashboard-mockup-stats mb-4">
            {STATS.map((stat) => (
              <div key={stat.label} className="min-w-0 rounded-md border-2 border-app-ink bg-app-paper p-3 shadow-card">
                <div className="text-xs font-medium text-app-ink/65">{stat.label}</div>
                <div className="mt-1 break-words font-display text-base font-bold text-app-ink">{stat.value}</div>
                <div className="mt-1 text-xs font-semibold text-success">{stat.change}</div>
              </div>
            ))}
          </div>

          <div className="overflow-hidden rounded-md border-2 border-app-ink bg-app-paper">
            <div className="border-b-2 border-app-ink bg-app-gold/30 px-4 py-3">
              <div className="font-display text-sm font-bold text-app-ink">Recent Payments</div>
            </div>
            <table className="w-full text-left text-sm">
              <thead className="bg-app-canvas">
                <tr>
                  <th className="px-4 py-2 text-xs font-bold uppercase tracking-wide text-app-ink/70">Tenant</th>
                  <th className="px-4 py-2 text-xs font-bold uppercase tracking-wide text-app-ink/70">Unit</th>
                  <th className="px-4 py-2 text-xs font-bold uppercase tracking-wide text-app-ink/70">Status</th>
                  <th className="px-4 py-2 text-right text-xs font-bold uppercase tracking-wide text-app-ink/70">Amount</th>
                </tr>
              </thead>
              <tbody>
                {PAYMENTS.map((row) => (
                  <tr key={row.tenant} className="border-t border-app-ink/10">
                    <td className="px-4 py-2.5 text-app-ink">{row.tenant}</td>
                    <td className="px-4 py-2.5 text-app-ink/70">{row.unit}</td>
                    <td className="px-4 py-2.5">
                      <StatusBadge variant={row.status} label={row.status.charAt(0).toUpperCase() + row.status.slice(1)} />
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-app-ink">{row.amount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
