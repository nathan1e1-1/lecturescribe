import { describe, expect, it } from "vitest";

import { structuredLectureSchema } from "@lecturescribe/shared";

import { loadEnv } from "../config/env";

const baseEnv = {
  PORT: "3001",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
  CORS_ORIGIN: "http://localhost:3001,chrome-extension://abc123",
};

describe("validation", () => {
  it("accepts the structured note shape returned by the prompt", () => {
    const result = structuredLectureSchema.safeParse({
      topic: "Photosynthesis",
      subtopics: [
        {
          title: "Light-dependent reactions",
          explanation: "These reactions capture energy from sunlight.",
          keyPoints: ["They produce ATP and NADPH"],
        },
      ],
      keyTerms: [{ term: "Chlorophyll", definition: "Pigment that absorbs light." }],
      summary: "Photosynthesis converts light energy into chemical energy.",
      learningObjectives: ["Describe the major stages of photosynthesis"],
    });

    expect(result.success).toBe(true);
  });

  it("rejects malformed structured lecture payloads", () => {
    const result = structuredLectureSchema.safeParse({
      topic: "Photosynthesis",
      subtopics: [],
      keyTerms: [],
      summary: "",
      learningObjectives: [],
    });

    expect(result.success).toBe(false);
  });

  it("fails clearly when OPENAI_API_KEY is missing for OpenAI-backed configurations", () => {
    expect(() =>
      loadEnv({
        ...baseEnv,
        TRANSCRIPTION_PROVIDER: "openai",
        STRUCTURING_PROVIDER: "openai",
        OPENAI_API_KEY: "",
      }),
    ).toThrow(/OPENAI_API_KEY is required/);
  });

  it("defaults transcription to Groq and requires GROQ_API_KEY", () => {
    expect(() =>
      loadEnv({
        ...baseEnv,
        STRUCTURING_PROVIDER: "groq",
        GROQ_API_KEY: "",
      }),
    ).toThrow(/GROQ_API_KEY is required/i);
  });

  it("allows Groq-backed configurations without OPENAI_API_KEY", () => {
    expect(() =>
      loadEnv({
        ...baseEnv,
        TRANSCRIPTION_PROVIDER: "groq",
        STRUCTURING_PROVIDER: "groq",
        GROQ_API_KEY: "groq-key",
      }),
    ).not.toThrow();
  });

  it("rejects wildcard CORS configuration now that auth is enabled", () => {
    expect(() =>
      loadEnv({
        ...baseEnv,
        GROQ_API_KEY: "groq-key",
        CORS_ORIGIN: "chrome-extension://*",
      }),
    ).toThrow(/cannot contain wildcard entries/i);
  });
});
