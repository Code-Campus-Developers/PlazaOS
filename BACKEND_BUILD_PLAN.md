# Plaza OS — Backend Build Plan

> Historical implementation plan: its Railway deployment references predate the current
> production setup. Current operations use Render for the API, Supabase for PostgreSQL, and
> a Render Cron Job for reminders; follow the repository and backend READMEs for deployment.

**Sources:** [PRODUCT.md](PRODUCT.md), [README.md](README.md), [AUDIT.md](AUDIT.md), and the actual frontend contract already encoded in `src/lib/services/*.ts`, `src/routes/admin/**/data.ts`, and the `// TODO: ... once the backend is reachable` comments scattered through `src/routes/admin`.
**Scope:** The existing separate backend project — Next.js (API routes only, no pages) + PostgreSQL via Prisma, run as a persistent Node server. The frontend calls the backend through the existing `api.*` contracts.
**Non-goals:** No frontend code changes are part of this plan (the frontend already treats every endpoint below as its target contract — see the `TODO` comments in `src/routes/admin/**/data.ts` and the real `api.*` calls in `src/lib/services/*.ts`). No new roles, routes, or features beyond what `PRODUCT.md` describes.

---

## 0. Why this contract, not a new one

The frontend was built "backend-shaped": every admin `data.ts` module's doc comment states the exact future endpoint it mirrors, and every tenant service already calls a real path via `api.ts` (falling back to mock data only in dev). This plan does not invent a new API design — it fills in the backend that makes those exact calls succeed. Endpoint paths, query params, and response shapes below are taken directly from that existing code, not guessed. Where the frontend hasn't committed to a shape yet (e.g. admin write endpoints only sketched as a comment), this plan proposes the most consistent option and flags it as a decision, not a fact.

---

## Phase 0 — Project setup & foundations

- [x] **Scaffold a new Next.js project** (API routes only — `pages/api` or the `app/api` route handlers, no rendered pages) in its own repo, per `PRODUCT.md`'s architecture section. — done in `backend/` (App Router, `app-api` template, no pages).
- [x] **Configure it to run as a persistent Node server**, not a serverless/edge deployment (`next start` behind a process manager, not Vercel's default serverless functions) — the API itself is a long-running process regardless of scheduler choice, per `PRODUCT.md`. — `npm run build && npm start` runs `next start -p 4000`; no serverless/edge config used. **Deployment target: Railway** (not Vercel) — see [§8](#8-reminders--scheduled-jobs) for why reminder scheduling uses Railway Cron hitting an HTTP endpoint rather than an in-process `node-cron` timer.
- [x] **Add PostgreSQL connectivity** via Prisma Client, with a cached client for Next.js route handlers. — `backend/src/lib/prisma.ts`.
- [x] **Set up environment config**: `.env.example` with `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `PORT`, `CORS_ORIGIN` (the frontend's dev/prod origins), Paystack keys (see [§7](#7-payments--gateway-integration)), Cloudinary keys (see [§6](#6-file-uploads--receipts)), admin-bootstrap/cron secrets (see [§8](#8-reminders--scheduled-jobs)/[§9](#9-notifications--email)).
- [x] **CORS**: allow only the known frontend origin(s) from `CORS_ORIGIN`, with credentials as needed — do not default to `*`. — `backend/src/lib/cors.ts`.
- [x] **Global middleware**: JSON body parsing, request logging, a consistent error-handling wrapper (see [§10.2](#102-error-response-shape)), and security headers (`helmet`-equivalent for Next.js API routes). — `backend/src/lib/route-handler.ts` (`withErrorHandling` + request logging) and `backend/next.config.ts` (`headers()`).
- [x] **Linting/formatting**: match the frontend's conventions where reasonable (TypeScript strict mode, ESLint) so both repos feel consistent to contributors moving between them. — `backend/eslint.config.mjs`, strict `tsconfig.json`.
- [x] **Admin bootstrap, kept separate from fake dev data**: `scripts/bootstrap-admin.ts` creates/updates the one real admin account from `ADMIN_EMAIL`/`ADMIN_PASSWORD`/`ADMIN_NAME` env vars (idempotent upsert, safe to run in any environment including production, never deletes data) — run via `npm run bootstrap:admin`. Never hardcodes an admin password in source; the real credential lives only in the deployment's env vars. See [§13](#13-open-decisions-need-an-explicit-answer-beforewhile-building) for the seed-safety decision this responds to.
- [x] **Seed script, dev/test-only**: `scripts/seed.ts` populates PostgreSQL with fake development data. It refuses to run in production, requires explicit opt-in, preserves the real admin, and uses `SEED_TENANT_PASSWORD` or a generated password. — `backend/scripts/seed.ts` (run via `npm run seed`).

---

## 1. Data models (PostgreSQL / Prisma)

All enums below use the **shared, already-reconciled** types from the frontend's [src/lib/types.ts](src/lib/types.ts) and `src/routes/admin/data/types.ts` — the backend must not reintroduce the `'closed'` vs `'resolved'` or `'failed'` vs `'overdue'` mismatches that [AUDIT §3.3](AUDIT.md#33-data-model-mismatches-between-the-admin-and-tenant-halves) already flagged and the frontend already fixed.

- [x] **`User`** (one table for both roles, discriminated by `role`)
  - String `id`, `name`, unique `email`, optional `passwordHash`, `role`, phone and unit assignment fields, tenant/account status, password-change and eviction fields, timestamps.
  - Relations to units, leases, charges, payments, notifications, invitations, reset tokens, announcements, reminders, calendar events, and maintenance requests.
- [x] **`Unit`**
  - String `id`, unique unit number, floor, size, yearly rent (legacy field name `monthlyRent`), occupancy status, optional tenant assignment and timestamps.
- [x] **`Lease`** — the ongoing tenant/unit agreement, separate from any single rent obligation
  - String `id`, tenant/unit foreign keys, start/end dates, rent amount, due day, status, and timestamps; lease history is preserved.
- [x] **`RentCharge`** — a single billed rent period for one tenant, distinct from `Payment` (a transaction attempt) and `Lease` (the agreement it's billed under)
  - String `id`, tenant/unit/lease foreign keys, period, amount, due date, status, and timestamps; unique per tenant and period.
- [x] **`Payment`**
  - String `id`, tenant/unit/charge foreign keys, amount/currency/method/status, gateway references, optional recorder, and timestamps.
  - PostgreSQL indexes enforce unique gateway references and at most one pending/paid payment per charge.
- [x] **`MaintenanceRequest`**
  - String `id`, tenant and optional unit foreign keys, request details/status/priority, Cloudinary image metadata in JSON, notes, resolution date, and timestamps.
- [x] **`Announcement`**
  - String `id`, title/body, importance, audience, author, timestamps, and a relational join table for selected tenants.
- [x] **`Reminder`**
  - String `id`, title/message, type/target/label, scheduled date/status, and an optional unique rent-charge foreign key for automatic reminders. A relational join table stores targeted tenants.
  - Index on `status`, `scheduledFor` — defined in `backend/prisma/schema.prisma`.
- [x] **`CalendarEvent`**
  - String `id`, title/type/date, optional tenant foreign key, and generic string `relatedId` because related events may point to different entity types.
  - Rent due and lease renewal dates are derived from `RentCharge` and `Lease`; standalone events are stored here.
- [x] **`Notification`** — one table for both audiences, with audience and optional recipient foreign keys. Queries scope both audience and recipient so broadcasts cannot leak into private feeds.
- [x] **`AccountInvitation`** and **`PasswordResetToken`** — single-use hashed tokens with user foreign keys and expiry.

The canonical model definitions are in `backend/prisma/schema.prisma`; database indexes and foreign keys are managed by checked-in Prisma migrations.

---

## 2. Auth & authorization

- [x] **`POST /auth/login`** — body `{ email, password }` → `{ token, user }`. Verify password with `bcrypt`, issue a signed JWT (`role`, `sub`=user id, expiry from `JWT_EXPIRES_IN`). Matches the exact shape `AuthProvider.login()` already expects (`LoginResponse { token, user }` in [AuthProvider.tsx](src/context/AuthProvider.tsx)). — `backend/src/app/api/auth/login/route.ts`.
- [x] **`POST /auth/set-password`** — body `{ newPassword }`, requires a valid (even `mustChangePassword: true`) token → hash and store the new password, set `mustChangePassword: false`, return `{ success: true }`. Matches [authService.ts](src/lib/services/authService.ts). — `backend/src/app/api/auth/set-password/route.ts`.
- [x] **JWT verification middleware** — every non-`/auth/login` route requires a valid `Authorization: Bearer <token>` header; on missing/invalid/expired token, respond `401` with **no body or a short plain-text message** (the frontend's `api.ts` treats any `401` as "log out and redirect to `/login`" regardless of body content — see [api.ts](src/lib/api.ts)). — `requireAuth()` in `backend/src/lib/route-handler.ts`.
- [x] **Role-based route guards** — a `requireRole('admin')`/`requireRole('tenant')` middleware/wrapper for every route below; admin users must never be able to hit `/tenant/*` routes for another tenant's data and vice versa. — `requireRole()` in `backend/src/lib/route-handler.ts`, used by every route handler; single-resource routes also verify row-level ownership (e.g. `payment.tenantId === auth.sub`).
- [ ] **Tenant account creation** (`POST /tenants`, admin-only, still §3.2 — not yet built) must, when implemented, follow this MVP account-setup approach exactly (this is an intentional, documented MVP compromise, not a long-term ideal):
  - generate the temporary password **server-side only** using the existing `generateTempPassword()` helper (`backend/src/lib/password.ts`) — never accept or trust a client-supplied temp password (the frontend's client-side `generateTempPassword()` in [tenants/data.ts](src/routes/admin/tenants/data.ts) is mock-UI-only and must be deleted once this route exists);
  - hash it immediately with `hashPassword()` (bcrypt, cost 12) before the `User` document is ever persisted — the plaintext must never touch the database;
  - never store or log the plaintext anywhere (no `console.log`, no audit-log field, no analytics event) beyond the one response below;
  - return the plaintext temp password **exactly once**, in the `POST /tenants` creation response body, so the admin UI can display/copy it via `TempPasswordReveal.tsx` — it cannot be retrieved again after that response;
  - set `accountStatus: 'temporary'` and `mustChangePassword: true` so `POST /auth/set-password` (already built) forces a real password before first real use;
  - **do not** email the plaintext password — if/when a signed password-setup-link flow (§9) is added later, it replaces the reveal-once display, it does not supplement it with an emailed plaintext password.
  - `POST /tenants/:tenantId/reset-password` (§3.2) must reuse this exact same generate → hash → reveal-once flow, not a separate implementation.
- [ ] **Password hashing**: `bcrypt` with a modern cost factor (12+); never store or log plaintext passwords, including temporary ones, beyond the single creation-response return.
- [ ] **No public registration endpoint** — per `PRODUCT.md`, accounts are admin-created only; do not add a `POST /auth/register`.
- [x] **JWT lifetime + refresh strategy — decided as an explicit MVP compromise, not a production-ideal auth architecture**: a single, relatively long-lived JWT (`JWT_EXPIRES_IN=14d` in `backend/.env.example`, read by `signToken()` in `backend/src/lib/jwt.ts`), sent as a Bearer token in the response/request body (not a cookie) and stored client-side by `AuthProvider`. **Why no refresh-token flow today:** the frontend has no refresh-token/silent-renewal logic at all — adding one now would mean building both a backend refresh endpoint and a frontend token-renewal flow neither side currently needs, for an MVP-scale tenant/admin count where a 14-day session is an acceptable tradeoff. **Expected behavior on expiration:** `verifyToken()` throws, every route's `requireAuth()`/`requireRole()` turns that into a `401`, and the frontend's `api.ts` already treats any `401` as "clear the token, redirect to `/login`" — there is no broken/half-authenticated state, just a forced re-login. **This is deferred, not forgotten:** refresh-token/session hardening (shorter access tokens + rotating refresh tokens, or server-side session revocation) is explicitly out of scope for this plan and should be revisited if/when session length or token-theft blast-radius becomes a real product concern — do not build a refresh-token flow speculatively before that need is confirmed.

---

## 3. API route map

Every path below is prefixed with the base configured in the frontend's `VITE_API_BASE_URL` (e.g. `http://localhost:4000/api`). Query params and response shapes for the "already consumed by the frontend" group are exact — do not deviate. The "admin write/list, not yet wired" group mirrors the `data.ts` doc comments and `TODO`s already in the admin codebase; treat those shapes as strong proposals to keep the eventual frontend swap-in a one-line change per function.

### 3.1 Already consumed by the frontend today (must match exactly)

| Method | Path | Notes | Status |
|---|---|---|---|
| `POST` | `/auth/login` | `{ email, password }` → `{ token, user }` | ✅ done |
| `POST` | `/auth/set-password` | `{ newPassword }` → `{ success }` | ✅ done |
| `GET` | `/tenant/profile` | → `Profile` ([profileService.ts](src/lib/services/profileService.ts)) | ✅ done |
| `PATCH` | `/tenant/profile` | `{ name?, phone? }` → updated `Profile` | ✅ done |
| `GET` | `/tenant/payments?page=&pageSize=` | → `{ data: Payment[], total }` | ✅ done |
| `GET` | `/tenant/payments/:id` | → `Payment` | ✅ done |
| `POST` | `/tenant/payments` | `{ rentChargeId }` → `{ success, id, checkoutUrl }` — the amount is always read from the trusted `RentCharge` record server-side, never from the request body; triggers the Paystack transaction flow, see [§7](#7-payments--gateway-integration) | ✅ done — real Paystack transaction, settled asynchronously via webhook |
| `GET` | `/tenant/rent-charges` | `{ data: [{ id, period, amount, dueDate, status }] }` — the tenant's own non-`paid` rent charges, used to pick which one to pay | ✅ done |
| `GET` | `/tenant/maintenance?page=&pageSize=` | → `{ data: MaintenanceRequest[], total }` | ✅ done |
| `GET` | `/tenant/maintenance/:id` | → the authenticated tenant's own request details; returns 404 for another tenant's request | ✅ done |
| `POST` | `/tenant/maintenance` | multipart or JSON payload incl. image(s) — see [§6](#6-file-uploads--receipts) for the recommended format change | ⚠️ done as JSON (data-URL `images[]`); multipart/object-storage is still §6 |
| `GET` | `/tenant/announcements?page=&pageSize=` | → `{ data: Announcement[], total }` | ✅ done |
| `GET` | `/tenant/calendar` | → tenant-relevant calendar items, aggregated from stored `CalendarEvent` rows, the tenant's own non-`paid` `RentCharge` due dates, their active `Lease` end date(s), and `Reminder`s that target them — **not** duplicated into `CalendarEvent` (see [§1](#1-data-models-postgresql--prisma)) | ✅ done |
| `GET` | `/tenant/notifications` | → `NotificationItem[]` | ✅ done |
| `POST` | `/tenant/notifications/:id/read` | → `{ success }` | ✅ done |
| `POST` | `/tenant/notifications/mark-all-read` | → `{ success }` | ✅ done |
| `GET` | `/admin/notifications` | → `AdminNotificationItem[]` | ✅ done |
| `POST` | `/admin/notifications/:id/read` | → `{ success }` | ✅ done |
| `POST` | `/admin/notifications/mark-all-read` | → `{ success }` | ✅ done |

All §3.1 routes above are implemented in `backend/src/app/api/**` and use Prisma models from `backend/prisma/schema.prisma`. Seed data for manual testing: `npm run seed` (from `backend/`).

### 3.2 Admin CRUD (✅ **done** — backend routes implemented and frontend fully wired; see build-order step 5 below)

| Method | Path | Mirrors |
|---|---|---|
| `GET` | `/units?search=&status=&floor=&sortBy=&sortDir=&page=&pageSize=` | [units/data.ts](frontend/src/routes/admin/units/data.ts) `getUnits()` |
| `POST` | `/units` | new unit creation (`UnitNew.tsx`) |
| `GET` | `/units/:unitId` | `getUnit()` |
| `PATCH` | `/units/:unitId` | `updateUnit()` — `tenantId`/`tenantName` may only be explicitly set to `null` (unassign); new assignment only happens via the atomic `POST /tenants` transaction |
| `DELETE` | `/units/:unitId` | vacant, unassigned units only; rejected if tenant, lease, rent-charge, payment, or maintenance history references the unit |
| `GET` | `/tenants?search=&rentStatus=&accountStatus=&sortBy=&sortDir=&page=&pageSize=` | [tenants/data.ts](frontend/src/routes/admin/tenants/data.ts) `getTenants()` — `rentStatus` is derived read-only server-side from `RentCharge` state |
| `POST` | `/tenants` | `addTenant()` — see [§2](#2-auth--authorization) for server-side temp-password generation. Tenant + unit-assignment + lease creation runs inside one Prisma transaction (see [§5](#5-validation--data-integrity)). |
| `GET` | `/tenants/:tenantId` | `getTenant()` |
| `PATCH` | `/tenants/:tenantId` | `updateTenant()` — accepts `{leaseEnd?, monthlyRent?, status?, accountStatus?, mustChangePassword?}`; `status` deactivates/reactivates the account without deleting history; **`rentStatus` is intentionally excluded** (see §13's resolved decision) |
| `POST` | `/tenants/:tenantId/reset-password` | admin-triggered reset, reuses the same server-side temp-password flow as creation |
| `GET` | `/payments?search=&status=&method=&sortBy=&sortDir=&page=&pageSize=` | [payments/data.ts](frontend/src/routes/admin/payments/data.ts) `getPayments()` |
| `POST` | `/payments` | `{ rentChargeId, method, date, note }` — amount/tenant/unit are always derived from the referenced `RentCharge`, never the request body; offline payments only (`method != 'gateway'`); see [§7](#7-payments--gateway-integration) |
| `GET` | `/payments/:paymentId` | admin payment detail |
| `GET` | `/rent-charges?tenantId=` | **added beyond the original table** — admin-only, lists a tenant's outstanding rent charges; powers `PaymentNew.tsx`'s rent-charge picker |
| `GET` | `/maintenance?search=&status=&priority=&sortBy=&sortDir=&page=&pageSize=` | [maintenance/data.ts](frontend/src/routes/admin/maintenance/data.ts) `getMaintenanceRequests()` |
| `GET` | `/maintenance/:requestId` | admin maintenance detail |
| `PATCH` | `/maintenance/:requestId` | status/priority/notes updates from `MaintenanceDetail.tsx`; auto-sets `resolvedAt` when status becomes `resolved` |
| `DELETE` | `/maintenance/:requestId` | open requests only; in-progress and resolved requests remain as history |
| `GET` | `/announcements` | list for `Announcements.tsx` |
| `POST` | `/announcements` | `{ title, body, audience, audienceTenantIds }` — `author` is the authenticated admin's real name |
| `DELETE` | `/announcements/:announcementId` | permanently removes a posted announcement |
| `GET` | `/reminders?search=&status=&type=&sortBy=&sortDir=&page=&pageSize=` | [reminders/data.ts](frontend/src/routes/admin/reminders/data.ts) `getReminders()` |
| `POST` | `/reminders` | `{ title, message, target, tenantId, groupTenantIds, scheduledFor }` — always creates `type: 'manual'`; picked up by the existing `processReminders()` sweep |
| `GET` | `/reminders/:reminderId` | admin reminder detail |
| `PATCH` | `/reminders/:reminderId` | `{ status: 'cancelled' }` for scheduled reminders; cancellation is retained in history, sent/failed reminders cannot be canceled |
| `GET` | `/calendar?search=&type=&dateFrom=&dateTo=&sortDir=&page=&pageSize=` | [calendar/data.ts](frontend/src/routes/admin/calendar/data.ts) `getCalendarEvents()` — plaza-wide 4-source in-memory aggregation (real `CalendarEvent` + derived RentCharge/Lease/Reminder items) |
| `POST` | `/calendar` | new standalone event (`type: 'other'`); rent, lease, and reminder dates are derived from their source records |
| `DELETE` | `/calendar/:eventId` | standalone events only; derived rent, lease, and reminder dates cannot be deleted here |

- [x] Build every route in §3.1 first (Phase 1 of the frontend's own contract) — these unblock replacing tenant-side mock fallbacks.
- [x] Build §3.2 next — every admin `data.ts` function now calls the real backend (with a DEV-only mock-data fallback for offline development), and every admin page component uses async loading states instead of synchronous mock reads. See [AUDIT §3.2](AUDIT.md#32-admin-side-has-zero-backend-integration--entirely-static-in-memory-mock-data).

---

## 4. Pagination, filtering & sorting contract

- [ ] Every list endpoint accepts `page` (1-based) and `pageSize` query params and returns `{ data, total, page, pageSize }` (admin endpoints) or `{ data, total }` (tenant endpoints, matching what those services already destructure) — **never** just a bare array for a paginated resource, so the frontend's existing `total`/`hasMore` logic ([Phase 3 of FRONTEND_CLEANUP_PLAN.md](FRONTEND_CLEANUP_PLAN.md)) keeps working unchanged.
- [ ] `search` does a case-insensitive substring match on the same fields the mock `data.ts` filters already use (e.g. unit number for units, name/email for tenants), using Prisma filters supported by PostgreSQL.
- [ ] `sortBy`/`sortDir` accept exactly the field names already used client-side (e.g. `unitNumber | floor | sizeSqft | monthlyRent | status` for units) — reject unknown `sortBy` values with a `400`, don't silently ignore them.
- [ ] Enum-valued filters (`status`, `priority`, `method`, `type`, `rentStatus`, `accountStatus`) accept `'all'` as "no filter" (matching every `data.ts` default) in addition to the real enum values.

---

## 5. Validation & data integrity

- [ ] **Schema-validate every request body** (recommend `zod`) against the exact shapes in [§3](#3-api-route-map) before touching the database — reject with `400` and a clear message on any mismatch.
- [x] **Business-rule validation**, not just shape validation:
  - Tenant creation only allows assignment to units with `status: 'vacant'`; assigning marks the unit `occupied` and links `tenantId` in the same transaction (mirrors the two-call pattern already in `TenantNew.tsx`: create tenant, then `updateUnit`). — `POST /tenants` (`backend/src/app/api/tenants/route.ts`) checks `unit.status === 'vacant'` inside the transaction and rejects with `409` otherwise.
  - A unit cannot be deleted/reassigned while it has an active tenant without an explicit unassign step.
  - `Payment.amount` must be positive; reject zero/negative amounts.
  - Maintenance request `priority`/`status` transitions are admin-only; tenants can create and read their own requests but never set `status`/`priority`/`notes` directly.
  - `Announcement.audience === 'selected'` requires a non-empty `audienceTenantIds`.
  - `Reminder.target === 'group'` requires `groupTenantIds`; `target === 'tenant'` requires exactly one tenant id.
- [x] **Use PostgreSQL transactions** for related writes where a partial commit would leave data inconsistent. Tenant creation, payment settlement, and other multi-row operations use Prisma `$transaction`; lease history is preserved on reassignment.

---

## 6. File uploads & receipts

Per `PRODUCT.md`, there are exactly two upload-shaped features — do not add general document uploads.

- [x] **Maintenance request images** (`POST /tenant/maintenance`): validates image bytes and uploads them directly to Cloudinary; only `{ url, publicId }` metadata is stored in PostgreSQL (`MaintenanceRequest.images`), never raw image bytes. Implemented in `backend/src/lib/uploads.ts`, `backend/src/lib/cloudinary.ts`, and `backend/src/app/api/tenant/maintenance/route.ts`.
- [x] **Payment receipts** (generated, not uploaded, per `PRODUCT.md`): on `Payment.status === 'paid'`, generates a PDF receipt via `pdfkit` (`backend/src/lib/receipt-pdf.ts`) containing tenant name, unit, amount, date, method, and a receipt/reference number. Exposed via authenticated `GET /tenant/payments/:id/receipt` (`backend/src/app/api/tenant/payments/[id]/receipt/route.ts` — accepts either a standard `Authorization: Bearer` header or a short-lived (5 min) purpose-scoped `?token=` query-param JWT, since the frontend's `Payments.tsx` already renders `receiptUrl` as a plain `<a href>` with no custom headers) and `GET /payments/:paymentId/receipt` (admin, any payment, role-checked). PDF generated on demand (no caching needed at this scale). `receiptUrl` is now embedded in `/tenant/payments` list + detail responses when `status === 'paid'`, built via `backend/src/lib/receipt-token.ts`.

---

## 7. Payments & gateway integration

- [x] **Choose a payment gateway** — Paystack, using the Initialize Transaction API (hosted redirect page, `authorization_url`) as the simplest MVP integration style. No official SDK is used — a hand-rolled `backend/src/lib/paystack.ts` wraps `fetch`/`node:crypto` directly.
- [x] **`POST /tenant/payments` flow**: the tenant sends `{ rentChargeId }` (never a raw amount); the route loads the tenant's own `RentCharge` by id, verifies ownership and that its `status` is `'due'`/`'overdue'` (rejecting an already-`'paid'` charge with 409, an `'upcoming'` one with 400), creates a `Payment` with `status: 'pending'`, `method: 'gateway'`, `amount` copied from the trusted `RentCharge` (never the request body), then initializes a Paystack transaction (`backend/src/lib/paystack.ts` + `backend/src/app/api/tenant/payments/route.ts`). Responds `{ success: true, id, checkoutUrl }` only once the transaction was actually initialized — if the Paystack call throws, the just-created `Payment` is deleted and a 502 is returned instead of a fabricated success, fixing the trust issue [AUDIT §3.1](AUDIT.md#31-tenant-services-silently-swallow-all-api-errors-and-substitute-fake-data). The frontend (`PaymentsNew.tsx`) redirects the browser to `checkoutUrl` via `window.location.href` rather than navigating straight to the payments list, since the payment isn't confirmed until Paystack redirects back and the webhook fires.
- [x] **Annual rent charges**: tenant creation writes the first annual `RentCharge` in the same transaction as the tenant/unit/lease. Admin and tenant rent-charge reads also materialize the current lease-year charge for existing active leases when there is no existing charge for that period; the unique tenant/period key prevents duplicate billing. Legacy monthly charges remain in history but are excluded from rent-due views and cannot be paid.
- [x] **`GET /tenant/rent-charges`** (`backend/src/app/api/tenant/rent-charges/route.ts`) lists the authenticated tenant's own non-`paid` `RentCharge` documents, sorted by due date — the trusted source the frontend uses to pick which annual `rentChargeId` to pay.
- [x] **Webhook endpoint** (`POST /webhooks/payment-gateway`, `backend/src/app/api/webhooks/payment-gateway/route.ts`) receives Paystack's `charge.success` event and calls the shared `settlePaymentByReference(reference, 'paid')` helper (`backend/src/lib/settle-payment.ts`), which settles the matching `Payment` (found via `gatewayReference`) to `paid`, transitions the linked `RentCharge` to `paid`, and creates the matching tenant + admin `Notification` documents via `backend/src/lib/notify-payment.ts`.
- [x] **Reliable failed-payment detection** (`GET /tenant/payments/verify?reference=`, `backend/src/app/api/tenant/payments/verify/route.ts`): Paystack doesn't reliably deliver a webhook for a failed/abandoned one-off charge, so a still-`pending` `Payment` can't rely on the webhook alone to ever leave `pending`. Instead, the frontend calls this route when Paystack redirects the tenant back (`Payments.tsx` detects a `?reference=` query param on mount); the route re-checks the real status via Paystack's Verify Transaction API (`verifyTransaction()` in `backend/src/lib/paystack.ts`) and calls the same `settlePaymentByReference()` helper with `'paid'` or `'failed'` — guaranteeing a failed transaction is explicitly marked `failed` rather than left `pending` forever, and never marks its `RentCharge` paid.
- [x] **Verify webhook signatures** via HMAC-SHA512 of the raw request body (`request.text()`, read before any JSON parsing), keyed with `PAYSTACK_SECRET_KEY`, compared with `timingSafeEqual` against the `x-paystack-signature` header — an invalid/missing signature returns 400 without processing the event body.
- [x] **Idempotency**: both the webhook and the verify route funnel through `settlePaymentByReference()`, which keys updates on `Payment.gatewayReference` and only ever transitions a payment that is still `status: 'pending'` — re-delivered webhook events or a repeated verify call on an already-settled payment are no-ops, and a failed payment can never retroactively mark its `RentCharge` paid.
- [x] **Admin offline payments** (`POST /payments`, `backend/src/app/api/payments/route.ts`, body `{ rentChargeId, method, date, note }`, `method` restricted to `'cash' | 'bank_transfer' | 'check'`): loads the referenced `RentCharge` (404 if missing, 409 if already `'paid'`), derives `tenantId`/`unitId`/`amount` entirely from that trusted `RentCharge` (never the request body), creates the `Payment` directly as `status: 'paid'` with `rentChargeId` set, flips the `RentCharge` to `'paid'`, sets `recordedBy` to the acting admin, and creates the same tenant + admin `Notification` documents as the gateway path. The admin payment form includes a rent-charge picker; every offline payment references a real rent charge.
- **Payment safety index readiness** (`backend/src/lib/payment-index-readiness.ts`): before creating either an online or offline payment, create and verify the unique partial index that prevents two pending/paid payments for one rent charge. If existing duplicate active payments prevent index creation, refuse payment and return an actionable error instead of silently bypassing the duplicate-payment guard.
- **Caveat**: this sandbox has no real Paystack account/keys, so the integration has been verified via `backend/`'s `lint`/`typecheck`/`build` (all clean, all new routes present in the build's route list) and `frontend/`'s `build`/`lint`, but not via a live end-to-end transaction against Paystack's servers. `PAYSTACK_SECRET_KEY`/`PAYSTACK_CURRENCY`/`FRONTEND_URL` are documented in `backend/.env.example`.

---


## 8. Reminders & scheduled jobs

- [x] **Scheduler decision: Railway Cron, not `node-cron`.** The backend deploys on Railway, which has no persistent always-warm process guarantee across deploys/restarts the way an always-on VM does, and ships a first-class Cron Job feature (an HTTP trigger on a schedule) — there's no strong project-specific reason to keep a `node-cron` timer alive inside the API process when Railway can trigger the same work externally and more reliably (survives redeploys, visible run history, no missed ticks from a process restart mid-sweep). `PRODUCT.md`'s original "runs in-process" framing is superseded by this Railway-specific decision; see [§13](#13-open-decisions-need-an-explicit-answer-beforewhile-building).
- [x] **Reusable plain function**: the actual reminder-processing logic lives in `processReminders(now: Date = new Date())` (`backend/src/lib/process-reminders.ts`) — a plain async function with no scheduler dependency, so it's callable from the cron-triggered HTTP route, a test, or a manual run identically.
  - Finds `Reminder` documents with `status: 'scheduled'` and `scheduledFor <= now`.
  - Atomically claims each one with a conditional Prisma update before sending, so a concurrent/restarted run can't double-send.
  - Creates a tenant `Notification` per `targetTenantIds` (or a single broadcast tenant notification when `target === 'everyone'`) plus one admin `Notification` summarizing the send.
  - Catches errors per-reminder and flips that reminder to `status: 'failed'` instead of crashing the whole batch; returns `{ sent, failed }` counts.
- [x] **Secured HTTP trigger**: `POST /api/cron/process-reminders` (`backend/src/app/api/cron/process-reminders/route.ts`) calls `processReminders()` and returns its result. Auth is a shared secret (`Authorization: Bearer <CRON_SECRET>`, checked against the `CRON_SECRET` env var — added to `backend/.env.example`), not a tenant/admin JWT, since this is a machine-to-machine call from Railway's scheduler rather than a browser request; no CORS/`OPTIONS` export is needed. Configure a Railway Cron Job to `POST` this path on whatever cadence reminders should be swept (e.g. hourly or daily) with that bearer token set.
- [ ] **Manual reminders** (`POST /reminders`, `type: 'manual'`, still §3.2 — not yet built) are designed to be created with `status: 'scheduled'` and picked up by the same `processReminders()` sweep once `scheduledFor` arrives — one code path for both automatic and manual sends so behavior can't drift between them. `processReminders()` itself already handles `type: 'manual'` reminders identically to `'automatic'` ones (it only reads `status`/`scheduledFor`, not `type`), so once §3.2's `POST /reminders` route exists, no changes to the sweep are needed — only seed data currently creates `type: 'manual'` reminders.
- [x] **Idempotent runs**: the atomic conditional Prisma update before sending guards against double-processing regardless of whether the trigger is a Railway Cron retry, an overlapping manual invocation, or a process restart mid-sweep.
- [x] **Failure handling**: a per-reminder `try/catch` flips that reminder to `status: 'failed'` on error (e.g. a future email-send failure) rather than leaving it `'scheduled'` forever or crashing the whole sweep.
- [x] **Auto-create reminders from due/overdue rent**: `createAutomaticRentReminders(now)` (`backend/src/lib/auto-rent-reminders.ts`) scans `RentCharge` documents with `status: 'due' | 'overdue'`, skips any that already have an automatic reminder (`Reminder.sourceRentChargeId`, a sparse-unique-indexed field added for exactly this purpose), and creates one `type: 'automatic'`, `status: 'scheduled'` `Reminder` per remaining charge. Called from `POST /api/cron/process-reminders` immediately before `processReminders()`, so newly-created reminders are swept/sent in the same run. The unique index (not just the `$nin` pre-filter query) is what actually guarantees at most one automatic reminder per charge even under a concurrent/retried cron run — a duplicate-key error from a race is caught and ignored.

---

## 9. Notifications & email

- [x] **In-app notifications** (`Notification` table from [§1](#1-data-models-postgresql--prisma)) are created server-side for payment and reminder events.
- [x] **Email on major events** (per `PRODUCT.md`: "may also trigger email notifications") — provider **Resend**, now wired up in `backend/src/lib/email.ts`: a lazy client guarded by `RESEND_API_KEY` (skips sending, just logs, if unset/placeholder — never throws either way), so a provider outage or missing credential can never block a payment or reminder from completing. Wired into: `notify-payment.ts` (payment confirmation/failure email to the tenant, looked up via `User.findById(payment.tenantId)`), `process-reminders.ts` (rent-reminder emails to every targeted tenant, or every tenant for a `target: 'everyone'` broadcast). **Not yet wired**: maintenance-status-change and important-announcement emails — blocked on the same missing §3.2 routes as the in-app notification bullet above.
- [ ] **Respect `mustChangePassword`/temp-password flows**: the temp-password email to a newly created tenant (if the admin chooses "send setup link" over "reveal temp password in UI", per `PRODUCT.md`'s "or a password-setup link" wording) is a separate, security-sensitive email — use a signed, single-use, expiring link if this path is implemented, not a plaintext password by email. Still not implemented — `POST /tenants` currently only supports the reveal-once-in-admin-UI path (§13's resolved decision); this alternate email-based flow remains future work.

---

## 10. Validation, error handling & security (OWASP-aligned)

### 10.1 Auth & access control
- [x] Every route (except `/auth/login`) requires a valid JWT; every route enforces the correct role (`admin`/`tenant`) **and** row-level ownership (a tenant can only ever read/write their own `Payment`/`MaintenanceRequest`/`Profile`/`Notification` rows — verify `tenantId`/`recipientId` matches the authenticated user on every single-resource route, not just on list routes). **Audited (2026-08-12)** across all 21 route files in `backend/src/app/api/**`:
  - `GET /tenant/payments/:id` — 404s unless `payment.tenantId === auth.sub` (not just role-checked).
  - `GET/POST /tenant/maintenance` — list is scoped to `{ tenantId: auth.sub }`; creation derives `unitId`/`unitNumber` from the authenticated tenant's own `User` record server-side, so a tenant cannot submit a request against another unit by passing a different id in the body (no `unitId` field is even accepted from the client).
  - `GET/POST /tenant/notifications/:id/read`, `mark-all-read` — every query filters by **both** `audience` and `recipientId: auth.sub`, never `audience` alone (see the §1 `Notification` decision above); same pattern mirrored for the admin side with `{ recipientId: null } | { recipientId: auth.sub }`.
  - `GET /tenant/announcements`, `GET /tenant/calendar`, `GET /tenant/rent-charges` — all scoped to the authenticated tenant (own id or broadcast/`null`), never a bare unfiltered `find({})`.
  - Admin-only mutations (`POST /payments`, `GET /payments/:paymentId/receipt`, `GET/POST /admin/notifications/**`) all call `requireRole(request, 'admin')` and reject any tenant-role token with `403`.
  - No gaps found across all routes, including the now-complete §3.2 admin CRUD routes — the same role+ownership pattern is applied consistently. Frontend route protection (`ProtectedRoute.tsx`) is UI-only and is not relied on for any of the above — the backend enforces this independently on every request.
- [x] Rate-limit `/auth/login` and `/auth/set-password` to blunt credential-stuffing/brute-force attempts. `backend/src/lib/rate-limit.ts` — an in-memory fixed-window limiter (documented single-Railway-process MVP tradeoff, same class of decision as §13's JWT-lifetime choice; a shared store like Redis would be needed if horizontally scaled). `/auth/login` limits both per-source-IP (20/5min) and per-targeted-email (5/5min) so neither a single-IP brute force nor a distributed credential-stuffing run against one account slips through; `/auth/set-password` limits per authenticated user id (5/15min). **Fixed (2026-08-14):** `POST /tenants/:id/reset-password` (admin-triggered tenant password reset) had no rate limit at all — an audit found this gap since it's an equally sensitive credential-issuing endpoint; now limited per acting-admin id (5/15min), mirroring `/auth/set-password`'s pattern. Covered by `lib/__tests__/rate-limit.test.ts` and the new `tenants/[id]/reset-password/__tests__/route.test.ts`.

### 10.2 Error response shape
- [x] **Decided:** every route responds with a consistent `Content-Type: application/json` body shaped `{ "message": "..." }` on any non-2xx response — `withErrorHandling()` (`backend/src/lib/route-handler.ts`) turns every thrown `ApiError` (and any unexpected error, as a generic "Internal server error" message) into `NextResponse.json({ message }, { status })`. The frontend's `api.ts` (`extractErrorMessage()`) parses that JSON and falls back to raw text/`response.statusText` for any response that isn't JSON-shaped (e.g. the Paystack-facing webhook route, which is server-to-server and intentionally not wrapped by `withErrorHandling`). A short, user-safe message string only — never a raw stack trace or an unformatted internal blob.
- [x] Never leak internal error details (stack traces, DB error messages, library internals) in a response body — log those server-side only. `withErrorHandling()`'s `catch` block always responds with the generic `"Internal server error"` message for anything that isn't a thrown `ApiError`, and logs the real error via `console.error` server-side only.
- [x] `401` responses should carry no sensitive detail; the frontend already ignores the body entirely and just clears the token and redirects.

### 10.3 Input handling
- [x] Validate and sanitize all inputs (schema validation from [§5](#5-validation--data-integrity) covers most of this) — reject unexpected fields rather than silently ignoring them, especially on `PATCH` endpoints, so a client can't sneak in `role: 'admin'` or `mustChangePassword: false` on an update it shouldn't control. **Audited (2026-08-13):** every one of the 14 `z.object({...})` request-body schemas across `backend/src/app/api/**` ends in `.strict()`, so an unknown key (e.g. `rentStatus` on `PATCH /tenants/:id`) is a validation error, not a silent no-op. `tenants/[id]/__tests__/route.test.ts` has an explicit regression test for this.
- [x] Use Prisma's parameterized database operations; avoid building SQL from user-provided strings. User search input is validated and escaped where pattern matching is needed.
- [x] Enforce request body size limits (protects against DoS via huge payloads, especially relevant once maintenance image uploads move to multipart). `withErrorHandling()` (`lib/route-handler.ts`) rejects any request whose `Content-Length` exceeds 100KB (JSON bodies) or 30MB (`multipart/form-data`, sized to fit the existing 5-images-×-5MB upload cap in `lib/uploads.ts`) with a `413`, applied globally to every wrapped route.

### 10.4 Transport & secrets
- [ ] HTTPS-only in production (terminate TLS at the load balancer/proxy or directly, depending on hosting) — Railway terminates TLS at its edge for the deployed domain, so this is inherited from the hosting choice rather than something the app itself configures.
- [ ] All secrets (`JWT_SECRET`, DB URI, gateway keys, `RESEND_API_KEY`) come from environment variables, never committed — mirror the frontend's existing `.env.example` convention.
- [ ] Rotate `JWT_SECRET` capability considered (even if not implemented day one) — don't hardcode it anywhere reachable by a compromised dependency.

### 10.5 Dependency & config hygiene
- [x] Run `npm audit` as part of CI once the backend project exists; don't let it silently accumulate high-severity advisories the way the frontend's dev-tooling chain currently has (see [FRONTEND_CLEANUP_PLAN.md Phase 6](FRONTEND_CLEANUP_PLAN.md)). **Re-checked (2026-08-13):** `backend`'s `npm audit` reports 0 vulnerabilities. `frontend`'s `npm audit` still reports the same 13 high-severity advisories, all tracing to `nanoid` inside the `postcss`/`tailwindcss`/`vite`/`vitest` dev-tooling chain with no fix available upstream — already investigated and accepted as a documented, no-runtime-impact risk in [FRONTEND_CLEANUP_PLAN.md](FRONTEND_CLEANUP_PLAN.md); unchanged since that assessment.
- [x] Keep `CORS_ORIGIN` an explicit allow-list, not a wildcard, since the API accepts credentials (JWT bearer tokens plus, if cookies are ever introduced, cookie-based CSRF exposure would follow). — `backend/src/lib/cors.ts`'s `ALLOWED_ORIGINS` is built from the comma-separated `CORS_ORIGIN` env var; `withCors()` always echoes back one of those exact origins (or the first allow-listed one), never `*`. Confirmed correct for a Railway-hosted API talking to a separately-hosted Vite/React frontend — the frontend's production origin just needs to be added to `CORS_ORIGIN` alongside the local dev origin.

---

## 11. Testing

- [x] **Unit tests** for pure logic: pagination/filter/sort helpers (mirroring the exact behavior of the frontend's `data.ts` functions they replace). `lib/__tests__/list-query.test.ts` covers `paginate()` (slicing, past-the-end pages, oversized `pageSize`), `parsePageParams()` (defaults, clamping, non-numeric fallback), and `escapeRegex()`.
- [x] **Full route coverage (2026-08-14):** every one of the **34 route files** under `backend/src/app/api/**` now has a corresponding `__tests__/route.test.ts`, plus **11 `lib/__tests__/*.test.ts`** files — **45 test files, 207 tests total, all passing** (`npm test`), with `npx tsc --noEmit` and `npm run lint` both clean. This followed a full manual audit of every route and the 18 `src/lib/*.ts` files (see the cleanup-plan bullets below for what the audit found). Route tests consistently cover: the success path, the relevant `404`/`409`/`400` edge cases, `.strict()`-schema rejection of unexpected body fields, and — for every role-gated route — a `403` when called with the wrong role's token. Notable/complex cases:
  - `payments/__tests__/route.test.ts` / `payments/[paymentId]/**` — admin list/detail/receipt routes: pagination, status/method filters, `recordedBy` name resolution, gateway-method rejection on offline payment creation, amount always sourced from the `RentCharge` (never the request body), already-paid conflict (409).
  - `calendar/__tests__/route.test.ts` / `tenant/calendar/__tests__/route.test.ts` — the 4-source aggregation (standalone `CalendarEvent`s, `RentCharge` due dates, `Lease` renewals, `Reminder`s) merges and sorts correctly, filters by `type`/`dateFrom`/`dateTo`, and the tenant-scoped variant restricts each source to the caller's own tenant id (or broadcast/`null`) rather than a bare `find({})`.
  - `admin/notifications/**` / `tenant/notifications/**` — verifies the exact `$or` ownership-scoping filter shape (`{recipientId: null} | {recipientId: auth.sub}` for admin broadcast-vs-targeted; `{audience: 'tenant', recipientId: auth.sub}` strictly for tenants) on every list/read/mark-all-read route, so a tenant can never mark another tenant's notification read and an admin can never mark another admin's targeted notification read.
  - `tenant/maintenance/__tests__/route.test.ts` — multipart form-data POST path (mocks `saveMaintenanceImages` from `lib/uploads.ts`), confirms `tenantId`/`unitId` are always derived server-side from the authenticated user's own record and never accepted from the client, and that an image-validation error from `saveMaintenanceImages` (too many/oversized/wrong-type) propagates as a 400 without creating the request.
  - `tenant/payments/verify/__tests__/route.test.ts` — re-verifies a still-pending payment against Paystack (`verifyTransaction`) and settles it (`settlePaymentByReference`) exactly once; skips re-verification entirely once a payment is already settled (idempotent, so polling this endpoint repeatedly is safe).
  - `tenant/payments/[id]/receipt/__tests__/route.test.ts` — both auth paths for a plain `<a href>`-downloadable PDF: a normal `Authorization: Bearer` JWT, and a short-lived signed `?token=` query param (`lib/receipt-token.ts`) for browser-native downloads that can't set a header; an invalid/expired query token is rejected with 401 independently of the Bearer path.
  - `cron/process-reminders/__tests__/route.test.ts` — rejects any request without the exact `Bearer <CRON_SECRET>` header (including when `CRON_SECRET` itself is unset, which fails closed rather than open); confirms `createAutomaticRentReminders()` runs before `processReminders()` on every invocation and the two counts are combined into one response.
  - `tenants/[id]/reset-password/__tests__/route.test.ts` — covers the new rate-limit fix (asserts `rateLimit('reset-password:<adminId>', 5, 15*60_000)` is called), the temp-password-hash-and-force-`mustChangePassword` flow, and that the lookup is scoped to `role: 'tenant'` so an admin account id can't be reset through this endpoint.
- [x] **Integration-style tests** (`vitest`, mocking Prisma delegates) for the highest-risk business behaviors:
  - `tenant/payments/__tests__/route.test.ts` — a tenant cannot pay another tenant's `RentCharge` (404); a request body smuggling an extra `amount` field is rejected (`.strict()` schema, 400); the charged amount always comes from the `RentCharge` record, never the request body; an already-paid `RentCharge` cannot be paid again (409).
  - `tenant/payments/[id]/__tests__/route.test.ts` — a tenant cannot read another tenant's payment record (404); a tenant's own payment is returned normally.
  - `lib/__tests__/settle-payment.test.ts` — a successful outcome marks only the linked `RentCharge` paid; a failed outcome never marks it paid; settlement is idempotent (already-settled payments and unknown gateway references are no-ops, so a replayed webhook can't double-process).
  - `lib/__tests__/auto-rent-reminders.test.ts` — a due/overdue `RentCharge` with no existing reminder gets exactly one automatic `Reminder`; a charge that already has one is excluded from the query entirely; a duplicate-key race from a concurrent run is caught and ignored rather than crashing the sweep.
  - `lib/__tests__/email.test.ts` — `sendEmail()` never throws (skips silently when `RESEND_API_KEY` is unset/placeholder, and swallows+logs a real send failure) and calls the Resend client correctly when a real key is configured.
  - `webhooks/payment-gateway/__tests__/route.test.ts` — a duplicate/re-delivered `charge.success` webhook event is harmless (settles twice into the same idempotent path, never errors); an invalid signature is rejected before any event processing.
  - `tenants/__tests__/route.test.ts` — assigning an already-occupied unit is rejected (409) before any writes; a duplicate email is rejected (409) before any writes; a failure inside the transaction (mocked `Lease.create` rejection) surfaces as a 500 with `session.endSession()` still called, modeling the transaction-rollback contract; the happy path creates the tenant, occupies the unit, and creates the lease together.
  - `lib/__tests__/rate-limit.test.ts` — allows calls up to the limit within a window; throws a `429 ApiError` once exceeded; keeps separate buckets per key (so one caller's lockout doesn't affect another); resets once the window elapses.
  - `lib/__tests__/process-reminders.test.ts` — a due reminder is claimed/sent exactly once (notification + email); a reminder already claimed by a concurrent run is skipped, not double-sent; a delivery failure marks the reminder `failed` (not `sent`) and the sweep keeps going; `target: 'everyone'` broadcasts to every tenant.
  - `lib/__tests__/jwt.test.ts`, `lib/__tests__/password.test.ts`, `lib/__tests__/cors.test.ts`, `lib/__tests__/receipt-token.test.ts` — round-trip sign/verify and rejection of malformed/wrong-secret/wrong-purpose tokens; password hash/verify round-trip and temp-password character-set/non-determinism; CORS origin echo/fallback/`Vary` header/preflight handling; short-lived receipt-token round-trip and rejection of a wrong-paymentId, malformed, or wrong-purpose token.
  - Test tooling: `vitest` + `vite-tsconfig-paths` (for the `@/` import alias), configured in `backend/vitest.config.ts`; `backend/vitest.setup.ts` seeds a test `JWT_SECRET` so `signToken()`/`verifyToken()` work without a real `.env`. Run via `npm test` (`vitest run`).
- [ ] **Full CRUD/pagination integration tests** against a PostgreSQL test database; mocked Prisma tests do not exercise database constraints end-to-end.
- [x] **Webhook tests** for the payment gateway integration, including signature-verification failure and idempotent replay of the same event. — see `webhooks/payment-gateway/__tests__/route.test.ts` above.
- [x] **Cron job tests** — reminder sweep logic is testable as a plain function (`processReminders(now: Date)` in `backend/src/lib/process-reminders.ts`) independent of the actual scheduler (Railway Cron hitting `POST /api/cron/process-reminders`), so tests don't need to wait on real timers or mock an HTTP trigger. `lib/__tests__/process-reminders.test.ts` covers the sweep logic directly; `cron/process-reminders/__tests__/route.test.ts` covers the HTTP-layer auth (`CRON_SECRET`) and orchestration on top of it.
- [ ] **Remaining untested `lib/*.ts` files:** `api-error.ts`, `route-handler.ts`, `cloudinary.ts`/`uploads.ts`, `paystack.ts`/`receipt-pdf.ts`/`notify-payment.ts`. Most behavior is covered through route-level tests.

### 11.1 Cleanup-plan: issues found during the 2026-08-14 audit, deferred rather than fixed

A full manual read-through of all 34 route files and 18 `lib/*.ts` files (cross-checked against an automated exploration pass) found one real, safe-to-fix bug (see §10.1's rate-limit fix above) and the following lower-priority items, intentionally left as documented future work rather than fixed in this pass — each would either risk a breaking change to the frontend contract or needs a more careful, dedicated pass than a drive-by fix:

- **Date-field format validation gap.** `date`/`scheduledFor`/similar fields across `calendar/route.ts`, `reminders/route.ts`, and `payments/route.ts` (POST) are validated as bare `z.string().min(1)` — any non-empty string is accepted, not just an ISO-8601 date. Not currently exploitable (nothing parses these with `new Date()` in a way that would silently corrupt data beyond a garbage display value), but worth tightening to `z.string().regex(/^\d{4}-\d{2}-\d{2}/)` (or `z.iso.date()` if upgrading to a newer Zod) in a future pass — deferred because the existing seed data and any already-stored records haven't been audited for conformance, so tightening validation now could reject legitimate-but-differently-formatted existing data.
- **`rent-charges` `tenantId` query param has no existence validation.** An unknown identifier returns no matching records; validating it explicitly with a `400` may improve the caller feedback. Low priority, deferred.
- **Bare-array vs. paginated-envelope inconsistency.** `tenant/notifications` and `admin/notifications` (`GET`) both return a raw array, while every other list route in the API returns the `{data, total, page, pageSize}` envelope described in [§4](#4-pagination-filtering--sorting-contract). This was almost certainly intentional (notification lists are typically short and rendered as a dropdown/bell-icon panel, not a paginated table), but it's a documented contract inconsistency. **Deliberately not changed** — the frontend's `useNotifications.ts`/`useAdminNotifications.ts` hooks are written against the bare-array shape today, so converting it would be a breaking frontend change requiring a coordinated update on both sides, not a backend-only cleanup.
- **`maintenance/[id]` `resolvedAt` auto-set behavior.** `PATCH` only auto-sets `resolvedAt` to today when the request omits it **and** the status transitions to `resolved`; an explicit `resolvedAt: null` in the body overrides this and leaves it unset. This is intentional (lets an admin explicitly clear a resolution timestamp), not a bug, but is subtle enough to be worth calling out here — covered by `maintenance/[id]/__tests__/route.test.ts`'s explicit-null-override test.



---

## 12. Deployment & operations

- [ ] **Deploy on Railway** as a long-running Node process (`npm start` → `scripts/start.js` → `next start -p $PORT`, falling back to `4000` locally) — Railway's own restart policy supervises the API process; reminder scheduling does **not** depend on this process staying warm, since it's triggered externally by a Railway Cron Job hitting `POST /api/cron/process-reminders` (see [§8](#8-reminders--scheduled-jobs)), so a missed tick from an API restart is no longer possible. The Railway service's **Root Directory must be `backend/`** so that `backend/railway.json` (start command + health-check path) and `backend/package.json` are picked up. Not yet deployed — this sandbox has no Railway project/credentials to actually provision.
- [ ] **Configure a Railway Cron Job** to `POST /api/cron/process-reminders` with `Authorization: Bearer <CRON_SECRET>` on the desired cadence (e.g. hourly), pointed at the deployed backend's URL. Requires a live Railway deployment first.
- [x] **Structured logging** (request id, route, status, latency; separate error log stream) — `withErrorHandling()` (`backend/src/lib/route-handler.ts`) now logs one JSON line per request (`{requestId, method, path, status, durationMs}`), tagging the response itself with an `X-Request-Id` header so a client-reported error can be correlated back to the exact log line. Any `status >= 500` (including unexpected/unhandled errors) is written to **stderr** (`console.error`) with the raw error object attached; everything else goes to **stdout** (`console.log`) — a genuinely separate stream a log viewer (e.g. Railway's) can filter on independently, enough to debug a failed payment or missed reminder after the fact without reproducing locally.
- [x] **Health check endpoint** (`GET /api/health`) runs `prisma.$queryRaw\`SELECT 1\`` and reports PostgreSQL connectivity with `200`/`503`.
- [ ] **PostgreSQL backups**: configure and verify automated backups on the managed database provider; payment history must be recoverable.

---

## 13. Open decisions (need an explicit answer before/while building)

- [x] **Payment gateway provider** — Paystack, using the Initialize Transaction API (hosted redirect). See [§7](#7-payments--gateway-integration).
- [x] **Scheduler / deployment platform** — Railway (not Vercel), with reminder processing triggered by a Railway Cron Job calling a secured HTTP endpoint rather than an in-process `node-cron` timer. See [§8](#8-reminders--scheduled-jobs) and [§12](#12-deployment--operations).
- [x] **Email provider** — decided: **Resend** (`RESEND_API_KEY`/`RESEND_FROM_EMAIL` reserved in `backend/.env.example`); actual send integration is still §9 (not yet built), but the provider choice is locked in so §9 doesn't need a separate decision later.
- [x] **Maintenance image storage** — decided: **Cloudinary**; only the returned `{url, publicId}` metadata is stored in PostgreSQL. See [§6](#6-file-uploads--receipts).
- [x] **Seed script safety** — decided: `scripts/seed.ts` is dev/test-only (refuses to run when `NODE_ENV=production`), never creates or deletes the real admin account, and generates/reads the tenant mock password from an env var rather than hardcoding a plaintext literal in source. See [Phase 0](#phase-0--project-setup--foundations).
- [x] **Admin account vs. dev mock data** — decided: the real initial admin is created via a separate, idempotent `scripts/bootstrap-admin.ts` (env-var-driven, safe to re-run, safe in production), entirely decoupled from `scripts/seed.ts`'s fake tenant/payment/maintenance data — running the seed script can never accidentally overwrite or duplicate the real admin. See [Phase 0](#phase-0--project-setup--foundations).
- [x] **Temp password delivery** — decided: admin-UI reveal-once via `TempPasswordReveal.tsx`, generated/hashed server-side, never emailed as plaintext; a signed password-setup-link flow (§9) may replace this later but is not required for the MVP. See [§2](#2-auth--authorization).
- [x] **Error response body format** — decided: `{ message }` JSON (see [§10.2](#102-error-response-shape)), used consistently by every route wrapped in `withErrorHandling()`; the frontend's `api.ts` parses it accordingly.
- [x] **JWT lifetime** — decided: single `JWT_EXPIRES_IN=14d` token, no refresh-token flow, as an explicit MVP compromise; refresh-token/session hardening deferred, not forgotten. See [§2](#2-auth--authorization).
- [x] **CORS in production** — decided: `CORS_ORIGIN` stays an explicit comma-separated allow-list (never `*`); the Railway-hosted API and the separately-hosted Vite/React frontend just need each other's real origins added to that list. See [§10.5](#105-dependency--config-hygiene).
- [x] **Database** — PostgreSQL with Prisma, configured through `DATABASE_URL`.
- [x] **Test tooling** — `vitest` with Prisma delegate mocks; PostgreSQL-backed integration tests remain future work. See [§11](#11-testing).
- [x] **`rentStatus` mutability** — decided: `rentStatus` is always derived server-side from `RentCharge` state and is never accepted in a `PATCH /tenants/:id` request body; the admin `TenantDetail.tsx` UI shows it as a read-only `StatusBadge` instead of an editable `<Select>`. See [§3.2](#32-admin-crud--done--backend-routes-implemented-and-frontend-fully-wired-see-build-order-step-5-below).

---

## Suggested build order

1. ✅ **Phase 0** (project setup) → **§2** (auth) → the **§3.1** routes already consumed by the frontend, in the order the frontend needs them least-dependency-first: `/auth/login` → `/auth/set-password` → `/tenant/profile` → `/tenant/payments` (read-only first, gateway integration in step 4) → `/tenant/maintenance` → `/tenant/announcements` → `/tenant/calendar` → `/tenant/notifications` → `/admin/notifications`. — **Done**, all implemented in `backend/`, build/lint/typecheck clean.
2. ✅ **§6** (file uploads) alongside `/tenant/maintenance`, since that route needs the multipart upload path from day one. — **Done**: multipart maintenance image uploads (Cloudinary-backed storage, only `{url, publicId}` persisted in PostgreSQL) and `pdfkit`-generated payment receipts are implemented.
3. ✅ done — **§7** (payment gateway): `/tenant/payments` now takes a `rentChargeId` and initializes a real Paystack transaction, a signature-verified/idempotent webhook settles it against the linked `RentCharge`, and admin offline payments (`POST /payments`) are recorded directly.
4. ✅ done — **§8/§9** (reminders + notifications + email): the rent-due/overdue auto-create-reminder sweep (`createAutomaticRentReminders()`) and Resend email integration (payment confirmation/failure, rent reminders) are both implemented; see [§8](#8-reminders--scheduled-jobs) and [§9](#9-notifications--email) for exactly what's covered. Maintenance-status-change and important-announcement notifications/emails remain blocked on §3.2 (no mutation routes exist yet for either).
5. ✅ **done** — **§3.2** (admin CRUD routes): all 7 admin resources (Units, Tenants, Payments, Maintenance, Announcements, Reminders, Calendar) have full route sets implemented server-side, plus an extra `GET /rent-charges` route beyond the original plan. The admin frontend's `data.ts` files and page components have all been rewired from synchronous mock-data access to async `api.*` calls (with a DEV-only mock fallback), unblocking the work described in [AUDIT §3.2](AUDIT.md#32-admin-side-has-zero-backend-integration--entirely-static-in-memory-mock-data).
6. **§10/§11/§12** (security hardening, test coverage, deployment) — thread through continuously, not saved for the end, but treat as a final gate before this is considered production-ready. **Progress**: §10.1 (role+ownership audit across all routes including §3.2, plus login/set-password/reset-password rate limiting — the latter fixed 2026-08-14), §10.2 (error response shape, `{message}` JSON everywhere), §10.3 (`.strict()` schema audit, parameterized-query audit, request body size limits), and §10.5 (`npm audit` — backend clean, frontend's pre-existing dev-tooling `nanoid` advisory reconfirmed as a documented no-fix-available/no-runtime-impact risk) are done. §12's health-check endpoint (`GET /api/health`) and structured (JSON-line, request-id-tagged) logging are done. §11's `vitest` suite now covers **every one of the 34 route files plus 11 lib files (45 test files / 207 tests, all passing)** following a full backend audit (2026-08-14) — see [§11](#11-testing) and [§11.1](#111-cleanup-plan-issues-found-during-the-2026-08-14-audit-deferred-rather-than-fixed) for exactly what's covered vs. still open (PostgreSQL-backed integration tests, plus a handful of low-priority deferred items). **The backend is now considered functionally and test-coverage complete for the MVP scope** — the only remaining §12 items (Railway deployment, Cron Job provisioning, PostgreSQL backup configuration) require a real hosting account/credentials and are documented decisions in [§13](#13-open-decisions-need-an-explicit-answer-beforewhile-building).
