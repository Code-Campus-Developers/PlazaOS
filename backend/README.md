Plaza OS's backend is a Next.js API-only service using Prisma and PostgreSQL.

## Getting Started

```bash
npm install
npm run db:generate
npm run dev
```

The API is available at `http://localhost:4000/api`. Copy `.env.example` to `.env` and set
the local database connection before using data-backed routes.

## Deployment

The API is deployed to **Render** as a persistent Node web service. PostgreSQL is hosted by
**Supabase**. The frontend is deployed separately to Vercel.

- **Root directory:** `backend/`
- **Build command:** `npm install && npm run build`
- **Start command:** `npm start` — the server listens on the host's `PORT` and falls back to
  `4000` locally.
- **Health check:** `GET /api/health` (unauthenticated; reports PostgreSQL connectivity)
- **Database:** set the Supabase PostgreSQL connection string as `DATABASE_URL` in Render.

## PostgreSQL setup

The Prisma schema is in `prisma/schema.prisma`. Apply checked-in migrations with
`npm run db:deploy`; for a new environment, then create the real admin account with
`npm run bootstrap:admin`. The application data has been migrated to PostgreSQL; runtime
services use Prisma and `DATABASE_URL`.

Automatic reminders require a separate Render Cron Job. Set its `API_BASE_URL` to the
backend URL ending in `/api`, and configure a strong `CRON_SECRET` on both the Cron Job and
the web service. Run this command on the desired schedule:

```bash
curl --fail-with-body --request POST "$API_BASE_URL/cron/process-reminders" \
  --header "Authorization: Bearer $CRON_SECRET"
```

Set the remaining environment variables from `.env.example` in Render, including the
frontend production origin in `CORS_ORIGIN` and the frontend's public base URL in
`FRONTEND_URL`. Add provider keys (`RESEND_API_KEY`, Paystack, Cloudinary) in the Render
dashboard to enable email, online payments, and image uploads. Never commit real credentials.

## API Routes

This directory contains example API routes for the headless API app.

For more details, see [route.js file convention](https://nextjs.org/docs/app/api-reference/file-conventions/route).
