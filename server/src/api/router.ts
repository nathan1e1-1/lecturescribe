import express from "express";
import multer from "multer";
import type { Request, Response } from "express";

import { inputSourceSchema } from "@lecturescribe/shared";

import { DocxExporter } from "../documents/docx-exporter";
import { JobStore, RetryJobNotFoundError, RetryUnavailableError } from "../jobs/job-store";
import { FileStore } from "../storage/file-store";

const parseDuration = (value: unknown) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : 0;
};

export const createRouter = (
  jobStore: JobStore,
  fileStore: FileStore,
  diagnostics?: Record<string, unknown>,
) => {
  const router = express.Router();
  const uploader = multer({
    dest: fileStore.uploadDir,
    limits: { fileSize: 250 * 1024 * 1024 },
  });
  const exporter = new DocxExporter();

  router.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  if (diagnostics) {
    router.get("/diagnostics", (_req, res) => {
      res.json(diagnostics);
    });
  }

  router.post("/api/jobs", uploader.array("audio"), async (req: Request, res: Response) => {
    const sourceType = inputSourceSchema.safeParse(req.body.sourceType);
    if (!sourceType.success) {
      return res.status(400).json({ error: "invalid sourceType" });
    }

    const files = req.files as Express.Multer.File[] | undefined;
    if (!files || files.length === 0) {
      return res.status(400).json({ error: "audio file is required" });
    }

    if (sourceType.data === "microphone" && files.length !== 1) {
      return res.status(400).json({ error: "microphone jobs require exactly one audio file" });
    }

    const job = jobStore.createJob({
      sourceFiles: files.map((file) => ({
        filePath: file.path,
        fileName: file.originalname,
      })),
      sourceType: sourceType.data,
      durationSeconds: parseDuration(req.body.durationSeconds),
    });
    res.status(202).json(job);
  });

  router.get("/api/jobs/:id", async (req, res) => {
    const job = await jobStore.getJob(req.params.id);
    if (!job) {
      return res.status(404).json({ error: "job not found" });
    }

    res.json(job);
  });

  router.post("/api/jobs/:id/retry-structure", async (req, res) => {
    try {
      const job = await jobStore.retryStructure(req.params.id);
      res.json(job);
    } catch (error) {
      const message = error instanceof Error ? error.message : "retry failed";
      if (error instanceof RetryJobNotFoundError) {
        return res.status(404).json({ error: message });
      }

      if (error instanceof RetryUnavailableError) {
        return res.status(409).json({ error: message });
      }

      return res.status(500).json({ error: message });
    }
  });

  router.get("/api/documents/:id/export/docx", async (req, res) => {
    const document = await jobStore.getDocument(req.params.id);
    if (!document) {
      return res.status(404).json({ error: "document not found" });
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
  });

  return router;
};
