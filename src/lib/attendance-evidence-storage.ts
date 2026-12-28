import { S3Client } from "@aws-sdk/client-s3";
import { env } from "../config/env.js";
import { HttpError } from "./http-error.js";

type AttendanceStorageEnvironment = Pick<
  typeof env,
  | "ATTENDANCE_R2_ENDPOINT"
  | "ATTENDANCE_R2_BUCKET"
  | "ATTENDANCE_R2_ACCESS_KEY_ID"
  | "ATTENDANCE_R2_SECRET_ACCESS_KEY"
  | "R2_BUCKET"
  | "R2_ACCESS_KEY_ID"
  | "R2_SECRET_ACCESS_KEY"
>;

export function resolveAttendanceEvidenceStorageConfig(
  configuration: AttendanceStorageEnvironment = env,
) {
  const {
    ATTENDANCE_R2_ENDPOINT: endpoint,
    ATTENDANCE_R2_BUCKET: bucket,
    ATTENDANCE_R2_ACCESS_KEY_ID: accessKeyId,
    ATTENDANCE_R2_SECRET_ACCESS_KEY: secretAccessKey,
    R2_BUCKET: publicBucket,
    R2_ACCESS_KEY_ID: publicAccessKeyId,
    R2_SECRET_ACCESS_KEY: publicSecretAccessKey,
  } = configuration;

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new HttpError(
      503,
      "Penyimpanan bukti absensi belum dikonfigurasi.",
    );
  }

  if (
    bucket === publicBucket ||
    accessKeyId === publicAccessKeyId ||
    secretAccessKey === publicSecretAccessKey
  ) {
    throw new HttpError(
      503,
      "Penyimpanan bukti absensi harus menggunakan bucket dan kredensial terpisah.",
    );
  }

  return { endpoint, bucket, accessKeyId, secretAccessKey };
}

let client: S3Client | undefined;
let configuredBucket: string | undefined;

export function getAttendanceEvidenceStorage() {
  const configuration = resolveAttendanceEvidenceStorageConfig();
  if (configuredBucket && configuredBucket !== configuration.bucket) {
    throw new HttpError(
      503,
      "Konfigurasi bucket bukti absensi berubah selama proses berjalan.",
    );
  }
  client ??= new S3Client({
    region: "auto",
    endpoint: configuration.endpoint,
    credentials: {
      accessKeyId: configuration.accessKeyId,
      secretAccessKey: configuration.secretAccessKey,
    },
  });
  configuredBucket = configuration.bucket;
  return { client, bucket: configuredBucket };
}
