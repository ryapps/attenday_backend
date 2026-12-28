ALTER TABLE "Organization"
ADD COLUMN "worksiteLatitude" DECIMAL(10,7),
ADD COLUMN "worksiteLongitude" DECIMAL(10,7);

ALTER TABLE "Organization"
ADD CONSTRAINT "Organization_worksite_coordinates_pair"
CHECK (
  ("worksiteLatitude" IS NULL AND "worksiteLongitude" IS NULL)
  OR
  ("worksiteLatitude" IS NOT NULL AND "worksiteLongitude" IS NOT NULL)
),
ADD CONSTRAINT "Organization_worksite_latitude_range"
CHECK (
  "worksiteLatitude" IS NULL
  OR ("worksiteLatitude" >= -90 AND "worksiteLatitude" <= 90)
),
ADD CONSTRAINT "Organization_worksite_longitude_range"
CHECK (
  "worksiteLongitude" IS NULL
  OR ("worksiteLongitude" >= -180 AND "worksiteLongitude" <= 180)
);

ALTER TABLE "Attendance"
ADD COLUMN "workDate" DATE,
ADD COLUMN "scheduledStartsAt" TIMESTAMP(3),
ADD COLUMN "scheduledEndsAt" TIMESTAMP(3),
ADD COLUMN "checkInAccuracyM" DECIMAL(6,2),
ADD COLUMN "checkOutAccuracyM" DECIMAL(6,2),
ADD COLUMN "checkInPhotoKey" TEXT,
ADD COLUMN "checkOutPhotoKey" TEXT;

UPDATE "Attendance" a
SET
  "workDate" = sa."workDate",
  "scheduledStartsAt" = sa."startsAt",
  "scheduledEndsAt" = sa."endsAt"
FROM "ShiftAssignment" sa
WHERE a."assignmentId" = sa."id"
  AND a."organizationId" = sa."organizationId"
  AND a."employeeId" = sa."employeeId";

ALTER TABLE "Attendance"
ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "Attendance"
ADD CONSTRAINT "Attendance_check_in_coordinates_pair"
CHECK (
  ("checkInLat" IS NULL AND "checkInLng" IS NULL)
  OR ("checkInLat" IS NOT NULL AND "checkInLng" IS NOT NULL)
),
ADD CONSTRAINT "Attendance_check_out_coordinates_pair"
CHECK (
  ("checkOutLat" IS NULL AND "checkOutLng" IS NULL)
  OR ("checkOutLat" IS NOT NULL AND "checkOutLng" IS NOT NULL)
),
ADD CONSTRAINT "Attendance_check_in_latitude_range"
CHECK (
  "checkInLat" IS NULL
  OR ("checkInLat" >= -90 AND "checkInLat" <= 90)
),
ADD CONSTRAINT "Attendance_check_in_longitude_range"
CHECK (
  "checkInLng" IS NULL
  OR ("checkInLng" >= -180 AND "checkInLng" <= 180)
),
ADD CONSTRAINT "Attendance_check_out_latitude_range"
CHECK (
  "checkOutLat" IS NULL
  OR ("checkOutLat" >= -90 AND "checkOutLat" <= 90)
),
ADD CONSTRAINT "Attendance_check_out_longitude_range"
CHECK (
  "checkOutLng" IS NULL
  OR ("checkOutLng" >= -180 AND "checkOutLng" <= 180)
),
ADD CONSTRAINT "Attendance_check_in_accuracy_nonnegative"
CHECK ("checkInAccuracyM" IS NULL OR "checkInAccuracyM" >= 0),
ADD CONSTRAINT "Attendance_check_out_accuracy_nonnegative"
CHECK ("checkOutAccuracyM" IS NULL OR "checkOutAccuracyM" >= 0),
ADD CONSTRAINT "Attendance_check_in_photo_key_private"
CHECK (
  "checkInPhotoKey" IS NULL
  OR (
    "checkInPhotoKey" NOT ILIKE 'http://%'
    AND "checkInPhotoKey" NOT ILIKE 'https://%'
  )
),
ADD CONSTRAINT "Attendance_check_out_photo_key_private"
CHECK (
  "checkOutPhotoKey" IS NULL
  OR (
    "checkOutPhotoKey" NOT ILIKE 'http://%'
    AND "checkOutPhotoKey" NOT ILIKE 'https://%'
  )
);

CREATE INDEX "Attendance_organizationId_workDate_idx"
ON "Attendance"("organizationId", "workDate");

CREATE INDEX "Attendance_employeeId_workDate_idx"
ON "Attendance"("employeeId", "workDate");
