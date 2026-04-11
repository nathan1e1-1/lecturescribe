import path from "node:path";

import express from "express";
import multer from "multer";
import { z } from "zod";

import {
  authCredentialsSchema,
  importLocalDocumentsSchema,
  inputSourceSchema,
  refreshSessionSchema,
  resetPasswordSchema,
  setPasswordSchema,
  signOutSchema,
  updateDocumentTitleSchema,
} from "@lecturescribe/shared";

import type { AuthenticatedRequest } from "../auth/request";
import { readBearerToken, requireAuth } from "../auth/middleware";
import { AuthService, AuthServiceError } from "../auth/service";
import type { CloudStore } from "../cloud/store";
import type { Env } from "../config/env";
import { DocxExporter } from "../documents/docx-exporter";
import { JobStore, RetryJobNotFoundError, RetryUnavailableError } from "../jobs/job-store";
import { createCredentialLimiter, createLimiter, validateBody, validateParams } from "../security/http";
import { FileStore } from "../storage/file-store";

const uuidParamSchema = z.object({
  id: z.string().uuid(),
});

const createJobSchema = z.object({
  sourceType: inputSourceSchema,
  durationSeconds: z.coerce.number().finite().min(0).max(8 * 60 * 60),
});

const allowedExtensions = new Set([
  ".webm",
  ".wav",
  ".mp3",
  ".m4a",
  ".mp4",
  ".mpeg",
  ".ogg",
]);

const maxTotalUploadBytes = 250 * 1024 * 1024;

const isAllowedAudioFile = (filename: string, mimetype: string) => {
  const extension = path.extname(filename).toLowerCase();
  return allowedExtensions.has(extension) || mimetype.startsWith("audio/");
};

export const createRouter = (options: {
  env: Env;
  authService: AuthService;
  cloudStore: CloudStore;
  jobStore: JobStore;
  fileStore: FileStore;
  diagnostics?: Record<string, unknown>;
}) => {
  const { env, authService, cloudStore, jobStore, fileStore, diagnostics } = options;
  const router = express.Router();
  const uploader = multer({
    dest: fileStore.uploadDir,
    limits: {
      fileSize: 100 * 1024 * 1024,
      files: 5,
    },
    fileFilter: (_req, file, callback) => {
      if (!isAllowedAudioFile(file.originalname, file.mimetype)) {
        callback(new multer.MulterError("LIMIT_UNEXPECTED_FILE", "audio"));
        return;
      }

      callback(null, true);
    },
  });
  const exporter = new DocxExporter();
  const credentialLimiter = createCredentialLimiter(env);
  const refreshLimiter = createLimiter({
    windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
    max: env.AUTH_REFRESH_RATE_LIMIT_MAX,
  });
  const jobMutationLimiter = createLimiter({
    windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
    max: env.JOB_MUTATION_RATE_LIMIT_MAX,
  });
  const jobPollLimiter = createLimiter({
    windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
    max: env.JOB_POLL_RATE_LIMIT_MAX,
  });
  const documentLimiter = createLimiter({
    windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
    max: env.DOCUMENT_RATE_LIMIT_MAX,
  });
  const healthLimiter = createLimiter({
    windowMs: env.HEALTH_RATE_LIMIT_WINDOW_MS,
    max: env.HEALTH_RATE_LIMIT_MAX,
  });
  const diagnosticsLimiter = createLimiter({
    windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
    max: env.DIAGNOSTICS_RATE_LIMIT_MAX,
  });
  const requireUser = requireAuth(authService);

  const ensureProfile = async (req: AuthenticatedRequest) => {
    if (!req.authUser) {
      throw new AuthServiceError(401, "Authentication is required.");
    }

    await cloudStore.ensureProfile({
      id: req.authUser.id,
      email: req.authUser.email,
    });
  };

  router.get("/health", healthLimiter, (_req, res) => {
    res.json({ ok: true });
  });

  router.get("/auth/complete", (_req, res) => {
    const mode = _req.query.mode === "reset" ? "reset" : "verify";
    const title =
      mode === "reset" ? "Password reset link confirmed." : "Email verification complete.";
    const detail =
      mode === "reset"
        ? "Return to LectureScribe to finish resetting your password."
        : "Return to LectureScribe and sign in with your verified account.";

    res
      .status(200)
      .type("html")
      .send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>LectureScribe Auth</title>
    <style>
      body { font-family: Georgia, serif; background: #f6f1e8; color: #1f2a23; margin: 0; }
      main { max-width: 42rem; margin: 10vh auto; background: #fffdf8; border: 1px solid #d8d0c3; border-radius: 24px; padding: 2rem; box-shadow: 0 20px 40px rgba(31, 42, 35, 0.08); }
      h1 { font-size: 2rem; margin: 0 0 1rem; }
      p { line-height: 1.6; margin: 0.75rem 0; }
      .hint { color: #516055; font-size: 0.95rem; }
    </style>
  </head>
  <body>
    <main>
      <h1>${title}</h1>
      <p>${detail}</p>
      <p class="hint">You can close this tab and continue in the LectureScribe extension side panel.</p>
    </main>
  </body>
</html>`);
  });

  if (diagnostics) {
    router.get("/diagnostics", diagnosticsLimiter, (_req, res) => {
      res.json(diagnostics);
    });
  }

  router.post("/api/auth/sign-up", credentialLimiter, validateBody(authCredentialsSchema), async (req, res) => {
    try {
      const result = await authService.signUp(req.body);
      res.status(202).json(result);
    } catch (error) {
      const status = error instanceof AuthServiceError ? error.status : 400;
      res.status(status).json({ error: error instanceof Error ? error.message : "Unable to sign up." });
    }
  });

  router.post("/api/auth/sign-in", credentialLimiter, validateBody(authCredentialsSchema), async (req, res) => {
    try {
      const session = await authService.signIn(req.body);
      await cloudStore.ensureProfile({ id: session.user.id, email: session.user.email });
      res.json({ session });
    } catch (error) {
      const status = error instanceof AuthServiceError ? error.status : 401;
      res.status(status).json({ error: error instanceof Error ? error.message : "Unable to sign in." });
    }
  });

  router.post(
    "/api/auth/reset-password",
    credentialLimiter,
    validateBody(resetPasswordSchema),
    async (req, res) => {
      try {
        const result = await authService.resetPassword(req.body);
        res.json(result);
      } catch (error) {
        const status = error instanceof AuthServiceError ? error.status : 400;
        res.status(status).json({ error: error instanceof Error ? error.message : "Unable to reset password." });
      }
    },
  );

  router.post("/api/auth/refresh", refreshLimiter, validateBody(refreshSessionSchema), async (req, res) => {
    try {
      const session = await authService.refresh(req.body);
      await cloudStore.ensureProfile({ id: session.user.id, email: session.user.email });
      res.json({ session });
    } catch (error) {
      const status = error instanceof AuthServiceError ? error.status : 401;
      res.status(status).json({ error: error instanceof Error ? error.message : "Unable to refresh session." });
    }
  });

  router.post("/api/auth/sign-out", refreshLimiter, validateBody(signOutSchema), async (req, res) => {
    try {
      const result = await authService.signOut({
        ...req.body,
        accessToken: readBearerToken(req.header("authorization")) ?? undefined,
      });
      res.json(result);
    } catch (error) {
      const status = error instanceof AuthServiceError ? error.status : 400;
      res.status(status).json({ error: error instanceof Error ? error.message : "Unable to sign out." });
    }
  });

  router.get("/api/auth/me", refreshLimiter, requireUser, async (req: AuthenticatedRequest, res) => {
    try {
      const user = await authService.getAccount(req.authUser!.id);
      await cloudStore.ensureProfile({ id: user.id, email: user.email });
      res.json({ user });
    } catch (error) {
      const status = error instanceof AuthServiceError ? error.status : 400;
      res.status(status).json({ error: error instanceof Error ? error.message : "Unable to load your account." });
    }
  });

  router.post(
    "/api/auth/set-password",
    createLimiter({
      windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
      max: env.AUTH_RATE_LIMIT_MAX_ATTEMPTS,
    }),
    requireUser,
    validateBody(setPasswordSchema),
    async (req: AuthenticatedRequest, res) => {
      try {
        const user = await authService.setPassword(req.authUser!.id, req.body);
        await cloudStore.ensureProfile({ id: user.id, email: user.email });
        res.json({ user });
      } catch (error) {
        const status = error instanceof AuthServiceError ? error.status : 400;
        res.status(status).json({ error: error instanceof Error ? error.message : "Unable to set your password." });
      }
    },
  );

  router.get("/api/documents", documentLimiter, requireUser, async (req: AuthenticatedRequest, res) => {
    await ensureProfile(req);
    const documents = await jobStore.listDocuments(req.authUser!.id);
    res.json({ documents });
  });

  router.post(
    "/api/auth/import-local-notes",
    jobMutationLimiter,
    requireUser,
    validateBody(importLocalDocumentsSchema),
    async (req: AuthenticatedRequest, res) => {
      await ensureProfile(req);
      const imported = await jobStore.importDocuments(req.authUser!.id, req.body.documents);
      res.status(201).json({ documents: imported });
    },
  );

  router.get(
    "/api/documents/:id",
    documentLimiter,
    validateParams(uuidParamSchema),
    requireUser,
    async (req: AuthenticatedRequest, res) => {
      const documentId = req.params.id as string;
      const document = await jobStore.getDocument(documentId, req.authUser!.id);
      if (!document) {
        return res.status(404).json({ error: "Document not found." });
      }

      return res.json({ document });
    },
  );

  router.patch(
    "/api/documents/:id",
    documentLimiter,
    validateParams(uuidParamSchema),
    requireUser,
    validateBody(updateDocumentTitleSchema),
    async (req: AuthenticatedRequest, res) => {
      const documentId = req.params.id as string;
      const document = await jobStore.renameDocument(req.authUser!.id, documentId, req.body.title);
      if (!document) {
        return res.status(404).json({ error: "Document not found." });
      }

      return res.json({ document });
    },
  );

  router.delete(
    "/api/documents/:id",
    documentLimiter,
    validateParams(uuidParamSchema),
    requireUser,
    async (req: AuthenticatedRequest, res) => {
      const documentId = req.params.id as string;
      const deleted = await jobStore.deleteDocument(req.authUser!.id, documentId);
      if (!deleted) {
        return res.status(404).json({ error: "Document not found." });
      }

      return res.status(204).send();
    },
  );

  router.post(
    "/api/jobs",
    jobMutationLimiter,
    requireUser,
    uploader.array("audio"),
    async (req: AuthenticatedRequest, res) => {
      await ensureProfile(req);

      const parsed = createJobSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid job request." });
      }

      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (files.length === 0) {
        return res.status(400).json({ error: "At least one audio file is required." });
      }

      if (parsed.data.sourceType === "microphone" && files.length !== 1) {
        return res.status(400).json({ error: "Microphone jobs require exactly one audio file." });
      }

      const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
      if (totalBytes > maxTotalUploadBytes) {
        return res.status(413).json({ error: "The combined upload is too large." });
      }

      const job = jobStore.createJob({
        userId: req.authUser!.id,
        sourceFiles: files.map((file) => ({
          filePath: file.path,
          fileName: file.originalname,
        })),
        sourceType: parsed.data.sourceType,
        durationSeconds: parsed.data.durationSeconds,
      });

      return res.status(202).json(job);
    },
  );

  router.get(
    "/api/jobs/:id",
    jobPollLimiter,
    validateParams(uuidParamSchema),
    requireUser,
    async (req: AuthenticatedRequest, res) => {
      const jobId = req.params.id as string;
      const job = await jobStore.getJob(jobId, req.authUser!.id);
      if (!job) {
        return res.status(404).json({ error: "Processing job not found." });
      }

      return res.json(job);
    },
  );

  router.post(
    "/api/jobs/:id/retry-structure",
    jobMutationLimiter,
    validateParams(uuidParamSchema),
    requireUser,
    async (req: AuthenticatedRequest, res) => {
      try {
        const jobId = req.params.id as string;
        const job = await jobStore.retryStructure(jobId, req.authUser!.id);
        return res.json(job);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Retry failed.";
        if (error instanceof RetryJobNotFoundError) {
          return res.status(404).json({ error: message });
        }

        if (error instanceof RetryUnavailableError) {
          return res.status(409).json({ error: message });
        }

        return res.status(500).json({ error: message });
      }
    },
  );

  router.get(
    "/api/documents/:id/export/docx",
    documentLimiter,
    validateParams(uuidParamSchema),
    requireUser,
    async (req: AuthenticatedRequest, res) => {
      const documentId = req.params.id as string;
      const document = await jobStore.getDocument(documentId, req.authUser!.id);
      if (!document) {
        return res.status(404).json({ error: "Document not found." });
      }

      const buffer = await exporter.export(document);
      const safeName = document.title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${safeName || "lecture"}-${document.createdAt.slice(0, 10)}.docx"`,
      );
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      );
      res.send(buffer);
    },
  );

  return router;
};
