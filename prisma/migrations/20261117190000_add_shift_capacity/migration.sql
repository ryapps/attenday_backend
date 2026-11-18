-- AlterTable
ALTER TABLE "Shift"
ADD COLUMN "capacity" INTEGER NOT NULL DEFAULT 1;

-- Prevent invalid capacity values for existing and future rows.
ALTER TABLE "Shift"
ADD CONSTRAINT "Shift_capacity_check" CHECK ("capacity" >= 1);
