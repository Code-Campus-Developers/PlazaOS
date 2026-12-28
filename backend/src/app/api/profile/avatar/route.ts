import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { saveProfileImage } from '@/lib/uploads'
import { withErrorHandling, requireAuth, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

export const POST = withErrorHandling(async (request: NextRequest) => {
  const auth = requireAuth(request)
  const formData = await request.formData().catch(() => null)
  const file = formData?.get('file')
  if (!(file instanceof File)) throw new ApiError('Choose a profile photo to upload', 400)

  const uploaded = await saveProfileImage(file)
  const user = await prisma.user.update({
    where: { id: auth.sub },
    data: { profileImageUrl: uploaded.url },
    select: { profileImageUrl: true },
  })

  return NextResponse.json(user)
})
