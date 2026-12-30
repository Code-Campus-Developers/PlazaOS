import 'dotenv/config'
import { randomUUID } from 'node:crypto'
import { initializeTransaction } from '../src/lib/paystack'

async function main() {
  if (!process.env.PAYSTACK_SECRET_KEY?.startsWith('sk_test_')) {
    throw new Error('This check only runs with a Paystack test secret key (sk_test_...).')
  }

  const transaction = await initializeTransaction({
    email: 'paystack-popup-check@example.com',
    amount: 100,
    reference: `plazaos-popup-check-${randomUUID()}`,
    callbackUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/tenant/payments`,
    metadata: { purpose: 'popup-integration-check' },
  })

  if (!transaction.access_code) throw new Error('Paystack did not return a popup access code.')
  console.log('Paystack test-mode initialization passed. Popup access code received; no payment was charged.')
}

main().catch((error) => {
  console.error('Paystack popup check failed:', error instanceof Error ? error.message : 'Unknown error')
  process.exitCode = 1
})
