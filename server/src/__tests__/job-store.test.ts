import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { InputSource, LectureDocument } from "@lecturescribe/shared";

import { InMemoryCloudStore, type JobRecord } from "../cloud/store";
import { JobStore } from "../jobs/job-store";
import {
  TranscriptionRequestFailedError,
  type LectureProcessor,
} from "../openai/lecture-processor";
import { FileStore } from "../storage/file-store";

class FakeProcessor implements LectureProcessor {
  constructor(
    private readonly mode:
      | "success"
      | "structure-fail"
      | "transcribe-fail-transient"
      | "transcribe-fail-auth",
  ) {}

  async transcribeAudio(input: { jobId?: string; filePath: string; fileName?: string }) {
    if (this.mode === "transcribe-fail-transient") {
      throw new TranscriptionRequestFailedError({
        message: "Connection error.",
        failureKind: "transient_provider",
        attempts: 3,
      });
    }

    if (this.mode === "transcribe-fail-auth") {
      throw new TranscriptionRequestFailedError({
        message: "Incorrect API key provided",
        failureKind: "auth",
        attempts: 1,
        status: 401,
      });
    }

    if (input.fileName?.includes("part-1")) {
      return { transcript: "Part one covers prophase.", attemptCount: 1 };
    }

    if (input.fileName?.includes("part-2")) {
      return { transcript: "Part two covers metaphase.", attemptCount: 1 };
    }

    return { transcript: "Cells divide through mitosis and meiosis.", attemptCount: 1 };
  }

  async generateStructuredDocument(input: {
    transcript: string;
    sourceType: InputSource;
    fileCount?: number;
    durationSeconds: number;
    createdAt: string;
    documentId: string;
  }): Promise<LectureDocument> {
    if (this.mode === "structure-fail") {
      throw new Error("structured parse failed");
    }

    return {
      id: input.documentId,
      title: "Cell Division",
      topic: "Cell Division",
      subtopics: [
        {
          title: "Mitosis",
          explanation: "Mitosis produces identical daughter cells.",
          keyPoints: ["Occurs in somatic cells"],
        },
      ],
      keyTerms: [{ term: "Mitosis", definition: "Cell division for growth and repair." }],
      summary: "The lecture explains how cells divide.",
      learningObjectives: ["Explain the purpose of mitosis"],
      sourceType: input.sourceType,
      fileCount: input.fileCount,
      durationSeconds: input.durationSeconds,
      createdAt: input.createdAt,
      rawTranscript: input.transcript,
      status: "completed",
      remoteDocumentId: input.documentId,
    };
  }
}

class ReferentialCloudStore extends InMemoryCloudStore {
  override async upsertJob(record: JobRecord) {
    if (record.documentId) {
      const document = await this.getDocument(record.userId, record.documentId);
      if (!document) {
        throw new Error("Cloud job record referenced a document before it was saved.");
      }
    }

    await super.upsertJob(record);
  }
}

const setupStore = async (
  mode: "success" | "structure-fail" | "transcribe-fail-transient" | "transcribe-fail-auth",
) => {
  const root = await mkdtemp(join(tmpdir(), "lecturescribe-server-"));
  const store = new FileStore(root);
  await store.init();
  const uploadPath = join(store.uploadDir, "sample.webm");
  const uploadPathTwo = join(store.uploadDir, "part-2.webm");
  const uploadPathOne = join(store.uploadDir, "part-1.webm");
  await writeFile(uploadPath, "audio");
  await writeFile(uploadPathOne, "audio-one");
  await writeFile(uploadPathTwo, "audio-two");
  const cloudStore = new InMemoryCloudStore();
  await cloudStore.ensureProfile({
    id: "11111111-1111-4111-8111-111111111111",
    email: "student@example.com",
  });
  const jobs = new JobStore(new FakeProcessor(mode), store, cloudStore);
  return { jobs, uploadPath, uploadPathOne, uploadPathTwo, store, cloudStore };
};

const waitForJobStatus = async (
  jobs: JobStore,
  jobId: string,
  expectedStatus: "completed" | "failed",
  attempts = 40,
) => {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const status = await jobs.getJob(jobId, "11111111-1111-4111-8111-111111111111");

    if (status?.status === expectedStatus) {
      return status;
    }

    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  throw new Error(`Timed out waiting for job ${jobId} to reach ${expectedStatus}`);
};

const waitForPersistedSnapshot = async (
  store: FileStore,
  jobId: string,
  expectedStatus: "completed" | "failed",
  attempts = 40,
) => {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const snapshot = await store.getJobSnapshot<{ status: "completed" | "failed" | "processing" }>(jobId);
    if (snapshot?.status === expectedStatus) {
      return snapshot;
    }

    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  throw new Error(`Timed out waiting for persisted job ${jobId} to reach ${expectedStatus}`);
};

describe("JobStore", () => {
  it("completes jobs and persists documents", async () => {
    const { jobs, uploadPath, store } = await setupStore("success");
    const created = jobs.createJob({
      userId: "11111111-1111-4111-8111-111111111111",
      sourceFiles: [{ filePath: uploadPath, fileName: "sample.webm" }],
      sourceType: "microphone",
      durationSeconds: 42,
    });

    const status = await waitForJobStatus(jobs, created.jobId, "completed");
    expect(status?.status).toBe("completed");
    expect(status?.document?.topic).toBe("Cell Division");
    const stored = await store.getDocument(status!.document!.id);
    expect(stored?.title).toBe("Cell Division");
  });

  it("does not persist a cloud job record with a document id before the document exists", async () => {
    const root = await mkdtemp(join(tmpdir(), "lecturescribe-server-"));
    const store = new FileStore(root);
    await store.init();
    const uploadPath = join(store.uploadDir, "sample.webm");
    await writeFile(uploadPath, "audio");
    const cloudStore = new ReferentialCloudStore();
    await cloudStore.ensureProfile({
      id: "11111111-1111-4111-8111-111111111111",
      email: "student@example.com",
    });
    const jobs = new JobStore(new FakeProcessor("success"), store, cloudStore);

    const created = jobs.createJob({
      userId: "11111111-1111-4111-8111-111111111111",
      sourceFiles: [{ filePath: uploadPath, fileName: "sample.webm" }],
      sourceType: "microphone",
      durationSeconds: 42,
    });

    const status = await waitForJobStatus(jobs, created.jobId, "completed");
    expect(status?.status).toBe("completed");
    expect(status?.document?.topic).toBe("Cell Division");
  });

  it("preserves transcript fallback when structuring fails", async () => {
    const { jobs, uploadPath, store } = await setupStore("structure-fail");
    const created = jobs.createJob({
      userId: "11111111-1111-4111-8111-111111111111",
      sourceFiles: [{ filePath: uploadPath, fileName: "sample.webm" }],
      sourceType: "microphone",
      durationSeconds: 42,
    });

    const status = await waitForJobStatus(jobs, created.jobId, "failed");
    expect(status?.status).toBe("failed");
    expect(status?.transcript).toContain("Cells divide");
    expect(status?.retryMode).toBe("transcript");
    const fallback = await store.getTranscriptFallback(created.jobId);
    expect(fallback?.transcript).toContain("Cells divide");
  });

  it("marks pre-transcript transcription failures as retryable from source audio", async () => {
    const { jobs, uploadPath } = await setupStore("transcribe-fail-transient");
    const created = jobs.createJob({
      userId: "11111111-1111-4111-8111-111111111111",
      sourceFiles: [{ filePath: uploadPath, fileName: "sample.webm" }],
      sourceType: "microphone",
      durationSeconds: 42,
    });

    const status = await waitForJobStatus(jobs, created.jobId, "failed");
    expect(status?.status).toBe("failed");
    expect(status?.transcript).toBeUndefined();
    expect(status?.failureKind).toBe("transient_provider");
    expect(status?.retryMode).toBe("source");
    expect(status?.document?.summary).toMatch(/failed before transcript preservation/i);
  });

  it("marks auth transcription failures as non-retryable when source audio is unavailable", async () => {
    const { jobs, store } = await setupStore("success");
    const jobId = "auth-failure-job";
    const documentId = "auth-failure-document";
    const createdAt = new Date().toISOString();

    await store.saveJobSnapshot(jobId, {
      jobId,
      userId: "11111111-1111-4111-8111-111111111111",
      documentId,
      sourceFiles: [],
      sourceType: "upload",
      fileCount: 1,
      durationSeconds: 0,
      createdAt,
      status: "failed",
      stage: "failed",
      progress: 100,
      error: "Incorrect API key provided",
      failureKind: "auth",
      failureStage: "transcribing",
      attemptCount: 1,
      canRetryFromTranscript: false,
      canRetryFromSource: false,
    });

    const status = await jobs.getJob(jobId, "11111111-1111-4111-8111-111111111111");
    expect(status?.failureKind).toBe("auth");
    expect(status?.retryMode).toBe("unavailable");
  });

  it("can retry structuring from stored fallback after in-memory jobs are lost", async () => {
    const setup = await setupStore("structure-fail");
    const created = setup.jobs.createJob({
      userId: "11111111-1111-4111-8111-111111111111",
      sourceFiles: [{ filePath: setup.uploadPath, fileName: "sample.webm" }],
      sourceType: "microphone",
      durationSeconds: 42,
    });

    await waitForJobStatus(setup.jobs, created.jobId, "failed");
    await waitForPersistedSnapshot(setup.store, created.jobId, "failed");

    const recoveredJobs = new JobStore(new FakeProcessor("success"), setup.store, setup.cloudStore);
    const retried = await recoveredJobs.retryStructure(
      created.jobId,
      "11111111-1111-4111-8111-111111111111",
    );

    expect(retried.status).toBe("completed");
    expect(retried.document?.status).toBe("completed");
    expect(retried.document?.topic).toBe("Cell Division");
    const stored = await setup.store.getDocument(retried.document!.id);
    expect(stored?.status).toBe("completed");
  });

  it("prefers saved transcript fallback when a stale failed snapshot has no transcript", async () => {
    const { jobs, store } = await setupStore("success");
    const jobId = "stale-job";
    const documentId = "stale-document";
    const createdAt = new Date().toISOString();

    await store.saveJobSnapshot(jobId, {
      jobId,
      userId: "11111111-1111-4111-8111-111111111111",
      documentId,
      sourceFiles: [],
      sourceType: "upload",
      fileCount: 1,
      durationSeconds: 0,
      createdAt,
      status: "failed",
      stage: "failed",
      progress: 100,
      error: "structured parse failed",
    });

    await store.saveTranscriptFallback({
      jobId,
      transcript: "Cells divide through mitosis and meiosis.",
      sourceType: "upload",
      fileCount: 1,
      documentId,
      durationSeconds: 0,
      createdAt,
    });

    const retried = await jobs.retryStructure(jobId, "11111111-1111-4111-8111-111111111111");

    expect(retried.status).toBe("completed");
    expect(retried.document?.status).toBe("completed");
    expect(retried.document?.rawTranscript).toContain("Cells divide");
  });

  it("retries full processing when a failed snapshot has no transcript but still has source files", async () => {
    const { jobs, uploadPath, store } = await setupStore("success");
    const jobId = "retry-full-job";
    const documentId = "retry-full-document";
    const createdAt = new Date().toISOString();

    await store.saveJobSnapshot(jobId, {
      jobId,
      userId: "11111111-1111-4111-8111-111111111111",
      documentId,
      sourceFiles: [{ filePath: uploadPath, fileName: "sample.webm" }],
      sourceType: "upload",
      fileCount: 1,
      durationSeconds: 0,
      createdAt,
      status: "failed",
      stage: "failed",
      progress: 100,
      error: "Connection error.",
    });

    const retried = await jobs.retryStructure(jobId, "11111111-1111-4111-8111-111111111111");

    expect(retried.status).toBe("processing");
    expect(retried.stage).toBe("uploaded");

    const completed = await waitForJobStatus(jobs, jobId, "completed");
    expect(completed.document?.status).toBe("completed");
  });

  it("throws a specific error when retry is requested after failure before transcript preservation and the original upload is no longer available", async () => {
    const { jobs, store } = await setupStore("success");
    const jobId = "no-retry-job";
    const documentId = "no-retry-document";
    const createdAt = new Date().toISOString();

    await store.saveJobSnapshot(jobId, {
      jobId,
      userId: "11111111-1111-4111-8111-111111111111",
      documentId,
      sourceFiles: [{ filePath: join(store.uploadDir, "missing.webm"), fileName: "missing.webm" }],
      sourceType: "upload",
      fileCount: 1,
      durationSeconds: 0,
      createdAt,
      status: "failed",
      stage: "failed",
      progress: 100,
      error: "Connection error.",
    });

    await expect(
      jobs.retryStructure(jobId, "11111111-1111-4111-8111-111111111111"),
    ).rejects.toThrow(
      "This lecture failed before a transcript was preserved",
    );
  });

  it("rehydrates persisted jobs after a restart and keeps them queryable", async () => {
    const setup = await setupStore("success");
    const created = setup.jobs.createJob({
      userId: "11111111-1111-4111-8111-111111111111",
      sourceFiles: [{ filePath: setup.uploadPath, fileName: "sample.webm" }],
      sourceType: "microphone",
      durationSeconds: 42,
    });

    await waitForJobStatus(setup.jobs, created.jobId, "completed");

    const recoveredJobs = new JobStore(new FakeProcessor("success"), setup.store, setup.cloudStore);
    await recoveredJobs.rehydratePersistedJobs();

    const status = await recoveredJobs.getJob(
      created.jobId,
      "11111111-1111-4111-8111-111111111111",
    );
    expect(status?.status).toBe("completed");
    expect(status?.document?.topic).toBe("Cell Division");
  });

  it("concatenates upload transcripts in file order into one document", async () => {
    const { jobs, uploadPathOne, uploadPathTwo } = await setupStore("success");
    const created = jobs.createJob({
      userId: "11111111-1111-4111-8111-111111111111",
      sourceFiles: [
        { filePath: uploadPathOne, fileName: "part-1.webm" },
        { filePath: uploadPathTwo, fileName: "part-2.webm" },
      ],
      sourceType: "upload",
      durationSeconds: 0,
    });

    const status = await waitForJobStatus(jobs, created.jobId, "completed");
    expect(status?.status).toBe("completed");
    expect(status?.document?.sourceType).toBe("upload");
    expect(status?.document?.fileCount).toBe(2);
    expect(status?.document?.rawTranscript).toBe(
      "Part one covers prophase.\n\nPart two covers metaphase.",
    );
  });
});
