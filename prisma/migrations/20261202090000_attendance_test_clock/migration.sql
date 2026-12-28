CREATE TABLE "AttendanceTestClock" (
    "id" TEXT NOT NULL,
    "simulatedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttendanceTestClock_pkey" PRIMARY KEY ("id")
);
