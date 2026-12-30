import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migration = readFileSync(
  new URL('../../../prisma/migrations/20261228170000_partial_quarterly_payments/migration.sql', import.meta.url),
  'utf8',
)
const activePaymentIndex = migration.match(
  /CREATE UNIQUE INDEX "Payment_one_pending_per_rent_charge_key"[\s\S]*?;/,
)?.[0]

describe('active payment uniqueness migration', () => {
  it('creates a unique index for a rent charge', () => {
    expect(activePaymentIndex).toContain('CREATE UNIQUE INDEX')
    expect(activePaymentIndex).toContain('ON "Payment"("rentChargeId")')
  })

  it('does not constrain payments without a linked rent charge', () => {
    expect(activePaymentIndex).toMatch(/WHERE "rentChargeId" IS NOT NULL/)
  })

  it('allows completed partial payments but only one pending gateway payment', () => {
    expect(activePaymentIndex).toMatch(/"status" = 'pending'/)
  })

  it('allows failed and refunded payments to be retried', () => {
    expect(activePaymentIndex).not.toContain("'failed'")
    expect(activePaymentIndex).not.toContain("'refunded'")
  })
})
