import { api } from '../api'

export type RentChargeStatus = 'upcoming' | 'due' | 'overdue' | 'paid'

export interface RentCharge {
  id: string
  period: string
  amount: number
  amountPaid: number
  balance: number
  dueDate: string
  status: RentChargeStatus
}

export function getRentChargeSummary(charges: RentCharge[]): { nextDue?: RentCharge; balance: number } {
  const unpaid = charges.filter((charge) => charge.status !== 'paid')
  const nextDue = unpaid.slice().sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]
  return {
    nextDue,
    balance: unpaid
      .filter((charge) => charge.status === 'due' || charge.status === 'overdue')
      .reduce((sum, charge) => sum + charge.balance, 0),
  }
}

export const rentChargeService = {
  async list(): Promise<{ data: RentCharge[] }> {
    return api.get('/tenant/rent-charges')
  },
}
