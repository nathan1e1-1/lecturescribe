import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";

import type { InputSource, LectureDocument } from "@lecturescribe/shared";

import { createRouter } from "../api/router";
import { JobStore } from "../jobs/job-store";
import type { LectureProcessor } from "../openai/lecture-processor";
import { FileStore } from "../storage/file-store";

class RouterProcessor implements LectureProcessor {
  async transcribeAudio() {
    return "Transcript";
  }

  async generateStructuredDocument(input: {
    transcript: string;
    sourceType: InputSource;
    fileCount?: number;
    durationSeconds: number;
    createdAt: string;
    documentId: string;
  }): Promise<LectureDocument> {
    return {
      id: input.documentId,
      title: "Lecture",
      topic: "Lecture",
      subtopics: [
        {
          title: "Section",
          explanation: "Explanation",
          keyPoints: ["Point"],
        },
      ],
      keyTerms: [{ term: "Term", definition: "Definition" }],
      summary: "Summary",
      learningObjectives: ["Objective"],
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

const createTestApp = async () => {
  const root = await mkdtemp(join(tmpdir(), "lecturescribe-router-"));
  const fileStore = new FileStore(root);
  await fileStore.init();
  const app = express();
  app.use(createRouter(new JobStore(new RouterProcessor(), fileStore), fileStore));
  return app;
};

describe("createRouter", () => {
  it("accepts multiple files for upload jobs", async () => {
    const app = await createTestApp();
    const server = app.listen();

    const response = await request(server)
      .post("/api/jobs")
      .field("sourceType", "upload")
      .field("durationSeconds", "0")
      .attach("audio", Buffer.from("one"), "part-1.webm")
      .attach("audio", Buffer.from("two"), "part-2.webm");

    server.close();

    expect(response.status).toBe(202);
    expect(response.body.jobId).toBeTruthy();
  });

  it("rejects microphone jobs with multiple files", async () => {
    const app = await createTestApp();
    const server = app.listen();

    const response = await request(server)
      .post("/api/jobs")
      .field("sourceType", "microphone")
      .field("durationSeconds", "12")
      .attach("audio", Buffer.from("one"), "lecture-1.webm")
      .attach("audio", Buffer.from("two"), "lecture-2.webm");

    server.close();

    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/exactly one audio file/i);
  });
});
