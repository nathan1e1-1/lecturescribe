import { resolve } from "node:path";

import cors from "cors";
import express from "express";

import { createRouter } from "./api/router";
import type { Env } from "./config/env";
import { JobStore } from "./jobs/job-store";
import { createLectureProcessor, getProviderDiagnostics } from "./providers/factory";
import { FileStore } from "./storage/file-store";

export const createApp = async (env: Env) => {
  const app = express();
  const fileStore = new FileStore(resolve(process.cwd(), env.DATA_DIR));
  await fileStore.init();

  const jobStore = new JobStore(createLectureProcessor(env), fileStore);
  await jobStore.rehydratePersistedJobs();

  app.use(cors({ origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(",") }));
  app.use(express.json({ limit: "2mb" }));
  app.use(
    createRouter(jobStore, fileStore, env.NODE_ENV === "production" ? undefined : getProviderDiagnostics(env)),
  );

  return app;
};
