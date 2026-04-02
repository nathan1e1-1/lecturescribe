import { resolve } from "node:path";

import cors from "cors";
import express from "express";
import helmet from "helmet";
import multer from "multer";

import { SupabaseAuthService } from "./auth/service";
import { SupabaseCloudStore } from "./cloud/store";
import { createRouter } from "./api/router";
import type { Env } from "./config/env";
import { JobStore } from "./jobs/job-store";
import { createLectureProcessor, getProviderDiagnostics } from "./providers/factory";
import { buildCorsOriginMatcher, handleJsonError } from "./security/http";
import { FileStore } from "./storage/file-store";

export const createApp = async (env: Env) => {
  const app = express();
  const fileStore = new FileStore(resolve(process.cwd(), env.DATA_DIR));
  await fileStore.init();

  const cloudStore = new SupabaseCloudStore(env);
  const authService = new SupabaseAuthService(env);
  const jobStore = new JobStore(createLectureProcessor(env), fileStore, cloudStore);
  await jobStore.rehydratePersistedJobs();

  app.use(helmet());
  app.use(cors({ origin: buildCorsOriginMatcher(env.CORS_ORIGIN), credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(
    createRouter({
      env,
      authService,
      cloudStore,
      jobStore,
      fileStore,
      diagnostics: env.NODE_ENV === "production" ? undefined : getProviderDiagnostics(env),
    }),
  );
  app.use(handleJsonError);
  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (error instanceof multer.MulterError) {
      const message =
        error.code === "LIMIT_FILE_SIZE"
          ? "Audio uploads must be 100 MB or smaller per file."
          : error.code === "LIMIT_FILE_COUNT"
            ? "You can upload up to five audio files at a time."
            : "The uploaded audio files were rejected.";
      res.status(error.code === "LIMIT_FILE_SIZE" || error.code === "LIMIT_FILE_COUNT" ? 413 : 400).json({
        error: message,
      });
      return;
    }

    console.error(error);
    res.status(500).json({ error: "Internal server error." });
  });

  return app;
};
