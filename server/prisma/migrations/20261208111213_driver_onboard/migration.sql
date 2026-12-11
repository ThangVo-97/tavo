-- CreateEnum
CREATE TYPE "IncidentKind" AS ENUM ('BREAKDOWN', 'TRAFFIC', 'ACCIDENT', 'OTHER');

-- AlterEnum
ALTER TYPE "Channel" ADD VALUE 'ONBOARD';

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "noShowAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "TripIncident" (
    "id" SERIAL NOT NULL,
    "orgId" INTEGER NOT NULL,
    "tripId" INTEGER NOT NULL,
    "kind" "IncidentKind" NOT NULL,
    "note" TEXT,
    "reportedById" INTEGER NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TripIncident_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TripIncident_tripId_idx" ON "TripIncident"("tripId");

-- AddForeignKey
ALTER TABLE "TripIncident" ADD CONSTRAINT "TripIncident_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripIncident" ADD CONSTRAINT "TripIncident_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
