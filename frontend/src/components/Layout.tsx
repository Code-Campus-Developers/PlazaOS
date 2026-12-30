import {
  Bell,
  Building2,
  CalendarDays,
  CreditCard,
  ChartNoAxesCombined,
  Home,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  User,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useProfile } from '../hooks/useProfile'
import { useNotifications } from '../hooks/useNotifications'
import { useAdminNotifications } from '../hooks/useAdminNotifications'
import { useAuth } from '../context/useAuth'
import type { Role } from '../context/AuthContext'

interface NavItem {
  label: string
  to: string
  icon: LucideIcon
  /** Only the tenant "Home" item needs exact matching — everything else should stay
   * active for its own sub-routes (e.g. /admin/units/:unitId keeps "Units" highlighted). */
  end?: boolean
}

const NAV_ITEMS: Record<Role, NavItem[]> = {
  admin: [
    { label: 'Dashboard', to: '/admin/dashboard', icon: LayoutDashboard },
    { label: 'Units', to: '/admin/units', icon: Building2 },
    { label: 'Tenants', to: '/admin/tenants', icon: Users },
    { label: 'Payments', to: '/admin/payments', icon: CreditCard },
    { label: 'Reports', to: '/admin/reports', icon: ChartNoAxesCombined },
    { label: 'Maintenance', to: '/admin/maintenance', icon: Wrench },
    { label: 'Announcements', to: '/admin/announcements', icon: Megaphone },
    { label: 'Reminders', to: '/admin/reminders', icon: Bell },
    { label: 'Calendar', to: '/admin/calendar', icon: CalendarDays },
    { label: 'Profile', to: '/admin/profile', icon: User },
  ],
  tenant: [
    { label: 'Home', to: '/tenant', icon: Home, end: true },
    { label: 'Payments', to: '/tenant/payments', icon: CreditCard },
    { label: 'Maintenance', to: '/tenant/maintenance', icon: Wrench },
    { label: 'Announcements', to: '/tenant/announcements', icon: Megaphone },
    { label: 'Calendar', to: '/tenant/calendar', icon: CalendarDays },
    { label: 'Profile', to: '/tenant/profile', icon: User },
  ],
}

interface SidebarContentProps {
  navItems: NavItem[]
  onLogout: () => void
  onNavigate?: () => void
  onClose?: () => void
}

function SidebarContent({ navItems, onLogout, onNavigate, onClose }: SidebarContentProps) {
  return (
    <div className="flex h-full w-full flex-col border-r-2 border-app-ink bg-app-ink">
      <div className="flex items-center justify-between px-5 py-5">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center border-2 border-app-ink bg-app-gold text-app-ink shadow-nav">
            <Building2 aria-hidden="true" size={21} strokeWidth={2.5} />
          </span>
          <span className="font-display text-lg font-bold tracking-wide text-white">Plaza OS</span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="flex h-9 w-9 items-center justify-center border border-white/20 text-white/70 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-gold md:hidden"
          >
            <X aria-hidden="true" size={18} />
          </button>
        )}
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <div className="flex flex-col gap-1.5">
          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `flex min-h-[48px] items-center gap-3 rounded-md border-2 px-3 text-[15px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-gold focus-visible:ring-offset-2 focus-visible:ring-offset-app-ink ${
                    isActive
                      ? 'border-app-ink bg-app-gold text-app-ink shadow-nav'
                      : 'border-transparent text-white/70 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon aria-hidden="true" size={18} className={isActive ? 'text-app-ink' : 'text-white/60'} />
                    <span className={isActive ? 'font-semibold' : 'font-medium'}>{item.label}</span>
                  </>
                )}
              </NavLink>
            )
          })}
        </div>
      </nav>

      <div className="border-t border-white/15 p-3">
        <button
          type="button"
          onClick={onLogout}
          className="flex min-h-[44px] w-full items-center gap-2 rounded-md px-2 py-2 text-[14px] font-medium text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-gold"
        >
          <LogOut aria-hidden="true" size={16} />
          Log out
        </button>
      </div>
    </div>
  )
}

function initialsFor(name: string | undefined): string {
  return (name ?? '?')
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

/** One shell for both roles — sidebar links and identity swap based on AuthContext's role. */
export function Layout() {
  const { pathname } = useLocation()
  const keepFullPageWidth = pathname === '/admin/dashboard' || pathname === '/tenant/dashboard'
  const { role, user, logout } = useAuth()
  const { data: profile } = useProfile()
  const tenantNotifications = useNotifications(role === 'tenant')
  const adminNotifications = useAdminNotifications(role === 'admin')
  const navItems = role ? NAV_ITEMS[role] : []
  const notificationsPath = role === 'admin' ? '/admin/notifications' : '/tenant/notifications'
  const profilePath = role === 'admin' ? '/admin/profile' : '/tenant/profile'
  const displayName = profile?.name ?? user?.name
  const unreadNotifications = role === 'tenant'
    ? tenantNotifications.data?.filter((notification) => !notification.read).length ?? 0
    : role === 'admin'
      ? adminNotifications.data?.filter((notification) => !notification.read).length ?? 0
      : 0
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false)

  useEffect(() => {
    if (!isMobileNavOpen) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setIsMobileNavOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isMobileNavOpen])

  return (
    <div className="min-h-screen bg-app-canvas text-app-ink">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 md:block">
        <SidebarContent navItems={navItems} onLogout={logout} />
      </aside>

      {isMobileNavOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-app-ink/60 backdrop-blur-sm"
            onClick={() => setIsMobileNavOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 w-72">
            <SidebarContent
              navItems={navItems}
              onLogout={logout}
              onNavigate={() => setIsMobileNavOpen(false)}
              onClose={() => setIsMobileNavOpen(false)}
            />
          </div>
        </div>
      )}

      <div className="min-h-screen min-w-0 md:ml-72">
        <header className="sticky top-0 z-20 flex min-h-16 items-center justify-between border-b-2 border-app-ink/10 bg-app-canvas px-4 py-2 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsMobileNavOpen(true)}
              aria-label="Open navigation"
              className="flex h-10 w-10 items-center justify-center border-2 border-app-ink bg-app-gold text-app-ink hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-gold md:hidden"
            >
              <Menu aria-hidden="true" size={20} />
            </button>
            <span className="font-display text-lg font-bold tracking-wide text-app-ink md:hidden">Plaza OS</span>
          </div>

          <div className="ml-auto flex items-center gap-2 sm:gap-4">
            {role ? (
              <NavLink
                to={notificationsPath}
                aria-label="Notifications"
                title="Notifications"
                className={({ isActive }) =>
                  `relative flex h-10 w-10 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    isActive ? 'bg-primary/10 text-primary' : 'text-slate-600 hover:bg-slate-100 hover:text-app-ink'
                  }`
                }
              >
                <Bell aria-hidden="true" size={20} />
                {unreadNotifications > 0 ? (
                  <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full border border-app-canvas bg-danger px-1 text-[10px] font-bold leading-none text-white">
                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                  </span>
                ) : null}
                <span className="sr-only">
                  {unreadNotifications > 0 ? `${unreadNotifications} unread notifications` : 'No unread notifications'}
                </span>
              </NavLink>
            ) : null}

            {role ? (
              <NavLink
                to={profilePath}
                aria-label="Edit profile"
                title="Edit profile"
                className="flex min-w-0 items-center gap-2 rounded-full p-1 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:gap-3"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-app-ink bg-app-gold text-xs font-bold text-app-ink">
                  {profile?.profileImageUrl ? (
                    <img src={profile.profileImageUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    initialsFor(displayName)
                  )}
                </span>
                <span className="hidden min-w-0 sm:block">
                  <span className="block max-w-40 truncate text-sm font-semibold text-app-ink">{displayName}</span>
                  <span className="block font-mono text-[10px] uppercase tracking-[0.14em] text-slate-500">{role}</span>
                </span>
              </NavLink>
            ) : null}

          </div>
        </header>

        <main className="min-w-0 flex-1 bg-app-canvas px-4 pb-4 pt-3 sm:px-6 sm:pb-6 sm:pt-4 lg:px-8 lg:pb-8 lg:pt-4">
          <div className={keepFullPageWidth ? 'w-full' : 'w-full max-w-3xl'}>
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
