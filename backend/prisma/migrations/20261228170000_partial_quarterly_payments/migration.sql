ALTER TABLE "Lease" ADD COLUMN "billingFrequency" TEXT NOT NULL DEFAULT 'annual';

DROP INDEX IF EXISTS "Payment_one_live_per_rent_charge_key";

CREATE UNIQUE INDEX "Payment_one_pending_per_rent_charge_key"
ON "Payment"("rentChargeId")
WHERE "rentChargeId" IS NOT NULL AND "status" = 'pending';
