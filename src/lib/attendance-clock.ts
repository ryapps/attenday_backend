import { env } from "../config/env.js";
import prisma from "./prisma.js";

export type AppEnvironment = "development" | "staging" | "production";

export interface AttendanceClockStore {
  read(): Promise<Date | null>;
  set(instant: Date | null): Promise<void>;
  advance(fallback: Date, milliseconds: number): Promise<Date>;
}

export interface AttendanceClock {
  now(): Promise<Date>;
  setSimulatedTime(instant: Date): Promise<Date>;
  advanceSimulatedTime(milliseconds: number): Promise<Date>;
  reset(): Promise<Date>;
  status(): Promise<{
    environment: AppEnvironment;
    simulated: boolean;
    currentTime: string;
    simulatedTime: string | null;
  }>;
}

function createMemoryStore(): AttendanceClockStore {
  let simulatedTime: Date | null = null;
  return {
    async read() {
      return simulatedTime ? new Date(simulatedTime.getTime()) : null;
    },
    async set(instant) {
      simulatedTime = instant ? new Date(instant.getTime()) : null;
    },
    async advance(fallback, milliseconds) {
      simulatedTime = new Date(
        (simulatedTime ?? fallback).getTime() + milliseconds,
      );
      return new Date(simulatedTime.getTime());
    },
  };
}

const databaseStore: AttendanceClockStore = {
  async read() {
    const row = await prisma.attendanceTestClock.findUnique({
      where: { id: "global" },
      select: { simulatedAt: true },
    });
    return row?.simulatedAt ?? null;
  },
  async set(instant) {
    await prisma.attendanceTestClock.upsert({
      where: { id: "global" },
      update: { simulatedAt: instant },
      create: { id: "global", simulatedAt: instant },
    });
  },
  async advance(fallback, milliseconds) {
    const rows = await prisma.$queryRaw<Array<{ simulatedAt: Date }>>`
      INSERT INTO "AttendanceTestClock" ("id", "simulatedAt", "updatedAt")
      VALUES (
        'global',
        ${fallback}::timestamp + (${milliseconds} * INTERVAL '1 millisecond'),
        timezone('UTC', CURRENT_TIMESTAMP)
      )
      ON CONFLICT ("id") DO UPDATE SET
        "simulatedAt" = COALESCE(
          "AttendanceTestClock"."simulatedAt",
          ${fallback}::timestamp
        ) + (${milliseconds} * INTERVAL '1 millisecond'),
        "updatedAt" = timezone('UTC', CURRENT_TIMESTAMP)
      RETURNING "simulatedAt"
    `;
    const instant = rows[0]?.simulatedAt;
    if (!instant || !Number.isFinite(instant.getTime())) {
      throw new Error("Could not advance the shared attendance test clock.");
    }
    return instant;
  },
};

export function createAttendanceClock(options: {
  environment: AppEnvironment;
  enabled: boolean;
  actualNow?: () => Date;
  store?: AttendanceClockStore;
}): AttendanceClock {
  const canSimulate =
    options.environment !== "production" && options.enabled;
  const actualNow = options.actualNow ?? (() => new Date());
  const store = options.store ?? createMemoryStore();

  function getActualTime() {
    const instant = actualNow();
    if (!Number.isFinite(instant.getTime())) {
      throw new Error("Attendance clock returned an invalid instant.");
    }
    return new Date(instant.getTime());
  }

  function assertSimulationAvailable() {
    if (!canSimulate) {
      throw new Error("Simulated attendance time is not enabled.");
    }
  }

  async function getNow() {
    if (canSimulate) {
      const simulatedTime = await store.read();
      if (simulatedTime) {
        if (!Number.isFinite(simulatedTime.getTime())) {
          throw new Error("Shared attendance clock stored an invalid instant.");
        }
        return new Date(simulatedTime.getTime());
      }
    }
    return getActualTime();
  }

  return {
    now: getNow,
    async setSimulatedTime(instant) {
      assertSimulationAvailable();
      if (!Number.isFinite(instant.getTime())) {
        throw new Error("Simulated attendance time must be a valid instant.");
      }
      await store.set(new Date(instant.getTime()));
      return getNow();
    },
    async advanceSimulatedTime(milliseconds) {
      assertSimulationAvailable();
      if (!Number.isSafeInteger(milliseconds) || milliseconds <= 0) {
        throw new Error("Simulated time advance must be a positive duration.");
      }
      const next = await store.advance(getActualTime(), milliseconds);
      if (!Number.isFinite(next.getTime())) {
        throw new Error("Simulated time advance is outside the supported range.");
      }
      return next;
    },
    async reset() {
      assertSimulationAvailable();
      await store.set(null);
      return getNow();
    },
    async status() {
      const simulatedTime = canSimulate ? await store.read() : null;
      const currentTime = simulatedTime ?? getActualTime();
      if (!Number.isFinite(currentTime.getTime())) {
        throw new Error("Attendance clock returned an invalid instant.");
      }
      return {
        environment: options.environment,
        simulated: simulatedTime !== null,
        currentTime: currentTime.toISOString(),
        simulatedTime: simulatedTime?.toISOString() ?? null,
      };
    },
  };
}

export const attendanceClock = createAttendanceClock({
  environment: env.APP_ENV,
  enabled: env.ATTENDANCE_TEST_MODE,
  store: databaseStore,
});
