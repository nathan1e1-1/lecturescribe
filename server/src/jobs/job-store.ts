import { randomUUID } from "node:crypto";

import {
  createEmptyLectureDocument,
  type InputSource,
  type JobStatusResponse,
  type LectureDocument,
  type ProcessingStage,
  type ProcessingStatus,
  type TranscriptFallback,
} from "@lecturescribe/shared";

import { FileStore } from "../storage/file-store";
import type { LectureProcessor } from "../openai/lecture-processor";

interface CreateJobInput {
  sourceFiles: Array<{
    filePath: string;
    fileName?: string;
  }>;
  sourceType: InputSource;
  durationSeconds: number;
}

interface InternalJob {
  jobId: string;
  documentId: string;
  sourceFiles: Array<{
    filePath: string;
    fileName?: string;
  }>;
  sourceType: InputSource;
  fileCount: number;
  durationSeconds: number;
  createdAt: string;
  status: ProcessingStatus;
  stage: ProcessingStage;
  progress: number;
  transcript?: string;
  document?: LectureDocument;
  error?: string;
}

const toResponse = (job: InternalJob): JobStatusResponse => ({
  jobId: job.jobId,
  status: job.status,
  stage: job.stage,
  progress: job.progress,
  document: job.document,
  transcript: job.transcript,
  error: job.error,
});

export class JobStore {
  private readonly jobs = new Map<string, InternalJob>();

  constructor(
    private readonly processor: LectureProcessor,
    private readonly fileStore: FileStore,
  ) {}

  createJob(input: CreateJobInput) {
    const jobId = randomUUID();
    const documentId = randomUUID();
    const createdAt = new Date().toISOString();
    const job: InternalJob = {
      jobId,
      documentId,
      sourceFiles: input.sourceFiles,
      sourceType: input.sourceType,
      fileCount: input.sourceFiles.length,
      durationSeconds: input.durationSeconds,
      createdAt,
      status: "queued",
      stage: "uploaded",
      progress: 5,
    };

    this.jobs.set(jobId, job);
    void this.processJob(jobId);
    return toResponse(job);
  }

  getJob(jobId: string) {
    const job = this.jobs.get(jobId);
    return job ? toResponse(job) : null;
  }

  async getDocument(documentId: string) {
    return this.fileStore.getDocument(documentId);
  }

  async retryStructure(jobId: string) {
    const job = this.jobs.get(jobId);
    if (!job || !job.transcript) {
      throw new Error("Transcript fallback not found for retry");
    }

    job.status = "processing";
    job.stage = "structuring";
    job.progress = 70;
    job.error = undefined;

    try {
      const document = await this.processor.generateStructuredDocument({
        transcript: job.transcript,
        sourceType: job.sourceType,
        fileCount: job.fileCount,
        durationSeconds: job.durationSeconds,
        createdAt: job.createdAt,
        documentId: job.documentId,
      });

      job.document = document;
      job.status = "completed";
      job.stage = "completed";
      job.progress = 100;
      await this.fileStore.saveDocument(document);
      await this.fileStore.deleteTranscriptFallback(jobId);
      return toResponse(job);
    } catch (error) {
      job.status = "failed";
      job.stage = "failed";
      job.progress = 100;
      job.error = error instanceof Error ? error.message : "Retry failed";
      return toResponse(job);
    }
  }

  private async processJob(jobId: string) {
    const job = this.jobs.get(jobId);
    if (!job) {
      return;
    }

    job.status = "processing";
    job.stage = "transcribing";
    job.progress = 30;

    try {
      const transcriptParts = await Promise.all(
        job.sourceFiles.map((sourceFile) => this.processor.transcribeAudio(sourceFile)),
      );
      const transcript = transcriptParts.join("\n\n");
      job.transcript = transcript;
      job.stage = "structuring";
      job.progress = 70;

      const document = await this.processor.generateStructuredDocument({
        transcript,
        sourceType: job.sourceType,
        fileCount: job.fileCount,
        durationSeconds: job.durationSeconds,
        createdAt: job.createdAt,
        documentId: job.documentId,
      });

      job.document = document;
      job.status = "completed";
      job.stage = "completed";
      job.progress = 100;

      await this.fileStore.saveDocument(document);
    } catch (error) {
      job.status = "failed";
      job.stage = "failed";
      job.progress = 100;
      job.error = error instanceof Error ? error.message : "Processing failed";

      if (job.transcript) {
        const fallback: TranscriptFallback = {
          jobId: job.jobId,
          transcript: job.transcript,
          sourceType: job.sourceType,
          durationSeconds: job.durationSeconds,
          createdAt: job.createdAt,
        };
        await this.fileStore.saveTranscriptFallback(fallback);
        job.document = createEmptyLectureDocument({
          id: job.documentId,
          sourceType: job.sourceType,
          fileCount: job.fileCount,
          durationSeconds: job.durationSeconds,
          createdAt: job.createdAt,
          rawTranscript: job.transcript,
        });
      }
    } finally {
      await Promise.all(
        job.sourceFiles.map((sourceFile) => this.fileStore.purgeUpload(sourceFile.filePath)),
      );
    }
  }
}
