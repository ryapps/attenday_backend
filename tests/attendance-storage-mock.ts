import { createServer } from "node:http";

export const attendanceStorageRequests: string[] = [];

const port = 43127;
process.env.ATTENDANCE_R2_ENDPOINT = `http://127.0.0.1:${port}`;
process.env.ATTENDANCE_R2_BUCKET = "attendance-isolated-test-bucket";
process.env.ATTENDANCE_R2_ACCESS_KEY_ID = "attendance-test-access-key";
process.env.ATTENDANCE_R2_SECRET_ACCESS_KEY =
  "attendance-test-secret-key-not-a-real-credential";
process.env.ATTENDANCE_EVIDENCE_PRIVATE_ACCESS_VERIFIED = "true";

const server = createServer((request, response) => {
  attendanceStorageRequests.push(request.method ?? "UNKNOWN");
  request.resume();
  request.on("end", () => {
    response.writeHead(200);
    response.end();
  });
});

server.unref();
server.once("error", (error) => {
  throw error;
});
server.listen(port, "127.0.0.1");
