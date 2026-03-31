import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { InputSource, LectureDocument } from "@lecturescribe/shared";

import { JobStore } from "../jobs/job-store";
import type { LectureProcessor } from "../openai/lecture-processor";
import { FileStore } from "../storage/file-store";

class FakeProcessor implements LectureProcessor {
  constructor(private readonly mode: "success" | "structure-fail") {}

  async transcribeAudio(input: { filePath: string; fileName?: string }) {
    if (input.fileName?.includes("part-1")) {
      return "Part one covers prophase.";
    }

    if (input.fileName?.includes("part-2")) {
      return "Part two covers metaphase.";
    }

    return "Cells divide through mitosis and meiosis.";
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

const setupStore = async (mode: "success" | "structure-fail") => {
  const root = await mkdtemp(join(tmpdir(), "lecturescribe-server-"));
  const store = new FileStore(root);
  await store.init();
  const uploadPath = join(store.uploadDir, "sample.webm");
  const uploadPathTwo = join(store.uploadDir, "part-2.webm");
  const uploadPathOne = join(store.uploadDir, "part-1.webm");
  await writeFile(uploadPath, "audio");
  await writeFile(uploadPathOne, "audio-one");
  await writeFile(uploadPathTwo, "audio-two");
  const jobs = new JobStore(new FakeProcessor(mode), store);
  return { jobs, uploadPath, uploadPathOne, uploadPathTwo, store };
};

describe("JobStore", () => {
  it("completes jobs and persists documents", async () => {
    const { jobs, uploadPath, store } = await setupStore("success");
    const created = jobs.createJob({
      sourceFiles: [{ filePath: uploadPath, fileName: "sample.webm" }],
      sourceType: "microphone",
      durationSeconds: 42,
    });

    await new Promise((resolve) => setTimeout(resolve, 10));

    const status = jobs.getJob(created.jobId);
    expect(status?.status).toBe("completed");
    expect(status?.document?.topic).toBe("Cell Division");
    const stored = await store.getDocument(status!.document!.id);
    expect(stored?.title).toBe("Cell Division");
  });

  it("preserves transcript fallback when structuring fails", async () => {
    const { jobs, uploadPath, store } = await setupStore("structure-fail");
    const created = jobs.createJob({
      sourceFiles: [{ filePath: uploadPath, fileName: "sample.webm" }],
      sourceType: "microphone",
      durationSeconds: 42,
    });

    await new Promise((resolve) => setTimeout(resolve, 10));

    const status = jobs.getJob(created.jobId);
    expect(status?.status).toBe("failed");
    expect(status?.transcript).toContain("Cells divide");
    const fallback = await store.getTranscriptFallback(created.jobId);
    expect(fallback?.transcript).toContain("Cells divide");
  });

  it("concatenates upload transcripts in file order into one document", async () => {
    const { jobs, uploadPathOne, uploadPathTwo } = await setupStore("success");
    const created = jobs.createJob({
      sourceFiles: [
        { filePath: uploadPathOne, fileName: "part-1.webm" },
        { filePath: uploadPathTwo, fileName: "part-2.webm" },
      ],
      sourceType: "upload",
      durationSeconds: 0,
    });

    await new Promise((resolve) => setTimeout(resolve, 10));

    const status = jobs.getJob(created.jobId);
    expect(status?.status).toBe("completed");
    expect(status?.document?.sourceType).toBe("upload");
    expect(status?.document?.fileCount).toBe(2);
    expect(status?.document?.rawTranscript).toBe(
      "Part one covers prophase.\n\nPart two covers metaphase.",
    );
  });
});
