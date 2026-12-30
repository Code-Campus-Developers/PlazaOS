import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { paymentService } from '../lib/services/paymentService'
import type { TenantPaymentList } from '../lib/services/paymentService'

export function usePayments(page = 1) {
  const queryClient = useQueryClient()
  const query = useQuery<TenantPaymentList>({
    queryKey: ['payments', page],
    queryFn: () => paymentService.list(page),
  })
  const payMutation = useMutation({
    mutationFn: ({ rentChargeId, amount }: { rentChargeId: string; amount: number }) => paymentService.pay(rentChargeId, amount),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['payments'] })
      void queryClient.invalidateQueries({ queryKey: ['profile'] })
    },
  })
  return { ...query, payMutation }
}
