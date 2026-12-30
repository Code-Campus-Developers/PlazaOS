import { describe, expect, it } from 'vitest'
import { getRentChargeSummary, type RentCharge } from './rentChargeService'

const charge = (id: string, dueDate: string, status: RentCharge['status'], amount: number): RentCharge => ({
  id,
  period: '2026-01-01 to 2026-12-31',
  amount,
  amountPaid: 0,
  balance: amount,
  dueDate,
  status,
})

describe('getRentChargeSummary', () => {
  it('uses the earliest unpaid charge and sums due balances without future charges', () => {
    const summary = getRentChargeSummary([
      charge('upcoming', '2027-01-01', 'upcoming', 1200),
      charge('overdue', '2026-01-01', 'overdue', 800),
      charge('paid', '2025-01-01', 'paid', 500),
    ])

    expect(summary.nextDue?.id).toBe('overdue')
    expect(summary.balance).toBe(800)
  })

  it('returns no next due date and zero balance when everything is paid', () => {
    const summary = getRentChargeSummary([charge('paid', '2025-01-01', 'paid', 500)])

    expect(summary).toEqual({ nextDue: undefined, balance: 0 })
  })
})
