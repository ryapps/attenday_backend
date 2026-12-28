import assert from "node:assert/strict";
import { test } from "node:test";
import {
  runAttendanceEvaluation,
  type AttendanceEvaluationRepository,
} from "../src/modules/attendance/attendance.evaluation.service.js";

test("evaluation proceeds through batches when an individual assignment fails", async () => {
  const ids = ["assignment-a", "assignment-b", "assignment-c"];
  const endsAt = new Date("2026-01-01T00:00:00.000Z");
  const repository: AttendanceEvaluationRepository = {
    async findCandidateAssignmentIds(_now, after, limit) {
      return ids
        .filter((id) => !after || id > after.id)
        .slice(0, limit)
        .map((id) => ({ id, endsAt }));
    },
    async evaluateAssignment(id) {
      if (id === "assignment-a") throw new Error("synthetic failure");
      if (id === "assignment-b") return "absent-created";
      return "incomplete-updated";
    },
    isUniqueConstraintError: () => false,
    isTransactionConflictError: () => false,
  };
  const errors: string[] = [];
  const originalError = console.error;
  console.error = (message?: unknown) => errors.push(String(message));
  try {
    const summary = await runAttendanceEvaluation(new Date(), {
      batchSize: 1,
      executionId: "unit-run",
      repository,
    });
    assert.deepEqual(summary, {
      processed: 2,
      absentCreated: 1,
      absentUpdated: 0,
      incompleteUpdated: 1,
      skipped: 0,
      failed: 1,
    });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /attendance_evaluation_record_failed/);
    assert.doesNotMatch(errors[0], /assignment-a/);
  } finally {
    console.error = originalError;
  }
});

test("unique conflicts are treated as safe skips rather than failed records", async () => {
  const repository: AttendanceEvaluationRepository = {
    async findCandidateAssignmentIds(_now, after) {
      return after
        ? []
        : [{ id: "assignment-conflict", endsAt: new Date() }];
    },
    async evaluateAssignment() {
      throw Object.assign(new Error("duplicate assignment"), {
        code: "P2002",
      });
    },
    isUniqueConstraintError(error) {
      return (
        error instanceof Error &&
        "code" in error &&
        error.code === "P2002"
      );
    },
    isTransactionConflictError: () => false,
  };
  const summary = await runAttendanceEvaluation(new Date(), { repository });
  assert.equal(summary.skipped, 1);
  assert.equal(summary.failed, 0);
});
