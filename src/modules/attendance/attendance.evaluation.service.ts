import * as evaluationRepository from "./attendance.evaluation.repository.js";
import { attendanceClock } from "../../lib/attendance-clock.js";

export interface AttendanceEvaluationSummary {
  processed: number;
  absentCreated: number;
  absentUpdated: number;
  incompleteUpdated: number;
  skipped: number;
  failed: number;
}

export interface AttendanceEvaluationRepository {
  findCandidateAssignmentIds(
    now: Date,
    after: { id: string; endsAt: Date } | null,
    limit: number,
    testOnly?: boolean,
  ): Promise<Array<{ id: string; endsAt: Date }>>;
  evaluateAssignment(
    assignmentId: string,
    now: Date,
  ): Promise<evaluationRepository.EvaluationOutcome>;
  isUniqueConstraintError(error: unknown): boolean;
  isTransactionConflictError(error: unknown): boolean;
}

const defaultBatchSize = 100;
const maximumBatchSize = 500;

function errorMetadata(error: unknown) {
  if (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return { errorType: error.name, errorCode: error.code };
  }
  return {
    errorType: error instanceof Error ? error.name : "UnknownError",
  };
}

export async function runAttendanceEvaluation(
  now: Date | undefined = undefined,
  options: {
    batchSize?: number;
    executionId?: string;
    testOnly?: boolean;
    repository?: AttendanceEvaluationRepository;
  } = {},
): Promise<AttendanceEvaluationSummary> {
  const evaluationTime = now ?? (await attendanceClock.now());
  const batchSize = Math.min(
    maximumBatchSize,
    Math.max(1, Math.floor(options.batchSize ?? defaultBatchSize)),
  );
  const executionId = options.executionId ?? "direct-execution";
  const repository =
    options.repository ?? evaluationRepository;
  const summary: AttendanceEvaluationSummary = {
    processed: 0,
    absentCreated: 0,
    absentUpdated: 0,
    incompleteUpdated: 0,
    skipped: 0,
    failed: 0,
  };
  let after: { id: string; endsAt: Date } | null = null;

  while (true) {
    const assignments = await repository.findCandidateAssignmentIds(
      evaluationTime,
      after,
      batchSize,
      options.testOnly,
    );
    if (assignments.length === 0) break;

    for (const assignment of assignments) {
      after = assignment;
      try {
        const outcome = await repository.evaluateAssignment(
          assignment.id,
          evaluationTime,
        );
        if (outcome === "skipped") {
          summary.skipped++;
          continue;
        }
        summary.processed++;
        if (outcome === "absent-created") summary.absentCreated++;
        if (outcome === "absent-updated") summary.absentUpdated++;
        if (outcome === "incomplete-updated") summary.incompleteUpdated++;
      } catch (error) {
        if (
          repository.isUniqueConstraintError(error) ||
          repository.isTransactionConflictError(error)
        ) {
          summary.skipped++;
          continue;
        }
        summary.failed++;
        console.error(
          JSON.stringify({
            event: "attendance_evaluation_record_failed",
            executionId,
            ...errorMetadata(error),
          }),
        );
      }
    }

    if (assignments.length < batchSize) break;
  }

  return summary;
}
