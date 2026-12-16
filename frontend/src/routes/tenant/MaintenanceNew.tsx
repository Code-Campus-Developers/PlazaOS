import { useForm } from 'react-hook-form'
import { useMemo, useState } from 'react'
import { Button, Card, Input, Select, Text, Spinner } from '../../components'
import { useMaintenance } from '../../hooks/useMaintenance'
import { useNavigate } from 'react-router-dom'
import type { MaintenancePriority } from '../../lib/services/maintenanceService'

type FormValues = { title: string; description: string; priority: MaintenancePriority }

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024 // 5MB
const MAX_IMAGES = 5

export function MaintenanceNew() {
  const { register, handleSubmit, formState } = useForm<FormValues>({
    defaultValues: { priority: 'medium' },
  })
  const [images, setImages] = useState<File[]>([])
  const [imageError, setImageError] = useState<string | null>(null)
  const { create } = useMaintenance()
  const navigate = useNavigate()

  const previewUrls = useMemo(() => images.map((file) => URL.createObjectURL(file)), [images])

  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  async function onSubmit(values: FormValues) {
    setErrorMessage(null)
    setSuccessMessage(null)
    const payload = { ...values, images }
    try {
      await create.mutateAsync(payload)
      setSuccessMessage('Maintenance request submitted.')
      // Prevent duplicate submissions briefly and then navigate back
      setTimeout(() => navigate('/tenant/maintenance'), 700)
    } catch (err) {
      console.error(err)
      setErrorMessage(err instanceof Error ? err.message : 'Submission failed. Please try again.')
    }
  }

  function handleFiles(files: FileList | null) {
    if (!files) return
    setImageError(null)
    const arr = Array.from(files)

    const invalidType = arr.find((f) => !f.type.startsWith('image/'))
    if (invalidType) {
      setImageError(`"${invalidType.name}" isn't an image file.`)
      return
    }
    const tooLarge = arr.find((f) => f.size > MAX_IMAGE_SIZE_BYTES)
    if (tooLarge) {
      setImageError(`"${tooLarge.name}" is larger than 5MB.`)
      return
    }
    if (images.length + arr.length > MAX_IMAGES) {
      setImageError(`You can attach up to ${MAX_IMAGES} images.`)
      return
    }

    setImages((prev) => [...prev, ...arr])
  }

  const isSubmitting = create.isPending

  return (
    <div className="mx-auto w-full max-w-7xl">
      <Text variant="h1" className="mb-6 border-b-2 border-app-ink/15 pb-5">New Maintenance Request</Text>
      <Card className="mt-4 max-w-3xl">
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
          <Input
            label="Title"
            {...register('title', { required: 'Title is required.' })}
            disabled={isSubmitting}
            error={formState.errors.title?.message}
          />
          <Input
            label="Description"
            {...register('description', { required: 'Description is required.' })}
            disabled={isSubmitting}
            error={formState.errors.description?.message}
          />
          <Select
            label="Priority"
            options={[
              { value: 'low', label: 'Low' },
              { value: 'medium', label: 'Medium' },
              { value: 'high', label: 'High' },
              { value: 'urgent', label: 'Urgent' },
            ]}
            {...register('priority', { required: true })}
            disabled={isSubmitting}
            className="w-[242px] max-w-full"
          />

          <div>
            <label className="text-[13px] font-semibold text-app-ink">Images</label>
            <input
              type="file"
              multiple
              accept="image/*"
              onChange={(e) => handleFiles(e.target.files)}
              className="mt-2 w-full text-sm"
              disabled={isSubmitting || images.length >= MAX_IMAGES}
            />
            <div className="mt-2 flex flex-wrap gap-2">
              {previewUrls.map((src, i) => (
                <img key={i} src={src} alt={`preview-${i}`} className="h-20 w-20 flex-none rounded-md border-2 border-app-ink/20 object-cover" />
              ))}
            </div>
            {imageError ? (
              <Text variant="bodySmall" className="mt-2 text-danger">
                {imageError}
              </Text>
            ) : (
              <Text variant="bodySmall" className="mt-2 text-slate-500">
                Up to {MAX_IMAGES} images, 5 MB each.
              </Text>
            )}
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Spinner label="Submitting request…" size={14} /> : 'Submit'}
            </Button>
          </div>

          {errorMessage ? <Text variant="bodySmall" className="text-danger">{errorMessage}</Text> : null}
          {successMessage ? <Text variant="bodySmall" className="text-success">{successMessage}</Text> : null}
        </form>
      </Card>
    </div>
  )
}
