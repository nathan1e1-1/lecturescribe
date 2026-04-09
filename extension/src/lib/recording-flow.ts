import { ApiError, createJob } from "./api";
import { getRecording, saveRecording } from "./db";
import { clearSessionSnapshot, loadSessionSnapshot, saveSessionSnapshot } from "./storage";
import {
  MAX_DURATION_SECONDS,
  WARNING_AT_SECONDS,
} from "./recording-constants";
import type { AppSession } from "../types/session";

const nowIso = () => new Date().toISOString();

const getFileExtension = (mimeType: string) => {
  if (mimeType.includes("mp4")) {
    return "mp4";
  }

  if (mimeType.includes("mpeg")) {
    return "mp3";
  }

  if (mimeType.includes("wav")) {
    return "wav";
  }

  return "webm";
};

export const buildRecorderSession = (input: {
  sessionId: string;
  status: "requestingPermission" | "recording" | "paused";
  recorderWindowId?: number;
  startedAt: string | null;
  elapsedSeconds: number;
  warningIssued: boolean;
}): AppSession => ({
  sessionId: input.sessionId,
  sourceType: "microphone",
  status: input.status,
  recorderWindowId: input.recorderWindowId,
  startedAt: input.startedAt,
  elapsedSeconds: input.elapsedSeconds,
  maxDurationSeconds: MAX_DURATION_SECONDS,
  warningAtSeconds: WARNING_AT_SECONDS,
  warningIssued: input.warningIssued,
});

export const buildMicrophoneUploadErrorSession = (
  currentSession: AppSession,
  error: unknown,
): AppSession => ({
  ...currentSession,
  recorderWindowId: undefined,
  sourceType: "microphone",
  status: "error",
  connectionState: "connected",
  retryableErrorKind:
    error instanceof ApiError && error.kind !== "unauthorized"
      ? error.kind
      : "server_error",
  failureKind: undefined,
  retryMode: undefined,
  consecutivePollFailures: 0,
  lastKnownJobStage: "uploaded",
  processingStage: "uploaded",
  processingProgress: 10,
  processingStartedAt: currentSession.processingStartedAt ?? nowIso(),
  processingStageStartedAt: nowIso(),
  error: error instanceof Error ? error.message : "Upload failed",
});

export const startMicrophoneProcessing = async (input: {
  sessionId: string;
  blob: Blob;
  mimeType: string;
  elapsedSeconds: number;
}) => {
  await saveRecording({
    sessionId: input.sessionId,
    blob: input.blob,
    mimeType: input.mimeType,
    createdAt: nowIso(),
  });

  const uploadingSession: AppSession = {
    sessionId: input.sessionId,
    sourceType: "microphone",
    status: "uploading",
    startedAt: null,
    elapsedSeconds: input.elapsedSeconds,
    maxDurationSeconds: MAX_DURATION_SECONDS,
    warningAtSeconds: WARNING_AT_SECONDS,
    warningIssued: input.elapsedSeconds >= WARNING_AT_SECONDS,
    connectionState: "connected",
    retryableErrorKind: undefined,
    failureKind: undefined,
    retryMode: undefined,
    consecutivePollFailures: 0,
    lastKnownJobStage: "uploaded",
    processingStage: "uploaded",
    processingProgress: 10,
    processingStartedAt: nowIso(),
    processingStageStartedAt: nowIso(),
  };
  await saveSessionSnapshot(uploadingSession);

  const created = await createJob({
    sourceType: "microphone",
    durationSeconds: input.elapsedSeconds,
    audioFiles: [
      {
        blob: input.blob,
        name: `lecture.${getFileExtension(input.mimeType)}`,
      },
    ],
  });

  const processingSession: AppSession = {
    ...uploadingSession,
    status: "processing",
    jobId: created.jobId,
    processingProgress: 15,
  };
  await saveSessionSnapshot(processingSession);

  return processingSession;
};

export const retrySavedMicrophoneProcessing = async (input: {
  sessionId: string;
  elapsedSeconds: number;
}) => {
  const entry = await getRecording(input.sessionId);
  if (!entry) {
    throw new Error("The original recording was not found locally, so there is nothing to retry.");
  }

  return startMicrophoneProcessing({
    sessionId: input.sessionId,
    blob: entry.blob,
    mimeType: entry.mimeType,
    elapsedSeconds: input.elapsedSeconds,
  });
};

export const clearRecorderSessionIfActive = async (sessionId: string | null | undefined) => {
  if (!sessionId) {
    return;
  }

  const snapshot = await loadSessionSnapshot();
  if (!snapshot || snapshot.sessionId !== sessionId) {
    return;
  }

  if (
    snapshot.status === "requestingPermission" ||
    snapshot.status === "recording" ||
    snapshot.status === "paused"
  ) {
    await clearSessionSnapshot();
  }
};
