import { api } from '../api'
import type { PaymentStatus } from '../types'

export type { PaymentStatus }

export const DEFAULT_PAGE_SIZE = 10

export interface Payment {
  id: string
  amount: number
  date: string
  method?: string
  status: PaymentStatus
  receiptUrl?: string
}

export interface TenantPaymentList {
  data: Payment[]
  total: number
  statusCounts: Record<PaymentStatus, number>
}

export const paymentService = {
  async list(page = 1, pageSize = DEFAULT_PAGE_SIZE): Promise<TenantPaymentList>
  {
    return api.get(`/tenant/payments?page=${page}&pageSize=${pageSize}`)
  },

  async get(id: string): Promise<Payment> {
    return api.get(`/tenant/payments/${id}`)
  },

  async pay(rentChargeId: string, amount: number): Promise<{ success: boolean; id: string; reference: string; accessCode: string }>
  {
    return api.post('/tenant/payments', { rentChargeId, amount })
  },

  async verify(reference: string): Promise<{ id: string; status: PaymentStatus }> {
    return api.get(`/tenant/payments/verify?reference=${encodeURIComponent(reference)}`)
  },

  async emailReceipt(id: string): Promise<{ success: boolean }> {
    return api.post(`/tenant/payments/${id}/receipt/email`)
  },

  async downloadHistory(): Promise<void> {
    await api.download('/tenant/payments/export', 'plazaos-payment-history.csv')
  },
}
