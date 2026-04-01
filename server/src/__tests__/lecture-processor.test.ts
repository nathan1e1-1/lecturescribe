import { describe, expect, it, vi } from "vitest";

import {
  TranscriptionRequestFailedError,
  classifyOpenAIError,
  coerceStructuredLecture,
  retryTranscriptionRequest,
} from "../openai/lecture-processor";

describe("coerceStructuredLecture", () => {
  it("fills in a valid structured note from partial model output", () => {
    const result = coerceStructuredLecture(
      {
        topic: "Cell division",
        subtopics: [],
        keyTerms: [],
        summary: "",
        learningObjectives: [],
      },
      "Cell division includes mitosis and meiosis. Mitosis supports growth and repair.",
    );

    expect(result.topic).toBe("Cell division");
    expect(result.subtopics.length).toBeGreaterThan(0);
    expect(result.keyTerms.length).toBeGreaterThan(0);
    expect(result.summary.length).toBeGreaterThan(0);
    expect(result.learningObjectives.length).toBeGreaterThan(0);
  });

  it("preserves useful valid fields while repairing empty nested values", () => {
    const result = coerceStructuredLecture(
      {
        topic: "Photosynthesis",
        subtopics: [
          {
            title: "Light reactions",
            explanation: "",
            keyPoints: [],
          },
        ],
        keyTerms: [
          {
            term: "ATP",
            definition: "",
          },
        ],
        summary: "Photosynthesis captures light energy.",
        learningObjectives: ["Explain the stages of photosynthesis."],
      },
      "Photosynthesis captures light energy and stores it as chemical energy.",
    );

    expect(result.topic).toBe("Photosynthesis");
    expect(result.subtopics[0]?.title).toBe("Light reactions");
    expect(result.subtopics[0]?.explanation.length).toBeGreaterThan(0);
    expect(result.subtopics[0]?.keyPoints.length).toBeGreaterThan(0);
    expect(result.keyTerms[0]?.term).toBeTruthy();
    expect(result.keyTerms[0]?.definition.length).toBeGreaterThan(0);
  });
});

describe("classifyOpenAIError", () => {
  it("marks connection-style errors as transient provider failures", () => {
    const result = classifyOpenAIError(new Error("Connection error."));

    expect(result.failureKind).toBe("transient_provider");
    expect(result.retryable).toBe(true);
  });

  it("marks auth failures as non-retryable", () => {
    const result = classifyOpenAIError({
      message: "Incorrect API key provided",
      status: 401,
    });

    expect(result.failureKind).toBe("auth");
    expect(result.retryable).toBe(false);
  });

  it("marks invalid request failures as non-retryable request errors", () => {
    const result = classifyOpenAIError({
      message: "Unsupported audio format",
      status: 400,
    });

    expect(result.failureKind).toBe("request");
    expect(result.retryable).toBe(false);
  });
});

describe("retryTranscriptionRequest", () => {
  it("retries transient transcription failures and eventually succeeds", async () => {
    let attempts = 0;

    const result = await retryTranscriptionRequest({
      jobId: "retry-job",
      sleep: async () => {},
      operation: async () => {
        attempts += 1;
        if (attempts < 3) {
          throw new Error("Connection error.");
        }

        return "Recovered transcript";
      },
    });

    expect(result.transcript).toBe("Recovered transcript");
    expect(result.attemptCount).toBe(3);
  });

  it("does not retry auth failures", async () => {
    const logger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };

    await expect(
      retryTranscriptionRequest({
        jobId: "auth-job",
        logger,
        sleep: async () => {},
        operation: async () => {
          throw {
            message: "Incorrect API key provided",
            status: 401,
          };
        },
      }),
    ).rejects.toBeInstanceOf(TranscriptionRequestFailedError);

    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("does not retry permanent request failures", async () => {
    let attempts = 0;

    await expect(
      retryTranscriptionRequest({
        jobId: "request-job",
        sleep: async () => {},
        operation: async () => {
          attempts += 1;
          throw {
            message: "Unsupported audio format",
            status: 400,
          };
        },
      }),
    ).rejects.toMatchObject({
      failureKind: "request",
      attempts: 1,
    });

    expect(attempts).toBe(1);
  });

  it("exhausts bounded retries for transient failures", async () => {
    await expect(
      retryTranscriptionRequest({
        jobId: "exhausted-job",
        sleep: async () => {},
        operation: async () => {
          throw new Error("Connection error.");
        },
      }),
    ).rejects.toMatchObject({
      failureKind: "transient_provider",
      attempts: 3,
    });
  });
});
