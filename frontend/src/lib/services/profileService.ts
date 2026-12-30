import { api } from '../api'

export interface Profile {
  id: string
  name: string
  email: string
  phone?: string
  profileImageUrl?: string | null
  role?: 'admin' | 'tenant'
  unit?: string
  leaseStart?: string
  leaseEnd?: string
  monthlyRent?: number
  billingFrequency?: 'annual' | 'quarterly'
}

export interface UpdateProfileInput {
  name?: string
  phone?: string
}

export const profileService = {
  async getProfile(): Promise<Profile> {
    return api.get<Profile>('/profile')
  },

  async updateProfile(input: UpdateProfileInput): Promise<Profile> {
    return api.patch<Profile>('/profile', input)
  },

  async uploadAvatar(file: File): Promise<{ profileImageUrl: string }> {
    const form = new FormData()
    form.append('file', file)
    return api.post<{ profileImageUrl: string }>('/profile/avatar', form)
  },
}
