import express from "express";
import { attendanceTestControlsEnabled, env } from "./config/env.js";
import authRoutes from "./modules/auth/auth.routes.js";
import employeeRoutes from "./modules/employees/employees.routes.js";
import organizationRoutes from "./modules/organization/organization.routes.js";
import userRoutes from "./modules/user/user.routes.js";
import shiftRoutes from "./modules/shift/shift.routes.js";
import scheduleRoutes from "./modules/schedule/schedule.routes.js";
import attendanceRoutes from "./modules/attendance/attendance.routes.js";
import attendanceTestRoutes from "./modules/attendance/attendance-test.routes.js";
import healthRoutes from "./health.js";
import errorHandler from "./middlewares/error.middleware.js";

const app = express();

app.set("trust proxy", env.TRUST_PROXY_HOPS);
app.use(express.json({ limit: "16kb" }));

app.use("/health", healthRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/organizations", organizationRoutes);
app.use("/api/organizations", shiftRoutes);
if (attendanceTestControlsEnabled) {
  app.use("/api/dev/attendance-test", attendanceTestRoutes);
}
app.use("/api", scheduleRoutes);
app.use("/api", attendanceRoutes);
app.use("/api/employees", employeeRoutes);

app.use(errorHandler);

export default app;