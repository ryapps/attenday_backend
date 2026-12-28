import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { env } from "../src/config/env.js";
import { resolveAttendanceEvidenceStorageConfig } from "../src/lib/attendance-evidence-storage.js";

async function main() {
  if (!process.argv.includes("--confirm-non-production")) {
    throw new Error(
      "Pass --confirm-non-production only after confirming the target bucket is non-production.",
    );
  }

  const config = resolveAttendanceEvidenceStorageConfig();
  if (!/(?:dev|test|staging|nonprod)/i.test(config.bucket)) {
    throw new Error(
      "Verification requires a bucket name containing dev, test, staging, or nonprod.",
    );
  }
  if (
    !new URL(config.endpoint).hostname.endsWith(".r2.cloudflarestorage.com")
  ) {
    throw new Error("Verification requires a Cloudflare R2 endpoint.");
  }

  const client = new S3Client({
    region: "auto",
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
  const key = `attendance-evidence-verification/${randomUUID()}.txt`;
  const payload = Buffer.from(
    "Synthetic Attenday Attendance private-storage verification object.",
  );
  const anonymousUrl = `${config.endpoint.replace(/\/+$/, "")}/${encodeURIComponent(config.bucket)}/${key
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
  let uploaded = false;

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: key,
        Body: payload,
        ContentType: "text/plain",
        CacheControl: "private, no-store",
      }),
    );
    uploaded = true;
    console.log("Upload: PASS");

    const response = await client.send(
      new GetObjectCommand({ Bucket: config.bucket, Key: key }),
    );
    const authorizedBody = await response.Body?.transformToByteArray();
    if (!authorizedBody || !Buffer.from(authorizedBody).equals(payload)) {
      throw new Error("Authorized read returned unexpected object contents.");
    }
    console.log("Authorized read: PASS");

    const anonymousResponse = await fetch(anonymousUrl);
    const anonymousBody = Buffer.from(await anonymousResponse.arrayBuffer());
    const anonymousReturnedPayload = anonymousBody.includes(payload);
    if (anonymousResponse.ok || anonymousReturnedPayload) {
      throw new Error("Anonymous request returned the private object.");
    }
    console.log(
      `Anonymous read: PASS (HTTP ${anonymousResponse.status}; contents not returned)`,
    );

    console.log(
      env.R2_PUBLIC_BASE_URL
        ? "Application public URL configuration: avatar/logo only; not used by Attendance storage."
        : "Application public URL configuration: not set.",
    );
    console.log(
      "Cloudflare public-domain/custom-domain binding: must be verified in the Cloudflare dashboard.",
    );
  } finally {
    if (uploaded) {
      await client.send(
        new DeleteObjectCommand({ Bucket: config.bucket, Key: key }),
      );
      console.log("Authorized delete: PASS");
      try {
        await client.send(
          new HeadObjectCommand({ Bucket: config.bucket, Key: key }),
        );
        throw new Error("Deleted verification object is still accessible.");
      } catch (error) {
        const statusCode = (
          error as { $metadata?: { httpStatusCode?: number } }
        ).$metadata?.httpStatusCode;
        const errorName = (error as { name?: string }).name;
        if (statusCode !== 404 && errorName !== "NotFound") {
          throw new Error(
            "Could not verify deletion of the synthetic verification object.",
          );
        }
      }
      console.log("Authorized post-delete check: PASS (object not found)");
    }
    client.destroy();
  }
}

main().catch((error: unknown) => {
  console.error("Attendance storage verification failed; see safe test output.");
  process.exitCode = 1;
});
