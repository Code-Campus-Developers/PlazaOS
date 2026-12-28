import { ApiError } from './api-error'
import { uploadMaintenanceImage, uploadProfileImage, type UploadedImage } from './cloudinary'

// Images are stored in Cloudinary, not on local disk/S3 — only the resulting
// URL/public id is persisted in PostgreSQL (see BACKEND_BUILD_PLAN.md §6).
const MAX_FILE_BYTES = 5 * 1024 * 1024
const MAX_FILES = 5

/** Sniffs the actual file content (not the client-supplied MIME type) for jpeg/png/webp magic bytes. */
function isSupportedImage(buffer: Buffer): boolean {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return true
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return true
  return false
}

export async function saveMaintenanceImages(files: File[]): Promise<UploadedImage[]> {
  if (files.length > MAX_FILES) throw new ApiError(`You can attach up to ${MAX_FILES} images`, 400)

  const uploads: UploadedImage[] = []
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES) throw new ApiError(`"${file.name}" is larger than 5MB`, 400)

    const buffer = Buffer.from(await file.arrayBuffer())
    if (!isSupportedImage(buffer)) throw new ApiError(`"${file.name}" isn't a supported image type (jpeg, png, webp)`, 400)

    try {
      uploads.push(await uploadMaintenanceImage(buffer))
    } catch (error) {
      console.error('Maintenance image upload failed', error)
      const status =
        typeof error === 'object' && error !== null && 'http_code' in error && typeof error.http_code === 'number'
          ? error.http_code
          : undefined
      if (status === 403) {
        throw new ApiError(
          'Cloudinary denied the image upload (403). The API credentials authenticate, but the Cloudinary account or upload restrictions are blocking uploads. Check the account status and upload permissions.',
          502,
        )
      }
      throw new ApiError('Image upload failed. Check Cloudinary configuration and try again.', 502)
    }
  }
  return uploads
}

export async function saveProfileImage(file: File): Promise<UploadedImage> {
  if (file.size > MAX_FILE_BYTES) throw new ApiError('Profile photo must be 5MB or smaller', 400)

  const buffer = Buffer.from(await file.arrayBuffer())
  if (!isSupportedImage(buffer)) throw new ApiError('Profile photo must be a JPEG, PNG, or WebP image', 400)

  try {
    return await uploadProfileImage(buffer)
  } catch (error) {
    console.error('Profile image upload failed', error)
    const status =
      typeof error === 'object' && error !== null && 'http_code' in error && typeof error.http_code === 'number'
        ? error.http_code
        : undefined
    if (status === 403) {
      throw new ApiError('Cloudinary denied the upload. Check the account and upload permissions.', 502)
    }
    throw new ApiError('Profile photo upload failed. Check Cloudinary configuration and try again.', 502)
  }
}
