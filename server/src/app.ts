import { resolve } from "node:path";

import cors from "cors";
import express from "express";

import { createRouter } from "./api/router";
import type { Env } from "./config/env";
import { JobStore } from "./jobs/job-store";
import { OpenAILectureProcessor } from "./openai/lecture-processor";
import { FileStore } from "./storage/file-store";

export const createApp = async (env: Env) => {
  const app = express();
  const fileStore = new FileStore(resolve(process.cwd(), env.DATA_DIR));
  await fileStore.init();

  const jobStore = new JobStore(new OpenAILectureProcessor(env), fileStore);

  app.use(cors({ origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(",") }));
  app.use(express.json({ limit: "2mb" }));
  app.use(createRouter(jobStore, fileStore));

  return app;
};

