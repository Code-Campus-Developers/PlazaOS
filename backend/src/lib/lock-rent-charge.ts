import type { Prisma } from '@prisma/client'

/** Serialize balance-changing payment operations for one rent charge. */
export async function lockRentCharge(tx: Prisma.TransactionClient, rentChargeId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "RentCharge" WHERE "id" = ${rentChargeId} FOR UPDATE`
}
