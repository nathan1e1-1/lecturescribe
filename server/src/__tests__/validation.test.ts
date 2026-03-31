import { describe, expect, it } from "vitest";

import { structuredLectureSchema } from "@lecturescribe/shared";

import { loadEnv } from "../config/env";

describe("validation", () => {
  it("rejects malformed structured lecture payloads", () => {
    const result = structuredLectureSchema.safeParse({
      topic: "Photosynthesis",
      subtopics: [],
      keyTerms: [],
      summary: "",
      learningObjectives: [],
      sourceType: "microphone",
      durationSeconds: 12,
    });

    expect(result.success).toBe(false);
  });

  it("fails clearly when OPENAI_API_KEY is missing", () => {
    expect(() =>
      loadEnv({
        PORT: "3001",
        OPENAI_API_KEY: "",
      }),
    ).toThrow(/OPENAI_API_KEY is required/);
  });
});
