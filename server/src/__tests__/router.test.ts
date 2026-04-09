import { createServer, type Server } from "node:http";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";

import type { AuthCredentials, AuthSession, AuthStatus, AuthUser, InputSource, LectureDocument, RefreshSessionInput, ResetPasswordInput, SignOutInput } from "@lecturescribe/shared";

import { createRouter } from "../api/router";
import { type AuthService, AuthServiceError } from "../auth/service";
import { InMemoryCloudStore } from "../cloud/store";
import { loadEnv } from "../config/env";
import { JobStore } from "../jobs/job-store";
import type { LectureProcessor } from "../openai/lecture-processor";
import { FileStore } from "../storage/file-store";

class RouterProcessor implements LectureProcessor {
  constructor(private readonly mode: "success" | "structure-fail" = "success") {}

  async transcribeAudio() {
    return { transcript: "Transcript", attemptCount: 1 };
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

class TestAuthService implements AuthService {
  readonly validUser: AuthUser = {
    id: "11111111-1111-4111-8111-111111111111",
    email: "student@example.com",
    emailVerified: true,
  };

  async signUp(_input: AuthCredentials): Promise<AuthStatus> {
    return { ok: true, message: "Check your email to verify your account before signing in." };
  }

  async signIn(_input: AuthCredentials): Promise<AuthSession> {
    throw new AuthServiceError(401, "Invalid email or password.");
  }

  async resetPassword(_input: ResetPasswordInput): Promise<AuthStatus> {
    return { ok: true, message: "If that email exists, a reset link has been sent." };
  }

  async refresh(_input: RefreshSessionInput): Promise<AuthSession> {
    return {
      accessToken: "test-access-token",
      refreshToken: "test-refresh-token",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      user: this.validUser,
    };
  }

  async signOut(_input: SignOutInput & { accessToken?: string | undefined }): Promise<AuthStatus> {
    return { ok: true, message: "Signed out." };
  }

  async verifyAccessToken(token: string): Promise<AuthUser> {
    if (token === "test-access-token") {
      return this.validUser;
    }

    throw new AuthServiceError(401, "Authentication is required.");
  }
}

const authHeader = { Authorization: "Bearer test-access-token" };
const activeServers = new Set<Server>();

const closeServer = (server: Server) =>
  new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });

afterEach(async () => {
  await Promise.all([...activeServers].map(closeServer));
  activeServers.clear();
});

const waitForJobStatus = async (
  server: Server,
  jobId: string,
  expectedStatus: "completed" | "failed",
  attempts = 40,
) => {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const response = await request(server).get(`/api/jobs/${jobId}`).set(authHeader);
    if (response.status === 200 && response.body.status === expectedStatus) {
      return response;
    }

    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  throw new Error(`Timed out waiting for router job ${jobId} to reach ${expectedStatus}`);
};

const createTestApp = async (options?: {
  root?: string;
  processorMode?: "success" | "structure-fail";
}) => {
  const root = options?.root ?? (await mkdtemp(join(tmpdir(), "lecturescribe-router-")));
  const fileStore = new FileStore(root);
  await fileStore.init();
  const app = express();
  app.use(express.json());
  const cloudStore = new InMemoryCloudStore();
  const authService = new TestAuthService();
  app.use(
    createRouter({
      env: loadEnv({
        NODE_ENV: "test",
        PORT: "3001",
        SUPABASE_URL: "https://example.supabase.co",
        SUPABASE_ANON_KEY: "anon-key",
        SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
        GROQ_API_KEY: "groq-key",
        STRUCTURING_PROVIDER: "groq",
        TRANSCRIPTION_PROVIDER: "groq",
        CORS_ORIGIN: "http://localhost:3001,chrome-extension://abc123",
      }),
      authService,
      cloudStore,
      jobStore: new JobStore(new RouterProcessor(options?.processorMode ?? "success"), fileStore, cloudStore),
      fileStore,
      diagnostics: {
        transcription: { provider: "groq", hasRequiredKey: true },
        structuring: { provider: "openai", hasRequiredKey: true },
      },
    }),
  );
  const server = await new Promise<Server>((resolve) => {
    const nextServer = createServer(app);
    nextServer.listen(0, () => resolve(nextServer));
  });
  activeServers.add(server);
  return { app, server, root, fileStore, authService };
};

describe("createRouter", () => {
  it("rejects unauthenticated access to document history", async () => {
    const { server } = await createTestApp();

    const response = await request(server).get("/api/documents");

    expect(response.status).toBe(401);
  });

  it("serves a friendly auth completion page for email verification", async () => {
    const { server } = await createTestApp();

    const response = await request(server).get("/auth/complete?mode=verify");

    expect(response.status).toBe(200);
    expect(response.text).toMatch(/Email verification complete/i);
    expect(response.text).toMatch(/Return to LectureScribe and sign in/i);
  });

  it("rate limits repeated sign-in attempts after five tries", async () => {
    const { server } = await createTestApp();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await request(server).post("/api/auth/sign-in").send({
        email: "student@example.com",
        password: "password123",
      });

      expect(response.status).not.toBe(429);
    }

    const blocked = await request(server).post("/api/auth/sign-in").send({
      email: "student@example.com",
      password: "password123",
    });

    expect(blocked.status).toBe(429);
  });

  it("rejects traversal-like job identifiers before any lookup happens", async () => {
    const { server } = await createTestApp();

    const response = await request(server).get("/api/jobs/%2e%2e%2fsecret");

    expect(response.status).toBe(400);
  });

  it("accepts multiple files for upload jobs", async () => {
    const { server } = await createTestApp();
    const response = await request(server)
      .post("/api/jobs")
      .set(authHeader)
      .field("sourceType", "upload")
      .field("durationSeconds", "0")
      .attach("audio", Buffer.from("one"), "part-1.webm")
      .attach("audio", Buffer.from("two"), "part-2.webm");

    expect(response.status).toBe(202);
    expect(response.body.jobId).toBeTruthy();
  });

  it("rejects microphone jobs with multiple files", async () => {
    const { server } = await createTestApp();
    const response = await request(server)
      .post("/api/jobs")
      .set(authHeader)
      .field("sourceType", "microphone")
      .field("durationSeconds", "12")
      .attach("audio", Buffer.from("one"), "lecture-1.webm")
      .attach("audio", Buffer.from("two"), "lecture-2.webm");

    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/exactly one audio file/i);
  });

  it("serves persisted job status after a router restart", async () => {
    const { server, root } = await createTestApp();
    const created = await request(server)
      .post("/api/jobs")
      .set(authHeader)
      .field("sourceType", "upload")
      .field("durationSeconds", "0")
      .attach("audio", Buffer.from("one"), "part-1.webm");

    await new Promise((resolve) => setTimeout(resolve, 10));

    const restarted = await createTestApp({ root });
    const status = await waitForJobStatus(restarted.server, created.body.jobId, "completed");

    expect(status.status).toBe(200);
    expect(status.body.status).toBe("completed");
    expect(status.body.document?.topic).toBe("Lecture");
  });

  it("retries structuring from persisted fallback after a router restart", async () => {
    const { server, root } = await createTestApp({ processorMode: "structure-fail" });
    const created = await request(server)
      .post("/api/jobs")
      .set(authHeader)
      .field("sourceType", "upload")
      .field("durationSeconds", "0")
      .attach("audio", Buffer.from("one"), "part-1.webm");

    await new Promise((resolve) => setTimeout(resolve, 10));

    const restarted = await createTestApp({ root, processorMode: "success" });
    const retried = await request(restarted.server)
      .post(`/api/jobs/${created.body.jobId}/retry-structure`)
      .set(authHeader);

    expect(retried.status).toBe(200);
    expect(retried.body.status).toBe("completed");
    expect(retried.body.document?.status).toBe("completed");
  });

  it("returns 409 when retry is impossible because no transcript or source audio remains", async () => {
    const { server, fileStore } = await createTestApp();
    const jobId = "22222222-2222-4222-8222-222222222222";
    const documentId = "33333333-3333-4333-8333-333333333333";
    const createdAt = new Date().toISOString();

    await fileStore.saveJobSnapshot(jobId, {
      jobId,
      userId: "11111111-1111-4111-8111-111111111111",
      documentId,
      sourceFiles: [{ filePath: join(fileStore.uploadDir, "missing.webm"), fileName: "missing.webm" }],
      sourceType: "upload",
      fileCount: 1,
      durationSeconds: 0,
      createdAt,
      status: "failed",
      stage: "failed",
      progress: 100,
      error: "Connection error.",
    });

    const response = await request(server).post(`/api/jobs/${jobId}/retry-structure`).set(authHeader);

    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/failed before a transcript was preserved/i);
  });

  it("serves development diagnostics for provider wiring", async () => {
    const { server } = await createTestApp();

    const response = await request(server).get("/diagnostics");

    expect(response.status).toBe(200);
    expect(response.body.transcription.provider).toBeTruthy();
    expect(response.body.structuring.provider).toBeTruthy();
    expect(response.body.transcription).not.toHaveProperty("apiKey");
    expect(response.body.structuring).not.toHaveProperty("apiKey");
  });
});
