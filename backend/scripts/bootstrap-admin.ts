// Creates or updates the single real admin account from env vars — kept
// deliberately separate from scripts/seed.ts's fake development data (see
// BACKEND_BUILD_PLAN.md §8/§9). Safe to run repeatedly (idempotent upsert) in
// any environment, including production, since it never deletes data.
// Run with: npm run bootstrap:admin
import 'dotenv/config'
import { prisma } from '../src/lib/prisma'
import { hashPassword, validateNewPassword } from '../src/lib/password'

async function bootstrapAdmin() {
  const email = process.env.ADMIN_EMAIL
  const password = process.env.ADMIN_PASSWORD
  if (!email || !password) {
    console.error('ADMIN_EMAIL and ADMIN_PASSWORD must be set — the real admin password is never hardcoded in source.')
    process.exit(1)
  }
  const passwordError = validateNewPassword(password)
  if (passwordError) {
    console.error(`ADMIN_PASSWORD is invalid: ${passwordError}`)
    process.exit(1)
  }

  const passwordHash = await hashPassword(password)
  const normalizedEmail = email.toLowerCase()
  await prisma.user.upsert({
    where: { email: normalizedEmail },
    create: {
      name: process.env.ADMIN_NAME || 'Admin',
      email: normalizedEmail,
      passwordHash,
      role: 'admin',
      accountStatus: 'active',
      mustChangePassword: false,
    },
    update: {
      name: process.env.ADMIN_NAME || 'Admin',
      passwordHash,
      role: 'admin',
      accountStatus: 'active',
      mustChangePassword: false,
    },
  })

  console.log(`Admin account ready: ${normalizedEmail} (password not logged)`)
}

bootstrapAdmin().catch((err) => {
  console.error(err)
  process.exitCode = 1
}).finally(async () => {
  await prisma.$disconnect()
})
