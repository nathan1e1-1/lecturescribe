import type { Env } from "../config/env";
import {
  CompositeLectureProcessor,
  GroqNoteStructurer,
  GroqTranscriptionProvider,
  OpenAINoteStructurer,
  OpenAITranscriptionProvider,
} from "../openai/lecture-processor";

export const createLectureProcessor = (env: Env) => {
  const transcriptionProvider =
    env.TRANSCRIPTION_PROVIDER === "openai"
      ? new OpenAITranscriptionProvider(env)
      : new GroqTranscriptionProvider(env);

  const noteStructurer =
    env.STRUCTURING_PROVIDER === "openai"
      ? new OpenAINoteStructurer(env)
      : new GroqNoteStructurer(env);

  return new CompositeLectureProcessor(transcriptionProvider, noteStructurer);
};

export const getProviderDiagnostics = (env: Env) => ({
  environment: env.NODE_ENV,
  dataDir: env.DATA_DIR,
  transcription: {
    provider: env.TRANSCRIPTION_PROVIDER,
    model:
      env.TRANSCRIPTION_PROVIDER === "openai"
        ? env.OPENAI_TRANSCRIPTION_MODEL
        : env.GROQ_TRANSCRIPTION_MODEL,
    timeoutMs: env.TRANSCRIPTION_TIMEOUT_MS,
    hasRequiredKey:
      env.TRANSCRIPTION_PROVIDER === "openai"
        ? Boolean(env.OPENAI_API_KEY)
        : Boolean(env.GROQ_API_KEY),
  },
  structuring: {
    provider: env.STRUCTURING_PROVIDER,
    model:
      env.STRUCTURING_PROVIDER === "openai"
        ? env.OPENAI_STRUCTURING_MODEL
        : env.GROQ_STRUCTURING_MODEL,
    hasRequiredKey:
      env.STRUCTURING_PROVIDER === "openai"
        ? Boolean(env.OPENAI_API_KEY)
        : Boolean(env.GROQ_API_KEY),
  },
});
