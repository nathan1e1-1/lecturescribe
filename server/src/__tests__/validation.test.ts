import { describe, expect, it } from "vitest";

import { structuredLectureSchema } from "@lecturescribe/shared";

import { loadEnv } from "../config/env";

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

  it("fails clearly when OPENAI_API_KEY is missing", () => {
    expect(() =>
      loadEnv({
        PORT: "3001",
        OPENAI_API_KEY: "",
      }),
    ).toThrow(/OPENAI_API_KEY is required/);
  });
});
