import { z } from "zod";

export const inputSourceSchema = z.enum(["microphone", "upload"]);
export type InputSource = z.infer<typeof inputSourceSchema>;

export const sessionStatusSchema = z.enum([
  "idle",
  "requestingPermission",
  "recording",
  "paused",
  "uploading",
  "processing",
  "ready",
  "error",
]);
export type SessionStatus = z.infer<typeof sessionStatusSchema>;

export const processingStatusSchema = z.enum([
  "queued",
  "processing",
  "completed",
  "failed",
]);
export type ProcessingStatus = z.infer<typeof processingStatusSchema>;

export const processingStageSchema = z.enum([
  "uploaded",
  "transcribing",
  "structuring",
  "completed",
  "failed",
]);
export type ProcessingStage = z.infer<typeof processingStageSchema>;

export const subtopicSchema = z.object({
  title: z.string().min(1),
  explanation: z.string().min(1),
  keyPoints: z.array(z.string().min(1)).min(1),
});
export type Subtopic = z.infer<typeof subtopicSchema>;

export const keyTermSchema = z.object({
  term: z.string().min(1),
  definition: z.string().min(1),
});
export type KeyTerm = z.infer<typeof keyTermSchema>;

export const lectureDocumentSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  topic: z.string().min(1),
  subtopics: z.array(subtopicSchema).min(1),
  keyTerms: z.array(keyTermSchema).min(1),
  summary: z.string().min(1),
  learningObjectives: z.array(z.string().min(1)).min(1),
  sourceType: inputSourceSchema,
  fileCount: z.number().int().positive().optional(),
  durationSeconds: z.number().nonnegative(),
  createdAt: z.string().min(1),
  rawTranscript: z.string().optional(),
  status: z.enum(["completed", "fallback", "error"]),
  remoteDocumentId: z.string().min(1).optional(),
});
export type LectureDocument = z.infer<typeof lectureDocumentSchema>;

export const structuredLectureSchema = z.object({
  topic: z.string().min(1),
  subtopics: z.array(subtopicSchema).min(1),
  keyTerms: z.array(keyTermSchema).min(1),
  summary: z.string().min(1),
  learningObjectives: z.array(z.string().min(1)).min(1),
});
export type StructuredLecture = z.infer<typeof structuredLectureSchema>;

export const transcriptFallbackSchema = z.object({
  jobId: z.string().min(1),
  transcript: z.string().min(1),
  sourceType: inputSourceSchema,
  durationSeconds: z.number().nonnegative(),
  createdAt: z.string().min(1),
});
export type TranscriptFallback = z.infer<typeof transcriptFallbackSchema>;

export const jobResponseSchema = z.object({
  jobId: z.string().min(1),
  status: processingStatusSchema,
});
export type JobResponse = z.infer<typeof jobResponseSchema>;

export const jobStatusResponseSchema = z.object({
  jobId: z.string().min(1),
  status: processingStatusSchema,
  stage: processingStageSchema,
  progress: z.number().min(0).max(100),
  document: lectureDocumentSchema.optional(),
  transcript: z.string().optional(),
  error: z.string().optional(),
});
export type JobStatusResponse = z.infer<typeof jobStatusResponseSchema>;

export const popupSessionSchema = z.object({
  sessionId: z.string().min(1),
  status: sessionStatusSchema,
  sourceType: inputSourceSchema.optional(),
  fileCount: z.number().int().positive().optional(),
  processingStartedAt: z.string().optional(),
  processingStageStartedAt: z.string().optional(),
  startedAt: z.string().nullable(),
  elapsedSeconds: z.number().nonnegative(),
  maxDurationSeconds: z.number().positive(),
  warningAtSeconds: z.number().positive(),
  warningIssued: z.boolean(),
  processingStage: processingStageSchema.optional(),
  processingProgress: z.number().min(0).max(100).optional(),
  jobId: z.string().optional(),
  documentId: z.string().optional(),
  error: z.string().optional(),
});
export type PopupSession = z.infer<typeof popupSessionSchema>;

export const createEmptyLectureDocument = (
  partial: Pick<LectureDocument, "id" | "sourceType" | "durationSeconds" | "createdAt"> & {
    rawTranscript?: string;
    fileCount?: number;
  },
): LectureDocument => ({
  id: partial.id,
  title: "Untitled Lecture",
  topic: "Transcript available",
  subtopics: [
    {
      title: "Transcript fallback",
      explanation: "Structured note generation was not available for this recording yet.",
      keyPoints: ["Use retry to generate structured notes once processing is available."],
    },
  ],
  keyTerms: [{ term: "Transcript", definition: "Raw transcript preserved for retry and review." }],
  summary: "This lecture currently has transcript-only fallback content.",
  learningObjectives: ["Review the preserved transcript and retry structured note generation."],
  sourceType: partial.sourceType,
  fileCount: partial.fileCount,
  durationSeconds: partial.durationSeconds,
  createdAt: partial.createdAt,
  rawTranscript: partial.rawTranscript,
  status: "fallback",
});
