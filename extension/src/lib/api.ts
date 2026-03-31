import {
  jobResponseSchema,
  jobStatusResponseSchema,
  type InputSource,
  type LectureDocument,
} from "@lecturescribe/shared";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3001";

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
    throw new Error("Upload failed");
  }

  return jobResponseSchema.parse(await response.json());
};

export const getJobStatus = async (jobId: string) => {
  const response = await fetch(`${API_BASE_URL}/api/jobs/${jobId}`);
  if (!response.ok) {
    throw new Error("Unable to fetch processing status");
  }
  return jobStatusResponseSchema.parse(await response.json());
};

export const retryStructuring = async (jobId: string) => {
  const response = await fetch(`${API_BASE_URL}/api/jobs/${jobId}/retry-structure`, {
    method: "POST",
  });
  if (!response.ok) {
    throw new Error("Unable to retry note generation");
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
    throw new Error("Unable to export this lecture");
  }

  return response.blob();
};
