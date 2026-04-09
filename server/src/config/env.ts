import { z } from "zod";

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().default(3001),
    SUPABASE_URL: z.string().url(),
    SUPABASE_ANON_KEY: z.string().min(1),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
    AUTH_EMAIL_REDIRECT_URL: z.string().url().optional(),
    AUTH_RESET_PASSWORD_REDIRECT_URL: z.string().url().optional(),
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
    CORS_ORIGIN: z.string().default("http://localhost:3001"),
    AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
    AUTH_RATE_LIMIT_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
    AUTH_REFRESH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(60),
    JOB_MUTATION_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
    JOB_POLL_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
    DOCUMENT_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
    HEALTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60 * 1000),
    HEALTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(60),
    DIAGNOSTICS_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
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

    if (value.CORS_ORIGIN.split(",").some((origin) => origin.includes("*"))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "CORS_ORIGIN must be an explicit allowlist and cannot contain wildcard entries",
        path: ["CORS_ORIGIN"],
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
