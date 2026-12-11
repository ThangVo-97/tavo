-- CreateEnum
CREATE TYPE "ParcelStatus" AS ENUM ('WAITING', 'LOADED', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ParcelPayer" AS ENUM ('SENDER', 'RECEIVER');

-- CreateTable
CREATE TABLE "Parcel" (
    "id" SERIAL NOT NULL,
    "orgId" INTEGER NOT NULL,
    "tripId" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "pieces" INTEGER NOT NULL DEFAULT 1,
    "senderName" TEXT NOT NULL,
    "senderPhone" TEXT NOT NULL,
    "receiverName" TEXT NOT NULL,
    "receiverPhone" TEXT NOT NULL,
    "fromStopId" INTEGER,
    "toStopId" INTEGER,
    "fee" INTEGER NOT NULL,
    "payer" "ParcelPayer" NOT NULL,
    "status" "ParcelStatus" NOT NULL DEFAULT 'WAITING',
    "paidAmount" INTEGER NOT NULL DEFAULT 0,
    "refunded" INTEGER NOT NULL DEFAULT 0,
    "payMethod" "PayMethod",
    "paidAt" TIMESTAMP(3),
    "collectedById" INTEGER,
    "loadedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "note" TEXT,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Parcel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Parcel_code_key" ON "Parcel"("code");

-- CreateIndex
CREATE INDEX "Parcel_tripId_idx" ON "Parcel"("tripId");

-- CreateIndex
CREATE INDEX "Parcel_orgId_receiverPhone_idx" ON "Parcel"("orgId", "receiverPhone");

-- CreateIndex
CREATE INDEX "Parcel_orgId_senderPhone_idx" ON "Parcel"("orgId", "senderPhone");

-- AddForeignKey
ALTER TABLE "Parcel" ADD CONSTRAINT "Parcel_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Parcel" ADD CONSTRAINT "Parcel_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Parcel" ADD CONSTRAINT "Parcel_fromStopId_fkey" FOREIGN KEY ("fromStopId") REFERENCES "RouteStop"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Parcel" ADD CONSTRAINT "Parcel_toStopId_fkey" FOREIGN KEY ("toStopId") REFERENCES "RouteStop"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Parcel" ADD CONSTRAINT "Parcel_collectedById_fkey" FOREIGN KEY ("collectedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Parcel" ADD CONSTRAINT "Parcel_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
