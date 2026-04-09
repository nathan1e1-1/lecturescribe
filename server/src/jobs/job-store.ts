import { randomUUID } from "node:crypto";

import {
  createEmptyLectureDocument,
  type FailureKind,
  type InputSource,
  type JobStatusResponse,
  type LectureDocument,
  type ProcessingStage,
  type ProcessingStatus,
  type RetryMode,
  type TranscriptFallback,
} from "@lecturescribe/shared";

import { classifyOpenAIError, TranscriptionRequestFailedError } from "../openai/lecture-processor";
import type { CloudStore } from "../cloud/store";
import { FileStore } from "../storage/file-store";
import type { LectureProcessor } from "../openai/lecture-processor";

interface CreateJobInput {
  userId: string;
  sourceFiles: Array<{
    filePath: string;
    fileName?: string;
  }>;
  sourceType: InputSource;
  durationSeconds: number;
}

interface InternalJob {
  jobId: string;
  userId: string;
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
  failureKind?: FailureKind;
  failureStage?: "transcribing" | "structuring";
  attemptCount?: number;
  canRetryFromTranscript?: boolean;
  canRetryFromSource?: boolean;
  updatedAt?: string;
}

type RecoverySource = "memory" | "job snapshot" | "transcript fallback" | "none";

export class RetryJobNotFoundError extends Error {}
export class RetryUnavailableError extends Error {}

const getRetryMode = (job: InternalJob): RetryMode | undefined => {
  if (job.status !== "failed") {
    return undefined;
  }

  if (job.canRetryFromTranscript) {
    return "transcript";
  }

  if (job.canRetryFromSource) {
    return "source";
  }

  return "unavailable";
};

const toResponse = (job: InternalJob): JobStatusResponse => ({
  jobId: job.jobId,
  status: job.status,
  stage: job.stage,
  progress: job.progress,
  document: job.document,
  transcript: job.transcript,
  error: job.error,
  failureKind: job.failureKind,
  retryMode: getRetryMode(job),
});

export class JobStore {
  private readonly jobs = new Map<string, InternalJob>();

  constructor(
    private readonly processor: LectureProcessor,
    private readonly fileStore: FileStore,
    private readonly cloudStore: CloudStore,
  ) {}

  createJob(input: CreateJobInput) {
    const jobId = randomUUID();
    const documentId = randomUUID();
    const createdAt = new Date().toISOString();
    const job: InternalJob = {
      jobId,
      userId: input.userId,
      documentId,
      sourceFiles: input.sourceFiles,
      sourceType: input.sourceType,
      fileCount: input.sourceFiles.length,
      durationSeconds: input.durationSeconds,
      createdAt,
      status: "queued",
      stage: "uploaded",
      progress: 5,
      updatedAt: createdAt,
    };

    this.jobs.set(jobId, job);
    this.log("created job", {
      jobId,
      sourceType: job.sourceType,
      fileCount: job.fileCount,
    });
    void this.persistJob(job);
    void this.processJob(jobId);
    return toResponse(job);
  }

  async rehydratePersistedJobs() {
    const persistedJobs = await this.fileStore.listJobSnapshots<InternalJob>();

    for (const job of persistedJobs) {
      this.jobs.set(job.jobId, job);
      this.log("rehydrated persisted job", {
        jobId: job.jobId,
        status: job.status,
        stage: job.stage,
      });
    }

    for (const job of persistedJobs) {
      if (job.status === "queued" || job.status === "processing") {
        void this.processJob(job.jobId);
      }
    }
  }

  async getJob(jobId: string, userId: string) {
    const { job, source } = await this.recoverJob(jobId);
    if (!job || job.userId !== userId) {
      return null;
    }

    this.log("served job status", {
      jobId,
      source,
      status: job.status,
      stage: job.stage,
    });
    return toResponse(job);
  }

  async getDocument(documentId: string, userId: string) {
    return this.cloudStore.getDocument(userId, documentId);
  }

  async listDocuments(userId: string) {
    return this.cloudStore.listDocuments(userId);
  }

  async renameDocument(userId: string, documentId: string, title: string) {
    return this.cloudStore.renameDocument(userId, documentId, title);
  }

  async deleteDocument(userId: string, documentId: string) {
    return this.cloudStore.deleteDocument(userId, documentId);
  }

  async importDocuments(userId: string, documents: LectureDocument[]) {
    return this.cloudStore.importDocuments(userId, documents);
  }

  async retryStructure(jobId: string, userId: string) {
    const { job, source } = await this.recoverJob(jobId);
    if (!job || job.userId !== userId) {
      throw new RetryJobNotFoundError("Processing job not found for retry");
    }

    this.log("retry requested", {
      jobId,
      source,
      hasTranscript: Boolean(job.transcript),
      retryMode: getRetryMode(job),
    });

    job.status = "processing";
    job.error = undefined;
    job.failureKind = undefined;
    job.failureStage = undefined;
    job.canRetryFromTranscript = false;
    job.canRetryFromSource = false;
    const transcript = job.transcript;
    if (!transcript) {
      const availableSourceFiles = [];
      for (const sourceFile of job.sourceFiles) {
        if (await this.fileStore.pathExists(sourceFile.filePath)) {
          availableSourceFiles.push(sourceFile);
        }
      }

      if (availableSourceFiles.length === 0) {
        job.status = "failed";
        job.stage = "failed";
        job.progress = 100;
        job.canRetryFromTranscript = false;
        job.canRetryFromSource = false;
        await this.persistJob(job);
        throw new RetryUnavailableError(
          "This lecture failed before a transcript was preserved, and the original audio is no longer available for retry. Re-upload or re-record the audio to try again.",
        );
      }

      job.sourceFiles = availableSourceFiles;
      job.status = "processing";
      job.stage = "uploaded";
      job.progress = 5;
      job.document =
        job.document ??
        createEmptyLectureDocument({
          id: job.documentId,
          sourceType: job.sourceType,
          fileCount: job.fileCount,
          durationSeconds: job.durationSeconds,
          createdAt: job.createdAt,
        });
      await this.persistJob(job);
      this.log("retry restarted full processing from source files", {
        jobId,
        source,
        fileCount: availableSourceFiles.length,
      });
      void this.processJob(jobId);
      return toResponse(job);
    }

    job.stage = "structuring";
    job.progress = 70;
    await this.persistJob(job);

    try {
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
      job.failureKind = undefined;
      job.failureStage = undefined;
      job.canRetryFromTranscript = false;
      job.canRetryFromSource = false;
      await this.fileStore.saveDocument(document);
      await this.cloudStore.saveDocument(job.userId, document);
      await this.fileStore.deleteTranscriptFallback(jobId);
      await this.persistJob(job);
      this.log("retry completed", {
        jobId,
        source,
      });
      return toResponse(job);
    } catch (error) {
      const classified = classifyOpenAIError(error);
      job.status = "failed";
      job.stage = "failed";
      job.progress = 100;
      job.error = error instanceof Error ? error.message : "Retry failed";
      job.failureKind = classified.failureKind;
      job.failureStage = "structuring";
      job.canRetryFromTranscript = Boolean(job.transcript);
      job.canRetryFromSource = false;
      if (job.document) {
        await this.fileStore.saveDocument(job.document);
        await this.cloudStore.saveDocument(job.userId, job.document);
      }
      await this.persistJob(job);
      this.log("retry failed", {
        jobId,
        source,
        error: job.error,
        failureKind: job.failureKind,
      });
      return toResponse(job);
    }
  }

  private async persistJob(job: InternalJob) {
    job.updatedAt = new Date().toISOString();
    await this.fileStore.saveJobSnapshot(job.jobId, job);
    const persistedDocumentId = job.document ? job.documentId : null;
    await this.cloudStore.upsertJob({
      id: job.jobId,
      userId: job.userId,
      documentId: persistedDocumentId,
      status: job.status,
      stage: job.stage,
      progress: job.progress,
      error: job.error,
      failureKind: job.failureKind,
      failureStage: job.failureStage,
      attemptCount: job.attemptCount,
      canRetryFromTranscript: Boolean(job.canRetryFromTranscript),
      canRetryFromSource: Boolean(job.canRetryFromSource),
      sourceType: job.sourceType,
      sourceFileMetadata: job.sourceFiles.map((sourceFile) => ({
        fileName: sourceFile.fileName,
      })),
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    });
  }

  private log(message: string, metadata: Record<string, unknown>) {
    console.log(`[LectureScribe] ${message}`, metadata);
  }

  private async recoverJob(jobId: string): Promise<{ job: InternalJob | null; source: RecoverySource }> {
    const memoryJob = this.jobs.get(jobId);
    if (memoryJob) {
      return { job: memoryJob, source: "memory" };
    }

    const persistedJob = await this.fileStore.getJobSnapshot<InternalJob>(jobId);
    if (persistedJob) {
      const fallback = await this.fileStore.getTranscriptFallback(jobId);
      if (fallback && !persistedJob.transcript) {
        persistedJob.transcript = fallback.transcript;
        persistedJob.sourceType = fallback.sourceType;
        persistedJob.fileCount = fallback.fileCount ?? persistedJob.fileCount;
        persistedJob.durationSeconds = fallback.durationSeconds;
        persistedJob.createdAt = fallback.createdAt;
        persistedJob.documentId = fallback.documentId ?? persistedJob.documentId;
        persistedJob.canRetryFromTranscript = true;
        persistedJob.canRetryFromSource = false;
        persistedJob.failureStage = persistedJob.failureStage ?? "structuring";
        persistedJob.document =
          persistedJob.document ??
          createEmptyLectureDocument({
            id: persistedJob.documentId,
            sourceType: fallback.sourceType,
            fileCount: fallback.fileCount,
            durationSeconds: fallback.durationSeconds,
            createdAt: fallback.createdAt,
            rawTranscript: fallback.transcript,
          });
        await this.persistJob(persistedJob);
        this.log("merged transcript fallback into persisted job snapshot", {
          jobId,
        });
      }

      this.jobs.set(jobId, persistedJob);
      this.log("recovered job from snapshot", {
        jobId,
        status: persistedJob.status,
        stage: persistedJob.stage,
      });
      if (persistedJob.status === "queued" || persistedJob.status === "processing") {
        void this.processJob(jobId);
      }
      return { job: persistedJob, source: "job snapshot" };
    }

    const fallback = await this.fileStore.getTranscriptFallback(jobId);
    if (fallback) {
      const documentId = fallback.documentId ?? randomUUID();
      const recoveredJob: InternalJob = {
        jobId,
        userId: "recovered-unknown-user",
        documentId,
        sourceFiles: [],
        sourceType: fallback.sourceType,
        fileCount: fallback.fileCount ?? 1,
        durationSeconds: fallback.durationSeconds,
        createdAt: fallback.createdAt,
        status: "failed",
        stage: "failed",
        progress: 100,
        transcript: fallback.transcript,
        failureStage: "structuring",
        canRetryFromTranscript: true,
        canRetryFromSource: false,
        updatedAt: fallback.createdAt,
        document: createEmptyLectureDocument({
          id: documentId,
          sourceType: fallback.sourceType,
          fileCount: fallback.fileCount,
          durationSeconds: fallback.durationSeconds,
          createdAt: fallback.createdAt,
          rawTranscript: fallback.transcript,
        }),
      };
      this.jobs.set(jobId, recoveredJob);
      await this.persistJob(recoveredJob);
      this.log("recovered job from transcript fallback", {
        jobId,
      });
      return { job: recoveredJob, source: "transcript fallback" };
    }

    return { job: null, source: "none" };
  }

  private async processJob(jobId: string) {
    const job = this.jobs.get(jobId);
    if (!job) {
      return;
    }

    job.status = "processing";
    await this.persistJob(job);

    try {
      let transcript = job.transcript;

      if (!transcript) {
        job.stage = "transcribing";
        job.progress = 30;
        await this.persistJob(job);
        this.log("transcription started", {
          jobId,
          fileCount: job.fileCount,
        });
        const transcriptParts: string[] = [];
        let attemptCount = 0;
        for (const sourceFile of job.sourceFiles) {
          const result = await this.processor.transcribeAudio({
            ...sourceFile,
            jobId,
          });
          transcriptParts.push(result.transcript);
          attemptCount += result.attemptCount;
        }
        transcript = transcriptParts.join("\n\n");
        job.transcript = transcript;
        job.attemptCount = attemptCount;
        await this.persistJob(job);
        this.log("transcription completed", {
          jobId,
          transcriptLength: transcript.length,
          attemptCount,
        });
      }

      job.stage = "structuring";
      job.progress = 70;
      job.failureKind = undefined;
      job.failureStage = undefined;
      job.canRetryFromTranscript = false;
      job.canRetryFromSource = false;
      await this.persistJob(job);
      this.log("structuring started", {
        jobId,
      });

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
      job.failureKind = undefined;
      job.failureStage = undefined;
      job.canRetryFromTranscript = false;
      job.canRetryFromSource = false;

      await this.fileStore.saveDocument(document);
      await this.cloudStore.saveDocument(job.userId, document);
      await this.persistJob(job);
      this.log("job completed", {
        jobId,
        documentId: job.documentId,
      });
    } catch (error) {
      const failureMessage = error instanceof Error ? error.message : "Processing failed";
      const classified = classifyOpenAIError(error);
      job.status = "failed";
      job.stage = "failed";
      job.progress = 100;
      job.error = failureMessage;
      job.failureKind =
        error instanceof TranscriptionRequestFailedError
          ? error.failureKind
          : classified.failureKind;
      job.failureStage = job.transcript ? "structuring" : "transcribing";
      job.attemptCount =
        error instanceof TranscriptionRequestFailedError ? error.attempts : job.attemptCount;
      job.canRetryFromTranscript = Boolean(job.transcript);
      job.canRetryFromSource =
        !job.transcript &&
        (await Promise.all(job.sourceFiles.map((sourceFile) => this.fileStore.pathExists(sourceFile.filePath)))).some(Boolean);

      if (job.transcript) {
        const fallback: TranscriptFallback = {
          jobId: job.jobId,
          transcript: job.transcript,
          sourceType: job.sourceType,
          fileCount: job.fileCount,
          documentId: job.documentId,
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
      } else {
        job.document = createEmptyLectureDocument({
          id: job.documentId,
          sourceType: job.sourceType,
          fileCount: job.fileCount,
          durationSeconds: job.durationSeconds,
          createdAt: job.createdAt,
        });
      }
      if (job.document) {
        await this.fileStore.saveDocument(job.document);
        await this.cloudStore.saveDocument(job.userId, job.document);
      }
      await this.persistJob(job);
      this.log("job failed", {
        jobId,
        error: job.error,
        failureKind: job.failureKind,
        failureStage: job.failureStage,
        attemptCount: job.attemptCount,
        canRetryFromTranscript: job.canRetryFromTranscript,
        canRetryFromSource: job.canRetryFromSource,
      });
    } finally {
      await Promise.all(
        job.sourceFiles.map((sourceFile) => this.fileStore.purgeUpload(sourceFile.filePath)),
      );
    }
  }
}
