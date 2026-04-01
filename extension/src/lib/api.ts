import {
  jobResponseSchema,
  jobStatusResponseSchema,
  type InputSource,
  type LectureDocument,
} from "@lecturescribe/shared";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3001";

export type ApiErrorKind =
  | "network_unavailable"
  | "job_not_found"
  | "retry_not_found"
  | "retry_unavailable"
  | "server_error";

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;

  constructor(kind: ApiErrorKind, message: string, status?: number) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
  }
}

const parseErrorMessage = async (response: Response, fallbackMessage: string) => {
  try {
    const payload = (await response.json()) as { error?: string };
    return payload.error ?? fallbackMessage;
  } catch {
    return fallbackMessage;
  }
};

export const createJob = async (input: {
  sourceType: InputSource;
  durationSeconds: number;
  blob?: Blob;
  audioFiles?: Array<{
    blob: Blob;
    name: string;
  }>;
}) => {
  const formData = new FormData();
  const audioFiles =
    input.audioFiles ??
    (input.blob ? [{ blob: input.blob, name: "lecture.webm" }] : []);

  if (audioFiles.length === 0) {
    throw new Error("No audio files were provided.");
  }

  for (const audioFile of audioFiles) {
    formData.append("audio", audioFile.blob, audioFile.name);
  }
  formData.append("sourceType", input.sourceType);
  formData.append("durationSeconds", `${input.durationSeconds}`);

  const response = await fetch(`${API_BASE_URL}/api/jobs`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    throw new ApiError(
      "server_error",
      await parseErrorMessage(response, "Upload failed"),
      response.status,
    );
  }

  return jobResponseSchema.parse(await response.json());
};

export const getJobStatus = async (jobId: string) => {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/jobs/${jobId}`);
  } catch (error) {
    throw new ApiError(
      "network_unavailable",
      error instanceof Error
        ? `LectureScribe could not reach the backend: ${error.message}`
        : "LectureScribe could not reach the backend.",
    );
  }

  if (!response.ok) {
    if (response.status === 404) {
      throw new ApiError(
        "job_not_found",
        await parseErrorMessage(response, "Processing job not found"),
        response.status,
      );
    }

    throw new ApiError(
      "server_error",
      await parseErrorMessage(response, "Unable to fetch processing status"),
      response.status,
    );
  }
  return jobStatusResponseSchema.parse(await response.json());
};

export const retryStructuring = async (jobId: string) => {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/jobs/${jobId}/retry-structure`, {
      method: "POST",
    });
  } catch (error) {
    throw new ApiError(
      "network_unavailable",
      error instanceof Error
        ? `LectureScribe could not reach the backend: ${error.message}`
        : "LectureScribe could not reach the backend.",
    );
  }

  if (!response.ok) {
    if (response.status === 404) {
      throw new ApiError(
        "retry_not_found",
        await parseErrorMessage(response, "Unable to retry note generation"),
        response.status,
      );
    }

    if (response.status === 409) {
      throw new ApiError(
        "retry_unavailable",
        await parseErrorMessage(response, "This lecture can no longer be retried."),
        response.status,
      );
    }

    throw new ApiError(
      "server_error",
      await parseErrorMessage(response, "Unable to retry note generation"),
      response.status,
    );
  }
  return jobStatusResponseSchema.parse(await response.json());
};

export const downloadDocx = async (document: LectureDocument) => {
  if (!document.remoteDocumentId) {
    throw new Error("This note cannot be exported because its server copy is unavailable.");
  }

  const response = await fetch(
    `${API_BASE_URL}/api/documents/${document.remoteDocumentId}/export/docx`,
  );

  if (!response.ok) {
    throw new ApiError(
      "server_error",
      await parseErrorMessage(response, "Unable to export this lecture"),
      response.status,
    );
  }

  return response.blob();
};
