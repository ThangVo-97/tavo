-- CreateEnum
CREATE TYPE "Salutation" AS ENUM ('ANH', 'CHI');

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "salutation" "Salutation";
