import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { adminNotificationService } from '../lib/services/adminNotificationService'

export function useAdminNotifications(enabled = true) {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: ['admin-notifications'],
    queryFn: () => adminNotificationService.list(),
    enabled,
    refetchInterval: enabled ? 30_000 : false,
  })
  const markRead = useMutation({
    mutationFn: (id: string) => adminNotificationService.markRead(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-notifications'] }),
  })
  const markAll = useMutation({
    mutationFn: () => adminNotificationService.markAllRead(),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-notifications'] }),
  })
  return { ...query, markRead, markAll }
}
