import { describe, expect, it } from "vitest";

import type { Env } from "../config/env";
import {
  createLectureProcessor,
  getProviderDiagnostics,
} from "../providers/factory";

const baseEnv: Env = {
  NODE_ENV: "test",
  PORT: 3001,
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
  OPENAI_API_KEY: "openai-key",
  OPENAI_STRUCTURING_MODEL: "gpt-4.1-mini",
  OPENAI_TRANSCRIPTION_MODEL: "whisper-1",
  GROQ_API_KEY: "groq-key",
  GROQ_TRANSCRIPTION_MODEL: "whisper-large-v3-turbo",
  GROQ_STRUCTURING_MODEL: "openai/gpt-oss-20b",
  TRANSCRIPTION_PROVIDER: "groq",
  STRUCTURING_PROVIDER: "groq",
  TRANSCRIPTION_TIMEOUT_MS: 25000,
  DATA_DIR: ".data",
  CORS_ORIGIN: "http://localhost:3001,chrome-extension://*",
  AUTH_RATE_LIMIT_WINDOW_MS: 15 * 60 * 1000,
  AUTH_RATE_LIMIT_MAX_ATTEMPTS: 5,
  AUTH_REFRESH_RATE_LIMIT_MAX: 60,
  JOB_MUTATION_RATE_LIMIT_MAX: 20,
  JOB_POLL_RATE_LIMIT_MAX: 300,
  DOCUMENT_RATE_LIMIT_MAX: 120,
  HEALTH_RATE_LIMIT_WINDOW_MS: 60 * 1000,
  HEALTH_RATE_LIMIT_MAX: 60,
  DIAGNOSTICS_RATE_LIMIT_MAX: 10,
};

describe("provider factory", () => {
  it("creates a Groq-backed lecture processor by default", () => {
    const processor = createLectureProcessor(baseEnv);

    expect(processor.transcriptionProvider.label).toBe("groq");
    expect(processor.noteStructurer.label).toBe("groq");
  });

  it("can switch both providers back to OpenAI through config", () => {
    const processor = createLectureProcessor({
      ...baseEnv,
      TRANSCRIPTION_PROVIDER: "openai",
      STRUCTURING_PROVIDER: "openai",
    });

    expect(processor.transcriptionProvider.label).toBe("openai");
    expect(processor.noteStructurer.label).toBe("openai");
  });

  it("reports safe provider diagnostics without exposing secrets", () => {
    const diagnostics = getProviderDiagnostics(baseEnv);

    expect(diagnostics.transcription.provider).toBe("groq");
    expect(diagnostics.transcription.hasRequiredKey).toBe(true);
    expect(diagnostics.structuring.provider).toBe("groq");
    expect(diagnostics.structuring.hasRequiredKey).toBe(true);
    expect(JSON.stringify(diagnostics)).not.toContain("groq-key");
    expect(JSON.stringify(diagnostics)).not.toContain("openai-key");
  });
});
