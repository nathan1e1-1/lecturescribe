import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().default(3001),
  OPENAI_API_KEY: z.string().min(1, "OPENAI_API_KEY is required"),
  OPENAI_TRANSCRIPTION_MODEL: z.string().default("whisper-1"),
  OPENAI_STRUCTURING_MODEL: z.string().default("gpt-4.1-mini"),
  DATA_DIR: z.string().default(".data"),
  CORS_ORIGIN: z.string().default("*"),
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

