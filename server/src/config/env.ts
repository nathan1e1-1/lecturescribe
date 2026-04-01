import { z } from "zod";

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().default(3001),
    OPENAI_API_KEY: z.string().default(""),
    OPENAI_TRANSCRIPTION_MODEL: z.string().default("whisper-1"),
    OPENAI_STRUCTURING_MODEL: z.string().default("gpt-4.1-mini"),
    GROQ_API_KEY: z.string().default(""),
    GROQ_TRANSCRIPTION_MODEL: z.string().default("whisper-large-v3-turbo"),
    GROQ_STRUCTURING_MODEL: z.string().default("openai/gpt-oss-20b"),
    TRANSCRIPTION_PROVIDER: z.enum(["groq", "openai"]).default("groq"),
    STRUCTURING_PROVIDER: z.enum(["groq", "openai"]).default("groq"),
    TRANSCRIPTION_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
    DATA_DIR: z.string().default(".data"),
    CORS_ORIGIN: z.string().default("*"),
  })
  .superRefine((value, ctx) => {
    const usesGroq =
      value.TRANSCRIPTION_PROVIDER === "groq" || value.STRUCTURING_PROVIDER === "groq";
    const usesOpenAI =
      value.TRANSCRIPTION_PROVIDER === "openai" || value.STRUCTURING_PROVIDER === "openai";

    if (usesGroq && !value.GROQ_API_KEY.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "GROQ_API_KEY is required when a Groq provider is enabled",
        path: ["GROQ_API_KEY"],
      });
    }

    if (usesOpenAI && !value.OPENAI_API_KEY.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "OPENAI_API_KEY is required when an OpenAI provider is enabled",
        path: ["OPENAI_API_KEY"],
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export const loadEnv = (input: NodeJS.ProcessEnv = process.env): Env => {
  const parsed = envSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => issue.message).join(", ");
    throw new Error(`Invalid environment: ${issues}`);
  }
  return parsed.data;
};
