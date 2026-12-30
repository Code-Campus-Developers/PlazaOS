ALTER TABLE "User" ADD COLUMN "archivedAt" TIMESTAMP(3);

CREATE INDEX "User_archivedAt_idx" ON "User"("archivedAt");
