# Plaza OS

Plaza management app with two roles: **Admin** and **Tenant**. See `PRODUCT.md` for the full feature scope before working on anything here — both human contributors and coding agents should read it first.

## Stack

- `frontend/` — React (Vite), Tailwind CSS, React Router
- `backend/` — Next.js (API routes only), PostgreSQL (Prisma)

## Getting Started

```bash
git clone <repo-url>
cd plazaOS

# frontend
cd frontend
npm install
cp .env.example .env      # set VITE_API_BASE_URL
npm run dev

# backend (separate terminal)
cd backend
npm install
cp .env.example .env
npm run dev
```

## Deployment

The two halves deploy to **different** platforms:

| Component | Platform | Root Directory | Build / start |
| --- | --- | --- | --- |
| `frontend/` | **Vercel** (static hosting) | `frontend` | `npm run build` → `frontend/dist` (`frontend/vercel.json`) |
| `backend/` | **Render** (long-running Node process) | `backend` | `npm run build && npm start` → `next start -p $PORT` |
| PostgreSQL | **Supabase** | — | Configure its connection string as `DATABASE_URL` on Render |

The backend runs as a persistent Node service on Render, not as a serverless function. A
separate Render Cron Job must call the secured reminder endpoint; reminders do not run on
their own unless that job is configured.

The halves are wired together by environment variables set on each platform:

- **Frontend (Vercel):** `VITE_API_BASE_URL` = the Render API's public URL + `/api`
  (e.g. `https://plazaos-api.onrender.com/api`). The frontend build **fails** when this
  is missing or empty, so set it on the Vercel project before the first deployment.
- **Backend (Render):** `CORS_ORIGIN` = comma-separated allow-list of browser origins
  allowed to call the API — the local Vite dev origin plus the Vercel frontend's production
  origin (never `*`); `FRONTEND_URL` = the frontend's public base URL, used to build
  password-reset links. Set `DATABASE_URL`, `JWT_SECRET`, and `CRON_SECRET` privately in
  the Render service environment. Add `RESEND_API_KEY` and `RESEND_FROM_EMAIL` to enable
  transactional emails; configure Paystack and Cloudinary keys to enable those integrations.

Create a **Render Cron Job** using this repository with root directory `backend/`, a daily
schedule, and command:

```bash
curl --fail-with-body --request POST "$API_BASE_URL/cron/process-reminders" \
  --header "Authorization: Bearer $CRON_SECRET"
```

Set `API_BASE_URL` on that job to the backend URL ending in `/api`, and set the same strong
`CRON_SECRET` on both the web service and the Cron Job. Configure database backups in
Supabase. The health check targets `GET /api/health`.

Never commit a `.env` file — only `.env.example` is tracked. Set `DATABASE_URL` privately
in the local environment and Render service settings.

## Folder Structure

```
frontend/
  src/
    components/       shared UI kit (Button, Card, StatusBadge, Input, Modal, Table)
    context/          AuthContext and other app-wide state
    routes/
      admin/          admin-only screens
      tenant/         tenant-only screens
    lib/              API client and utilities
backend/
  src/app/api/        Next.js API routes
```

Do not build role-specific screens outside `routes/admin` or `routes/tenant`. Do not duplicate shared components inside a role folder — if something is needed by both roles, it belongs in `components/`.

## Design System

Full palette, typography, spacing, and component rules live in the shared design guide (`DESIGN.md` if included in this repo, or ask in the team channel for the latest PDF). Key rules:

- Use only the colors, fonts, and spacing values defined in `frontend/tailwind.config.js` — no hardcoded hex codes or arbitrary pixel values
- Status is always paired with a label or icon, never shown by color alone
- Font is Inter throughout
- Minimum tap target size is 44x44px

## Branching & Workflow

- `main` is protected — no direct pushes, everything goes through a PR
- Branch naming: `feature/<short-description>`, e.g. `feature/admin-units`, `feature/tenant-payments`
- Commit in small, logical chunks with conventional commit messages (`feat:`, `fix:`, `setup:`, `chore:`)
- Every PR needs at least one review before merging, including between just two contributors

## Build Order

1. **Foundation (build once, shared by everyone):** project setup, Tailwind config, shared UI kit, auth + protected routing, shared app shell. This must be merged to `main` before any role-specific work starts.
2. **Admin routes and Tenant routes** are then built independently by different contributors, on top of the shared foundation. See `PRODUCT.md` for the full route map.

If you're an AI coding agent working in this repo: read `PRODUCT.md` fully before generating code, follow the folder structure above exactly, use only the design tokens in `frontend/tailwind.config.js`, and do not introduce new roles, routes, or features beyond what `PRODUCT.md` describes. If something is ambiguous, leave a `TODO` comment rather than guessing.

## Contributors

- Backend: 3 contributors
- Frontend: 2 contributors
