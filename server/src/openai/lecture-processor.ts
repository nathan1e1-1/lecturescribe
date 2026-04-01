import { basename } from "node:path";
import { readFile } from "node:fs/promises";

import OpenAI from "openai";
import { toFile } from "openai/uploads";

import {
  type FailureKind,
  lectureDocumentSchema,
  structuredLectureSchema,
  type InputSource,
  type LectureDocument,
  type StructuredLecture,
} from "@lecturescribe/shared";

import type { Env } from "../config/env";

const GROQ_OPENAI_BASE_URL = "https://api.groq.com/openai/v1";

const buildPrompt = (transcript: string) => `
You are an expert academic note-taker.
Extract only the educationally relevant lecture content.
Remove filler words, repeated phrases, and administrative tangents.
Return JSON with:
- topic: string
- subtopics: array of { title, explanation, keyPoints[] }
- keyTerms: array of { term, definition }
- summary: string
- learningObjectives: string[]

Requirements:
- Every string must be non-empty.
- Return at least 1 subtopic.
- Return at least 1 key term.
- Return at least 1 learning objective.
- Return only valid JSON.

Transcript:
${transcript}
`;

const buildRepairPrompt = (rawContent: string, validationError: string) => `
Repair this JSON so it matches the required schema exactly.

Schema:
- topic: non-empty string
- subtopics: array with at least 1 item
  - title: non-empty string
  - explanation: non-empty string
  - keyPoints: array with at least 1 non-empty string
- keyTerms: array with at least 1 item
  - term: non-empty string
  - definition: non-empty string
- summary: non-empty string
- learningObjectives: array with at least 1 non-empty string

Validation error:
${validationError}

JSON to repair:
${rawContent}
`;

const collapseWhitespace = (value: string) => value.replace(/\s+/g, " ").trim();

const splitSentences = (transcript: string) =>
  transcript
    .split(/(?<=[.!?])\s+/)
    .map(collapseWhitespace)
    .filter(Boolean);

const firstNonEmpty = (...values: Array<string | undefined>) => {
  for (const value of values) {
    const normalized = value ? collapseWhitespace(value) : "";
    if (normalized) {
      return normalized;
    }
  }

  return "";
};

const toStringArray = (value: unknown) =>
  Array.isArray(value)
    ? value.map((item) => (typeof item === "string" ? collapseWhitespace(item) : "")).filter(Boolean)
    : [];

const safeObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const deriveSummary = (transcript: string) => {
  const sentences = splitSentences(transcript);
  return firstNonEmpty(
    sentences.slice(0, 2).join(" "),
    collapseWhitespace(transcript).slice(0, 280),
    "This lecture covered a set of key concepts that were transcribed successfully.",
  );
};

const deriveKeyPoints = (transcript: string, summary: string) => {
  const candidates = splitSentences(transcript).slice(0, 3);
  return candidates.length > 0 ? candidates : [summary];
};

export const coerceStructuredLecture = (
  candidate: unknown,
  transcript: string,
): StructuredLecture => {
  const objectCandidate = safeObject(candidate);
  const summary = firstNonEmpty(
    typeof objectCandidate.summary === "string" ? objectCandidate.summary : undefined,
    deriveSummary(transcript),
  );
  const topic = firstNonEmpty(
    typeof objectCandidate.topic === "string" ? objectCandidate.topic : undefined,
    summary.split(".")[0],
    "Lecture Notes",
  );

  const subtopics = Array.isArray(objectCandidate.subtopics)
    ? objectCandidate.subtopics
        .map((item) => {
          const subtopic = safeObject(item);
          const explanation = firstNonEmpty(
            typeof subtopic.explanation === "string" ? subtopic.explanation : undefined,
            summary,
          );
          const title = firstNonEmpty(
            typeof subtopic.title === "string" ? subtopic.title : undefined,
            topic,
            "Main ideas",
          );
          const keyPoints = toStringArray(subtopic.keyPoints);

          return {
            title,
            explanation,
            keyPoints: keyPoints.length > 0 ? keyPoints : deriveKeyPoints(transcript, explanation),
          };
        })
        .filter(
          (subtopic) =>
            subtopic.title &&
            subtopic.explanation &&
            Array.isArray(subtopic.keyPoints) &&
            subtopic.keyPoints.length > 0,
        )
    : [];

  const keyTerms = Array.isArray(objectCandidate.keyTerms)
    ? objectCandidate.keyTerms
        .map((item) => {
          const keyTerm = safeObject(item);
          return {
            term: firstNonEmpty(typeof keyTerm.term === "string" ? keyTerm.term : undefined),
            definition: firstNonEmpty(
              typeof keyTerm.definition === "string" ? keyTerm.definition : undefined,
            ),
          };
        })
        .filter((item) => item.term && item.definition)
    : [];

  const learningObjectives = toStringArray(objectCandidate.learningObjectives);

  return structuredLectureSchema.parse({
    topic,
    subtopics:
      subtopics.length > 0
        ? subtopics
        : [
            {
              title: topic,
              explanation: summary,
              keyPoints: deriveKeyPoints(transcript, summary),
            },
          ],
    keyTerms:
      keyTerms.length > 0
        ? keyTerms
        : [
            {
              term: topic,
              definition: summary,
            },
          ],
    summary,
    learningObjectives:
      learningObjectives.length > 0
        ? learningObjectives
        : ["Review the main concepts and supporting details from this lecture."],
  });
};

const parseJsonObject = (content: string) => {
  try {
    return JSON.parse(content);
  } catch {
    return null;
  }
};

const wait = async (delayMs: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, delayMs);
  });

const readStatus = (error: unknown): number | undefined => {
  if (!error || typeof error !== "object") {
    return undefined;
  }

  const directStatus = "status" in error ? error.status : undefined;
  if (typeof directStatus === "number") {
    return directStatus;
  }

  const nestedError =
    "error" in error && error.error && typeof error.error === "object" ? error.error : undefined;
  if (nestedError && "status" in nestedError && typeof nestedError.status === "number") {
    return nestedError.status;
  }

  return undefined;
};

const readMessage = (error: unknown) => {
  if (error instanceof Error) {
    return error.message;
  }

  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message;
  }

  return "Unknown OpenAI error";
};

export const classifyOpenAIError = (error: unknown): {
  failureKind: FailureKind;
  retryable: boolean;
  status?: number;
  message: string;
} => {
  const status = readStatus(error);
  const message = readMessage(error);
  const normalizedMessage = message.toLowerCase();

  if (
    status === 401 ||
    status === 403 ||
    normalizedMessage.includes("incorrect api key") ||
    normalizedMessage.includes("invalid api key") ||
    normalizedMessage.includes("unauthorized") ||
    normalizedMessage.includes("forbidden")
  ) {
    return { failureKind: "auth", retryable: false, status, message };
  }

  if (
    status === 400 ||
    status === 404 ||
    status === 413 ||
    status === 415 ||
    status === 422 ||
    normalizedMessage.includes("unsupported") ||
    normalizedMessage.includes("invalid") ||
    normalizedMessage.includes("malformed") ||
    normalizedMessage.includes("unprocessable")
  ) {
    return { failureKind: "request", retryable: false, status, message };
  }

  if (
    status === 408 ||
    status === 409 ||
    status === 429 ||
    (typeof status === "number" && status >= 500) ||
    normalizedMessage.includes("connection error") ||
    normalizedMessage.includes("timeout") ||
    normalizedMessage.includes("timed out") ||
    normalizedMessage.includes("socket") ||
    normalizedMessage.includes("econn") ||
    normalizedMessage.includes("network") ||
    normalizedMessage.includes("rate limit")
  ) {
    return { failureKind: "transient_provider", retryable: true, status, message };
  }

  return { failureKind: "unknown", retryable: false, status, message };
};

export class TranscriptionRequestFailedError extends Error {
  readonly failureKind: FailureKind;
  readonly attempts: number;
  readonly status?: number;

  constructor(input: {
    message: string;
    failureKind: FailureKind;
    attempts: number;
    status?: number;
    cause?: unknown;
  }) {
    super(input.message, input.cause ? { cause: input.cause } : undefined);
    this.name = "TranscriptionRequestFailedError";
    this.failureKind = input.failureKind;
    this.attempts = input.attempts;
    this.status = input.status;
  }
}

interface RetryTranscriptionRequestOptions {
  jobId: string;
  providerLabel?: string;
  operation: () => Promise<string>;
  maxAttempts?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (delayMs: number) => Promise<void>;
  logger?: Pick<Console, "info" | "warn" | "error">;
}

export const retryTranscriptionRequest = async ({
  jobId,
  providerLabel = "unknown",
  operation,
  maxAttempts = 3,
  initialDelayMs = 300,
  maxDelayMs = 1500,
  sleep = wait,
  logger = console,
}: RetryTranscriptionRequestOptions): Promise<{ transcript: string; attemptCount: number }> => {
  let attempts = 0;

  while (attempts < maxAttempts) {
    attempts += 1;

    try {
      logger.info("[LectureScribe] transcription attempt started", {
        jobId,
        provider: providerLabel,
        attempt: attempts,
      });
      const transcript = await operation();
      logger.info("[LectureScribe] transcription attempt succeeded", {
        jobId,
        provider: providerLabel,
        attempt: attempts,
      });
      return { transcript, attemptCount: attempts };
    } catch (error) {
      const classified = classifyOpenAIError(error);
      logger.warn("[LectureScribe] transcription attempt failed", {
        jobId,
        provider: providerLabel,
        attempt: attempts,
        failureKind: classified.failureKind,
        retryable: classified.retryable,
        status: classified.status,
        message: classified.message,
      });

      if (!classified.retryable || attempts >= maxAttempts) {
        logger.error("[LectureScribe] transcription exhausted or non-retryable failure", {
          jobId,
          provider: providerLabel,
          attempt: attempts,
          failureKind: classified.failureKind,
          status: classified.status,
          message: classified.message,
        });
        throw new TranscriptionRequestFailedError({
          message: classified.message,
          failureKind: classified.failureKind,
          attempts,
          status: classified.status,
          cause: error,
        });
      }

      const exponentialDelay = Math.min(
        maxDelayMs,
        initialDelayMs * 2 ** Math.max(0, attempts - 1),
      );
      const jitteredDelay = Math.min(maxDelayMs, exponentialDelay + Math.round(Math.random() * 150));
      await sleep(jitteredDelay);
    }
  }

  throw new TranscriptionRequestFailedError({
    message: "Transcription failed after exhausting retry attempts.",
    failureKind: "unknown",
    attempts,
  });
};

export interface TranscriptionInput {
  jobId?: string;
  filePath: string;
  fileName?: string;
}

export interface TranscriptionResult {
  transcript: string;
  attemptCount: number;
}

export interface StructuredDocumentInput {
  transcript: string;
  sourceType: InputSource;
  fileCount?: number;
  durationSeconds: number;
  createdAt: string;
  documentId: string;
}

export interface TranscriptionProvider {
  label: string;
  transcribeAudio(input: TranscriptionInput): Promise<TranscriptionResult>;
}

export interface NoteStructurer {
  label: string;
  generateStructuredDocument(input: StructuredDocumentInput): Promise<LectureDocument>;
}

export interface LectureProcessor {
  transcribeAudio(input: TranscriptionInput): Promise<TranscriptionResult>;
  generateStructuredDocument(input: StructuredDocumentInput): Promise<LectureDocument>;
}

class OpenAICompatibleTranscriptionProvider implements TranscriptionProvider {
  private readonly client: OpenAI;
  readonly label: string;
  private readonly model: string;

  constructor(input: {
    label: string;
    apiKey: string;
    model: string;
    timeoutMs: number;
    baseURL?: string;
  }) {
    this.label = input.label;
    this.model = input.model;
    this.client = new OpenAI({
      apiKey: input.apiKey,
      baseURL: input.baseURL,
      timeout: input.timeoutMs,
    });
  }

  async transcribeAudio(input: TranscriptionInput) {
    const jobId = input.jobId ?? basename(input.filePath);

    return retryTranscriptionRequest({
      jobId,
      providerLabel: this.label,
      operation: async () => {
        const file = await readFile(input.filePath);
        const response = await this.client.audio.transcriptions.create({
          file: await toFile(file, input.fileName ?? basename(input.filePath)),
          model: this.model,
          language: "en",
          response_format: "text",
        });

        return typeof response === "string" ? response : `${response}`;
      },
    });
  }
}

export class OpenAITranscriptionProvider extends OpenAICompatibleTranscriptionProvider {
  constructor(env: Env) {
    super({
      label: "openai",
      apiKey: env.OPENAI_API_KEY,
      model: env.OPENAI_TRANSCRIPTION_MODEL,
      timeoutMs: env.TRANSCRIPTION_TIMEOUT_MS,
    });
  }
}

export class GroqTranscriptionProvider extends OpenAICompatibleTranscriptionProvider {
  constructor(env: Env) {
    super({
      label: "groq",
      apiKey: env.GROQ_API_KEY,
      model: env.GROQ_TRANSCRIPTION_MODEL,
      timeoutMs: env.TRANSCRIPTION_TIMEOUT_MS,
      baseURL: GROQ_OPENAI_BASE_URL,
    });
  }
}

class OpenAICompatibleNoteStructurer implements NoteStructurer {
  readonly label: string;
  private readonly client: OpenAI;
  private readonly model: string;

  constructor(input: {
    label: string;
    apiKey: string;
    model: string;
    baseURL?: string;
  }) {
    this.label = input.label;
    this.model = input.model;
    this.client = new OpenAI({
      apiKey: input.apiKey,
      baseURL: input.baseURL,
    });
  }

  private async requestStructuredContent(transcript: string) {
    const completion = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "You are an expert academic note-taker. Return only valid JSON matching the requested structure.",
        },
        {
          role: "user",
          content: buildPrompt(transcript),
        },
      ],
    });

    return completion.choices[0]?.message?.content ?? "";
  }

  private async repairStructuredContent(rawContent: string, validationError: string) {
    const completion = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "You repair malformed academic-note JSON. Return only valid JSON that satisfies every schema rule.",
        },
        {
          role: "user",
          content: buildRepairPrompt(rawContent, validationError),
        },
      ],
    });

    return completion.choices[0]?.message?.content ?? "";
  }

  async generateStructuredDocument(input: StructuredDocumentInput) {
    const content = await this.requestStructuredContent(input.transcript);
    if (!content) {
      throw new Error("Structured note generation returned empty content");
    }

    let structuredData: StructuredLecture | null = null;
    const firstParsedObject = parseJsonObject(content);

    try {
      structuredData = structuredLectureSchema.parse(firstParsedObject);
    } catch (error) {
      const validationError =
        error instanceof Error ? error.message : "Structured note response was invalid";
      console.warn("LectureScribe: initial structuring output was invalid, attempting repair.", {
        validationError,
      });

      const repairedContent = await this.repairStructuredContent(content, validationError);
      const repairedObject = parseJsonObject(repairedContent);

      try {
        structuredData = structuredLectureSchema.parse(repairedObject);
      } catch (repairError) {
        const repairMessage =
          repairError instanceof Error ? repairError.message : "Repair response was invalid";
        console.warn("LectureScribe: repaired structuring output was still invalid, coercing locally.", {
          repairMessage,
        });
        structuredData = coerceStructuredLecture(repairedObject ?? firstParsedObject, input.transcript);
      }
    }

    const candidate = lectureDocumentSchema.parse({
      ...structuredData,
      id: input.documentId,
      title: structuredData.topic,
      sourceType: input.sourceType,
      fileCount: input.fileCount,
      durationSeconds: input.durationSeconds,
      createdAt: input.createdAt,
      status: "completed",
      rawTranscript: input.transcript,
    });

    return candidate;
  }
}

export class OpenAINoteStructurer extends OpenAICompatibleNoteStructurer {
  constructor(env: Env) {
    super({
      label: "openai",
      apiKey: env.OPENAI_API_KEY,
      model: env.OPENAI_STRUCTURING_MODEL,
    });
  }
}

export class GroqNoteStructurer extends OpenAICompatibleNoteStructurer {
  constructor(env: Env) {
    super({
      label: "groq",
      apiKey: env.GROQ_API_KEY,
      model: env.GROQ_STRUCTURING_MODEL,
      baseURL: GROQ_OPENAI_BASE_URL,
    });
  }
}

export class CompositeLectureProcessor implements LectureProcessor {
  constructor(
    readonly transcriptionProvider: TranscriptionProvider,
    readonly noteStructurer: NoteStructurer,
  ) {}

  transcribeAudio(input: TranscriptionInput) {
    return this.transcriptionProvider.transcribeAudio(input);
  }

  generateStructuredDocument(input: StructuredDocumentInput) {
    return this.noteStructurer.generateStructuredDocument(input);
  }
}

export class OpenAILectureProcessor extends CompositeLectureProcessor {
  constructor(env: Env) {
    super(new OpenAITranscriptionProvider(env), new OpenAINoteStructurer(env));
  }
}
