import { basename } from "node:path";
import { readFile } from "node:fs/promises";

import OpenAI from "openai";
import { toFile } from "openai/uploads";

import {
  lectureDocumentSchema,
  structuredLectureSchema,
  type InputSource,
  type LectureDocument,
} from "@lecturescribe/shared";

import type { Env } from "../config/env";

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

Transcript:
${transcript}
`;

export interface LectureProcessor {
  transcribeAudio(input: { filePath: string; fileName?: string }): Promise<string>;
  generateStructuredDocument(input: {
    transcript: string;
    sourceType: InputSource;
    fileCount?: number;
    durationSeconds: number;
    createdAt: string;
    documentId: string;
  }): Promise<LectureDocument>;
}

export class OpenAILectureProcessor implements LectureProcessor {
  private readonly client: OpenAI;
  private readonly env: Env;

  constructor(env: Env) {
    this.env = env;
    this.client = new OpenAI({ apiKey: env.OPENAI_API_KEY });
  }

  async transcribeAudio(input: { filePath: string; fileName?: string }) {
    const file = await readFile(input.filePath);
    const response = await this.client.audio.transcriptions.create({
      file: await toFile(file, input.fileName ?? basename(input.filePath)),
      model: this.env.OPENAI_TRANSCRIPTION_MODEL,
      language: "en",
      response_format: "text",
    });

    return typeof response === "string" ? response : `${response}`;
  }

  async generateStructuredDocument(input: {
    transcript: string;
    sourceType: InputSource;
    fileCount?: number;
    durationSeconds: number;
    createdAt: string;
    documentId: string;
  }) {
    const completion = await this.client.chat.completions.create({
      model: this.env.OPENAI_STRUCTURING_MODEL,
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
          content: buildPrompt(input.transcript),
        },
      ],
    });

    const content = completion.choices[0]?.message?.content;
    if (!content) {
      throw new Error("Structured note generation returned empty content");
    }

    const parsed = structuredLectureSchema.safeParse(JSON.parse(content));
    if (!parsed.success) {
      throw new Error(`Structured note response was invalid: ${parsed.error.message}`);
    }

    const candidate = lectureDocumentSchema.parse({
      ...parsed.data,
      id: input.documentId,
      title: parsed.data.topic,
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
