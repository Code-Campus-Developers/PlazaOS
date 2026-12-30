type PaystackPopupInstance = { resumeTransaction: (accessCode: string) => void }
type PaystackPopupConstructor = new () => PaystackPopupInstance

declare global {
  interface Window {
    PaystackPop?: PaystackPopupConstructor
  }
}

let scriptLoad: Promise<void> | null = null

export async function loadPaystackPopup(): Promise<void> {
  if (!window.PaystackPop) {
    scriptLoad ??= new Promise<void>((resolve, reject) => {
      const existing = document.getElementById('paystack-inline-v2') as HTMLScriptElement | null
      const script = existing ?? document.createElement('script')
      script.id = 'paystack-inline-v2'
      script.src = 'https://js.paystack.co/v2/inline.js'
      script.async = true
      script.onload = () => resolve()
      script.onerror = () => reject(new Error('Paystack checkout could not be loaded. Check your connection and try again.'))
      if (!existing) document.head.appendChild(script)
    }).catch((error: unknown) => {
      scriptLoad = null
      throw error
    })
    await scriptLoad
  }
}

export async function openPaystackPopup(accessCode: string): Promise<void> {
  await loadPaystackPopup()
  if (!window.PaystackPop) throw new Error('Paystack checkout is unavailable. Please try again.')
  new window.PaystackPop().resumeTransaction(accessCode)
}
