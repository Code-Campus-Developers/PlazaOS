import { lazy, Suspense, type ComponentType } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './context/AuthProvider'
import { ProtectedRoute } from './routes/ProtectedRoute'
import { TenantSetupGuard } from './routes/tenant/TenantSetupGuard'

type ComponentExport<T> = T extends ComponentType<infer Props> ? ComponentType<Props> : never

function lazyNamed<TModule, TKey extends keyof TModule>(loader: () => Promise<TModule>, name: TKey) {
  return lazy(() => loader().then((module) => ({ default: module[name] as ComponentExport<TModule[TKey]> })))
}

const Layout = lazyNamed(() => import('./components/Layout'), 'Layout')
const AdminDashboard = lazyNamed(() => import('./routes/admin/AdminDashboard'), 'AdminDashboard')
const AdminCalendar = lazyNamed(() => import('./routes/admin/calendar/AdminCalendar'), 'AdminCalendar')
const CalendarNew = lazyNamed(() => import('./routes/admin/calendar/CalendarNew'), 'CalendarNew')
const AdminAnnouncements = lazyNamed(() => import('./routes/admin/announcements/Announcements'), 'Announcements')
const AdminNotifications = lazyNamed(() => import('./routes/admin/notifications/Notifications'), 'Notifications')
const Reports = lazyNamed(() => import('./routes/admin/Reports'), 'Reports')
const MaintenanceDetail = lazyNamed(() => import('./routes/admin/maintenance/MaintenanceDetail'), 'MaintenanceDetail')
const MaintenanceList = lazyNamed(() => import('./routes/admin/maintenance/MaintenanceList'), 'MaintenanceList')
const PaymentDetail = lazyNamed(() => import('./routes/admin/payments/PaymentDetail'), 'PaymentDetail')
const PaymentNew = lazyNamed(() => import('./routes/admin/payments/PaymentNew'), 'PaymentNew')
const PaymentsList = lazyNamed(() => import('./routes/admin/payments/PaymentsList'), 'PaymentsList')
const ReminderDetail = lazyNamed(() => import('./routes/admin/reminders/ReminderDetail'), 'ReminderDetail')
const ReminderNew = lazyNamed(() => import('./routes/admin/reminders/ReminderNew'), 'ReminderNew')
const RemindersList = lazyNamed(() => import('./routes/admin/reminders/RemindersList'), 'RemindersList')
const TenantDetail = lazyNamed(() => import('./routes/admin/tenants/TenantDetail'), 'TenantDetail')
const TenantNew = lazyNamed(() => import('./routes/admin/tenants/TenantNew'), 'TenantNew')
const TenantsList = lazyNamed(() => import('./routes/admin/tenants/TenantsList'), 'TenantsList')
const UnitDetail = lazyNamed(() => import('./routes/admin/units/UnitDetail'), 'UnitDetail')
const UnitNew = lazyNamed(() => import('./routes/admin/units/UnitNew'), 'UnitNew')
const UnitsList = lazyNamed(() => import('./routes/admin/units/UnitsList'), 'UnitsList')
const DevKit = lazyNamed(() => import('./routes/dev/DevKit'), 'DevKit')
const ForgotPassword = lazyNamed(() => import('./routes/ForgotPassword'), 'ForgotPassword')
const Landing = lazyNamed(() => import('./routes/Landing'), 'Landing')
const Login = lazyNamed(() => import('./routes/Login'), 'Login')
const ResetPassword = lazyNamed(() => import('./routes/ResetPassword'), 'ResetPassword')
const AccountSetup = lazyNamed(() => import('./routes/tenant/AccountSetup'), 'AccountSetup')
const TenantHome = lazyNamed(() => import('./routes/tenant/TenantHome'), 'TenantHome')
const Profile = lazyNamed(() => import('./routes/tenant/Profile'), 'Profile')
const Payments = lazyNamed(() => import('./routes/tenant/Payments'), 'Payments')
const TenantPaymentDetail = lazyNamed(() => import('./routes/tenant/PaymentDetail'), 'PaymentDetail')
const PaymentsNew = lazyNamed(() => import('./routes/tenant/PaymentsNew'), 'PaymentsNew')
const TenantMaintenance = lazyNamed(() => import('./routes/tenant/Maintenance'), 'Maintenance')
const TenantMaintenanceDetail = lazyNamed(() => import('./routes/tenant/MaintenanceDetail'), 'MaintenanceDetail')
const MaintenanceNew = lazyNamed(() => import('./routes/tenant/MaintenanceNew'), 'MaintenanceNew')
const Announcements = lazyNamed(() => import('./routes/tenant/Announcements'), 'Announcements')
const Notifications = lazyNamed(() => import('./routes/tenant/Notifications'), 'Notifications')
const Calendar = lazyNamed(() => import('./routes/tenant/Calendar'), 'Calendar')

function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  )
}

function AppRoutes() {
  return (
    <Suspense fallback={<div role="status" className="flex min-h-screen items-center justify-center text-app-ink">Loading page…</div>}>
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />

      {/* TODO: remove before shipping — see DevKit.tsx */}
      {import.meta.env.DEV && <Route path="/dev/kit" element={<DevKit />} />}

      <Route
        path="/admin"
        element={
          <ProtectedRoute requiredRole="admin">
            <Layout />
          </ProtectedRoute>
        }
      >
        {/* PRODUCT.md route map has no bare /admin — this keeps the nav's
            existing "/admin" Dashboard link and role-redirect target working. */}
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<AdminDashboard />} />
        <Route path="profile" element={<Profile />} />
        <Route path="units" element={<UnitsList />} />
        <Route path="units/new" element={<UnitNew />} />
        <Route path="units/:unitId" element={<UnitDetail />} />
        <Route path="tenants" element={<TenantsList />} />
        <Route path="tenants/new" element={<TenantNew />} />
        <Route path="tenants/:tenantId" element={<TenantDetail />} />
        <Route path="payments" element={<PaymentsList />} />
        <Route path="payments/new" element={<PaymentNew />} />
        <Route path="payments/:paymentId" element={<PaymentDetail />} />
        <Route path="reports" element={<Reports />} />
        <Route path="maintenance" element={<MaintenanceList />} />
        <Route path="maintenance/:requestId" element={<MaintenanceDetail />} />
        <Route path="announcements" element={<AdminAnnouncements />} />
        <Route path="calendar" element={<AdminCalendar />} />
        <Route path="calendar/new" element={<CalendarNew />} />
        <Route path="reminders" element={<RemindersList />} />
        <Route path="reminders/new" element={<ReminderNew />} />
        <Route path="reminders/:reminderId" element={<ReminderDetail />} />
        <Route path="notifications" element={<AdminNotifications />} />
      </Route>

      {/* Public: a tenant redeems their emailed setup invitation here, so this
          route must render for a visitor who is not signed in yet. */}
      <Route path="/tenant/account-setup" element={<AccountSetup />} />

      <Route
        path="/tenant"
        element={
          <ProtectedRoute requiredRole="tenant">
            <TenantSetupGuard>
              <Layout />
            </TenantSetupGuard>
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<TenantHome />} />
        <Route path="set-password" element={<Navigate to="/tenant/account-setup" replace />} />
        <Route path="profile" element={<Profile />} />
        <Route path="payments" element={<Payments />} />
        <Route path="payments/new" element={<PaymentsNew />} />
        <Route path="payments/:paymentId" element={<TenantPaymentDetail />} />
        <Route path="maintenance" element={<TenantMaintenance />} />
        <Route path="maintenance/new" element={<MaintenanceNew />} />
        <Route path="maintenance/:requestId" element={<TenantMaintenanceDetail />} />
        <Route path="announcements" element={<Announcements />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="calendar" element={<Calendar />} />
      </Route>

      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
    </Suspense>
  )
}

export default App
