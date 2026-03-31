import {
  createEmptyLectureDocument,
  popupSessionSchema,
  type LectureDocument,
  type PopupSession,
} from "@lecturescribe/shared";

import { createJob, getJobStatus, retryStructuring } from "../lib/api";
import {
  deleteRecording,
  getRecording,
  saveDocument,
  saveRecording,
  saveTranscriptFallback,
} from "../lib/db";
import { clearSessionSnapshot, loadSessionSnapshot, saveSessionSnapshot } from "../lib/storage";
import type { BackgroundCommand, OffscreenCommand, OffscreenResponse } from "../types/messages";

const MAX_DURATION_SECONDS = 30 * 60;
const WARNING_AT_SECONDS = 25 * 60;
const WARNING_ALARM = "lecturescribe-warning";
const STOP_ALARM = "lecturescribe-stop";

interface InternalSession {
  sessionId: string;
  status: PopupSession["status"];
  startedAt: string | null;
  elapsedSeconds: number;
  pausedAt: string | null;
  maxDurationSeconds: number;
  warningAtSeconds: number;
  warningIssued: boolean;
  processingStage?: PopupSession["processingStage"];
  processingProgress?: number;
  jobId?: string;
  documentId?: string;
  error?: string;
}

let session: InternalSession = {
  sessionId: crypto.randomUUID(),
  status: "idle",
  startedAt: null,
  elapsedSeconds: 0,
  pausedAt: null,
  maxDurationSeconds: MAX_DURATION_SECONDS,
  warningAtSeconds: WARNING_AT_SECONDS,
  warningIssued: false,
};

let pollTimeout: number | undefined;
let hydrationPromise: Promise<void> | null = null;

const toPublicSession = (): PopupSession => {
  const elapsed =
    session.status === "recording" && session.startedAt
      ? session.elapsedSeconds +
        Math.floor((Date.now() - new Date(session.startedAt).getTime()) / 1000)
      : session.elapsedSeconds;

  return popupSessionSchema.parse({
    sessionId: session.sessionId,
    status: session.status,
    startedAt: session.startedAt,
    elapsedSeconds: elapsed,
    maxDurationSeconds: session.maxDurationSeconds,
    warningAtSeconds: session.warningAtSeconds,
    warningIssued: session.warningIssued || elapsed >= session.warningAtSeconds,
    processingStage: session.processingStage,
    processingProgress: session.processingProgress,
    jobId: session.jobId,
    documentId: session.documentId,
    error: session.error,
  });
};

const persistSession = async () => {
  await saveSessionSnapshot(toPublicSession());
};

const hydrateSessionIfNeeded = async () => {
  if (session.status !== "idle" || hydrationPromise) {
    return hydrationPromise ?? Promise.resolve();
  }

  hydrationPromise = (async () => {
    const snapshot = await loadSessionSnapshot();
    if (!snapshot) {
      return;
    }

    session = {
      sessionId: snapshot.sessionId,
      status: snapshot.status,
      startedAt: snapshot.startedAt,
      elapsedSeconds: snapshot.elapsedSeconds,
      pausedAt: snapshot.status === "paused" ? new Date().toISOString() : null,
      maxDurationSeconds: snapshot.maxDurationSeconds,
      warningAtSeconds: snapshot.warningAtSeconds,
      warningIssued: snapshot.warningIssued,
      processingStage: snapshot.processingStage,
      processingProgress: snapshot.processingProgress,
      jobId: snapshot.jobId,
      documentId: snapshot.documentId,
      error: snapshot.error,
    };
  })().finally(() => {
    hydrationPromise = null;
  });

  return hydrationPromise;
};

const resetSession = async () => {
  session = {
    sessionId: crypto.randomUUID(),
    status: "idle",
    startedAt: null,
    elapsedSeconds: 0,
    pausedAt: null,
    maxDurationSeconds: MAX_DURATION_SECONDS,
    warningAtSeconds: WARNING_AT_SECONDS,
    warningIssued: false,
  };
  await clearSessionSnapshot();
};

const ensureOffscreenDocument = async () => {
  const contexts = await new Promise<chrome.runtime.ExtensionContext[]>((resolve) => {
    chrome.runtime.getContexts(
      {
        contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
      },
      resolve,
    );
  });

  if (contexts.length > 0) {
    return;
  }

  await chrome.offscreen.createDocument({
    url: chrome.runtime.getURL("src/offscreen/index.html"),
    reasons: [chrome.offscreen.Reason.USER_MEDIA],
    justification: "LectureScribe needs an offscreen document to keep microphone recording alive while the popup closes.",
  });
};

const sendOffscreenCommand = async (command: OffscreenCommand) => {
  await ensureOffscreenDocument();
  return (await chrome.runtime.sendMessage(command)) as OffscreenResponse;
};

const scheduleRecordingAlarms = async () => {
  await chrome.alarms.clear(WARNING_ALARM);
  await chrome.alarms.clear(STOP_ALARM);
  chrome.alarms.create(WARNING_ALARM, {
    when: Date.now() + WARNING_AT_SECONDS * 1000,
  });
  chrome.alarms.create(STOP_ALARM, {
    when: Date.now() + MAX_DURATION_SECONDS * 1000,
  });
};

const clearRecordingAlarms = async () => {
  await chrome.alarms.clear(WARNING_ALARM);
  await chrome.alarms.clear(STOP_ALARM);
};

const normalizeStoredDocument = (document: LectureDocument) => ({
  ...document,
  remoteDocumentId: document.remoteDocumentId ?? document.id,
});

const loadRecordingBlob = async () => {
  if (!session.sessionId) {
    return null;
  }
  return getRecording(session.sessionId);
};

const schedulePolling = () => {
  if (pollTimeout !== undefined || !session.jobId) {
    return;
  }

  pollTimeout = self.setTimeout(() => {
    pollTimeout = undefined;
    void pollJobStatus();
  }, 3000);
};

const pollJobStatus = async () => {
  if (!session.jobId) {
    return;
  }

  try {
    const result = await getJobStatus(session.jobId);
    session.processingStage = result.stage;
    session.processingProgress = result.progress;

    if (result.status === "completed" && result.document) {
      const document = normalizeStoredDocument(result.document);
      await saveDocument(document);
      await deleteRecording(session.sessionId);
      session.status = "ready";
      session.documentId = document.id;
      session.processingStage = "completed";
      session.processingProgress = 100;
      session.error = undefined;
      await persistSession();
      return;
    }

    if (result.status === "failed") {
      if (result.transcript) {
        await saveTranscriptFallback({
          jobId: result.jobId,
          transcript: result.transcript,
          sourceType: "microphone",
          durationSeconds: session.elapsedSeconds,
          createdAt: new Date().toISOString(),
        });
      }

      const fallbackDocument = normalizeStoredDocument(
        result.document ??
          createEmptyLectureDocument({
            id: session.documentId ?? crypto.randomUUID(),
            sourceType: "microphone",
            durationSeconds: session.elapsedSeconds,
            createdAt: new Date().toISOString(),
            rawTranscript: result.transcript,
          }),
      );

      await saveDocument(fallbackDocument);
      session.status = "error";
      session.documentId = fallbackDocument.id;
      session.processingStage = "failed";
      session.processingProgress = 100;
      session.error = result.error ?? "Structured note generation failed.";
      await persistSession();
      return;
    }

    session.status = "processing";
    await persistSession();
    schedulePolling();
  } catch (error) {
    session.status = "error";
    session.error = error instanceof Error ? error.message : "Unable to poll processing status";
    await persistSession();
  }
};

const uploadStoredRecording = async () => {
  const entry = await loadRecordingBlob();
  if (!entry) {
    session.status = "error";
    session.error = "No local recording was available to upload.";
    await persistSession();
    return;
  }

  try {
    session.status = "uploading";
    session.processingStage = "uploaded";
    session.processingProgress = 10;
    await persistSession();

    const created = await createJob({
      blob: entry.blob,
      sourceType: "microphone",
      durationSeconds: session.elapsedSeconds,
    });

    session.jobId = created.jobId;
    session.status = "processing";
    session.processingStage = "uploaded";
    session.processingProgress = 15;
    session.error = undefined;
    await persistSession();
    schedulePolling();
  } catch (error) {
    session.status = "error";
    session.error = error instanceof Error ? error.message : "Upload failed";
    await persistSession();
  }
};

const stopRecordingAndProcess = async () => {
  const response = await sendOffscreenCommand({ target: "offscreen", type: "STOP_RECORDING" });
  await clearRecordingAlarms();

  if (!response.ok || !response.arrayBuffer || !response.mimeType) {
    session.status = "error";
    session.error = response.ok ? "Recording data was unavailable" : response.error;
    await persistSession();
    return toPublicSession();
  }

  const publicSession = toPublicSession();
  session.elapsedSeconds = publicSession.elapsedSeconds;
  session.startedAt = null;
  session.pausedAt = null;

  await saveRecording({
    sessionId: session.sessionId,
    blob: new Blob([response.arrayBuffer], { type: response.mimeType }),
    mimeType: response.mimeType,
    createdAt: new Date().toISOString(),
  });

  await uploadStoredRecording();
  return toPublicSession();
};

chrome.runtime.onInstalled.addListener(() => {
  void resetSession();
});

chrome.runtime.onStartup.addListener(() => {
  void hydrateSessionIfNeeded().then(async () => {
    if (session.status === "idle") {
      return;
    }

    if (session.status === "recording" || session.status === "paused") {
      session.status = "error";
      session.error = "The extension restarted during recording. Start a new session to continue.";
      session.startedAt = null;
      session.processingStage = undefined;
      session.processingProgress = undefined;
      await persistSession();
    }
  });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === WARNING_ALARM) {
    session.warningIssued = true;
    void persistSession();
    return;
  }

  if (alarm.name === STOP_ALARM && (session.status === "recording" || session.status === "paused")) {
    void stopRecordingAndProcess();
  }
});

chrome.runtime.onMessage.addListener((message: BackgroundCommand | OffscreenCommand, _sender, sendResponse) => {
  if (!("target" in message) || message.target !== "background") {
    return false;
  }

  const command = message as BackgroundCommand;

  if (command.type === "GET_SESSION") {
    void hydrateSessionIfNeeded().then(() => {
      if (session.status === "processing" && session.jobId) {
        schedulePolling();
      }
      sendResponse(toPublicSession());
    });
    return true;
  }

  if (command.type === "REQUEST_PERMISSION") {
    void (async () => {
      try {
        const response = await sendOffscreenCommand({ target: "offscreen", type: "REQUEST_PERMISSION" });
        if (!response.ok) {
          session.status = "error";
          session.error = response.error;
        }
      } catch (error) {
        session.status = "error";
        session.error =
          error instanceof Error ? error.message : "Unable to request microphone permission";
      }
      await persistSession();
      sendResponse(toPublicSession());
    })();
    return true;
  }

  if (command.type === "START_RECORDING") {
    void (async () => {
      try {
        const response = await sendOffscreenCommand({ target: "offscreen", type: "START_RECORDING" });
        if (!response.ok) {
          session.status = "error";
          session.error = response.error;
          await persistSession();
          sendResponse(toPublicSession());
          return;
        }

        session = {
          sessionId: crypto.randomUUID(),
          status: "recording",
          startedAt: response.startedAt ?? new Date().toISOString(),
          elapsedSeconds: 0,
          pausedAt: null,
          maxDurationSeconds: MAX_DURATION_SECONDS,
          warningAtSeconds: WARNING_AT_SECONDS,
          warningIssued: false,
        };
        await scheduleRecordingAlarms();
        await persistSession();
        sendResponse(toPublicSession());
      } catch (error) {
        session.status = "error";
        session.error =
          error instanceof Error ? error.message : "Unable to start offscreen recording";
        await persistSession();
        sendResponse(toPublicSession());
      }
    })();
    return true;
  }

  if (command.type === "PAUSE_RECORDING") {
    void (async () => {
      try {
        const response = await sendOffscreenCommand({ target: "offscreen", type: "PAUSE_RECORDING" });
        if (!response.ok) {
          session.status = "error";
          session.error = response.error;
        } else {
          session.elapsedSeconds = toPublicSession().elapsedSeconds;
          session.startedAt = null;
          session.pausedAt = new Date().toISOString();
          session.status = "paused";
        }
      } catch (error) {
        session.status = "error";
        session.error = error instanceof Error ? error.message : "Unable to pause recording";
      }
      await persistSession();
      sendResponse(toPublicSession());
    })();
    return true;
  }

  if (command.type === "RESUME_RECORDING") {
    void (async () => {
      try {
        const response = await sendOffscreenCommand({ target: "offscreen", type: "RESUME_RECORDING" });
        if (!response.ok) {
          session.status = "error";
          session.error = response.error;
        } else {
          session.startedAt = new Date().toISOString();
          session.pausedAt = null;
          session.status = "recording";
        }
      } catch (error) {
        session.status = "error";
        session.error = error instanceof Error ? error.message : "Unable to resume recording";
      }
      await persistSession();
      sendResponse(toPublicSession());
    })();
    return true;
  }

  if (command.type === "STOP_RECORDING") {
    void stopRecordingAndProcess().then(sendResponse);
    return true;
  }

  if (command.type === "RETRY_UPLOAD") {
    void uploadStoredRecording().then(() => sendResponse(toPublicSession()));
    return true;
  }

  if (command.type === "RETRY_STRUCTURING") {
    void (async () => {
      try {
        session.status = "processing";
        session.processingStage = "structuring";
        session.processingProgress = 70;
        session.error = undefined;
        await persistSession();
        const result = await retryStructuring(command.jobId);
        if (result.document) {
          const document = normalizeStoredDocument(result.document);
          await saveDocument(document);
          session.status = result.status === "completed" ? "ready" : "error";
          session.documentId = document.id;
          session.processingStage = result.stage;
          session.processingProgress = result.progress;
          session.error = result.error;
          await persistSession();
        }
        sendResponse(toPublicSession());
      } catch (error) {
        session.status = "error";
        session.error = error instanceof Error ? error.message : "Retry failed";
        await persistSession();
        sendResponse(toPublicSession());
      }
    })();
    return true;
  }

  if (command.type === "CLEAR_SESSION") {
    void resetSession().then(() => sendResponse(toPublicSession()));
    return true;
  }

  return false;
});
