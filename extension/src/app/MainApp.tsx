import { useEffect, useMemo, useRef, useState } from "react";

import {
  createEmptyLectureDocument,
  type JobStatusResponse,
  type LectureDocument,
} from "@lecturescribe/shared";

import {
  ApiError,
  createJob,
  downloadDocx,
  getJobStatus,
  retryStructuring,
} from "../lib/api";
import {
  deleteDocument,
  deleteRecording,
  getDocument,
  getRecording,
  listDocuments,
  saveDocument,
  saveExportMetadata,
  saveRecording,
  saveTranscriptFallback,
  updateDocumentTitle,
} from "../lib/db";
import { clearSessionSnapshot, loadSessionSnapshot, saveSessionSnapshot } from "../lib/storage";
import { usePopupStore } from "../store/popupStore";
import type { AppSession } from "../types/session";
import { HistoryPage } from "../popup/pages/HistoryPage";
import { HomePage } from "../popup/pages/HomePage";
import { PermissionPage } from "../popup/pages/PermissionPage";
import { ProcessingPage } from "../popup/pages/ProcessingPage";
import { RecordingPage } from "../popup/pages/RecordingPage";
import { ResultPage } from "../popup/pages/ResultPage";

const MAX_DURATION_SECONDS = 30 * 60;
const WARNING_AT_SECONDS = 25 * 60;
const POLL_BASE_DELAY_MS = 1500;
const POLL_MAX_DELAY_MS = 8000;
const MAX_JOB_NOT_FOUND_POLLS = 3;

const getVisiblePage = (
  session: AppSession | null,
  activeTab: "home" | "history",
  selectedDocumentId: string | null,
) => {
  if (activeTab === "history") {
    return "history";
  }

  if (selectedDocumentId) {
    return "result";
  }

  if (!session) {
    return "home";
  }

  if (session.status === "requestingPermission") {
    return "permission";
  }

  if (session.status === "recording" || session.status === "paused") {
    return "recording";
  }

  if (session.status === "uploading" || session.status === "processing") {
    return "processing";
  }

  if ((session.status === "ready" || session.status === "error") && session.documentId) {
    return "result";
  }

  return "home";
};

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

const normalizeStoredDocument = (document: LectureDocument) => ({
  ...document,
  remoteDocumentId: document.remoteDocumentId ?? document.id,
});

const nowIso = () => new Date().toISOString();

const getPollDelay = (failures: number) =>
  Math.min(POLL_MAX_DELAY_MS, POLL_BASE_DELAY_MS * 2 ** Math.max(0, failures));

const getLastKnownStage = (current: AppSession) =>
  current.processingStage ?? current.lastKnownJobStage ?? "uploaded";

const buildReconnectMessage = (kind: AppSession["retryableErrorKind"]) => {
  if (kind === "job_not_found") {
    return "LectureScribe is restoring the processing job from saved state. It will keep checking automatically.";
  }

  return "LectureScribe is reconnecting to the backend. Processing will resume automatically when the server is reachable again.";
};

export const MainApp = () => {
  const {
    session,
    documents,
    activeTab,
    selectedDocumentId,
    searchQuery,
    uploadQueue,
    setSession,
    setDocuments,
    setActiveTab,
    setSelectedDocumentId,
    setSearchQuery,
    addUploadFiles,
    removeUploadFile,
    moveUploadFile,
    clearUploadQueue,
  } = usePopupStore();
  const [currentDocument, setCurrentDocument] = useState<LectureDocument | null>(null);
  const [uiError, setUiError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderChunksRef = useRef<Blob[]>([]);

  const refreshDocuments = async () => {
    setDocuments(await listDocuments());
  };

  const clearLocalRecorder = () => {
    mediaRecorderRef.current = null;
    recorderChunksRef.current = [];
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
  };

  const computeElapsedSeconds = (current: AppSession | null) => {
    if (!current) {
      return 0;
    }

    if (current.status === "recording" && current.startedAt) {
      return (
        current.elapsedSeconds +
        Math.floor((Date.now() - new Date(current.startedAt).getTime()) / 1000)
      );
    }

    return current.elapsedSeconds;
  };

  useEffect(() => {
    let mounted = true;

    const hydrate = async () => {
      const [savedDocuments, snapshot] = await Promise.all([
        listDocuments(),
        loadSessionSnapshot(),
      ]);
      if (!mounted) {
        return;
      }

      setDocuments(savedDocuments);

      if (
        snapshot &&
        (snapshot.status === "recording" ||
          snapshot.status === "paused" ||
          snapshot.status === "requestingPermission")
      ) {
        setSession(null);
        setUiError("Recording ended because the side panel was closed. Start a new recording to continue.");
        await clearSessionSnapshot();
      } else {
        setSession(snapshot);
        setSelectedDocumentId(snapshot?.documentId ?? null);
      }

      setHydrated(true);
    };

    void hydrate();

    return () => {
      mounted = false;
      clearLocalRecorder();
    };
  }, [setDocuments, setSelectedDocumentId, setSession]);

  useEffect(() => {
    if (!hydrated) {
      return;
    }

    if (session) {
      void saveSessionSnapshot(session);
      return;
    }

    void clearSessionSnapshot();
  }, [hydrated, session]);

  useEffect(() => {
    const maybeLoadDocument = async () => {
      const targetId = selectedDocumentId ?? session?.documentId;
      if (!targetId) {
        setCurrentDocument(null);
        return;
      }

      const stored = await getDocument(targetId);
      if (!stored) {
        setCurrentDocument(null);
        const latestSession = usePopupStore.getState().session;
        if (selectedDocumentId === targetId) {
          setSelectedDocumentId(null);
        }
        if (
          latestSession?.documentId === targetId &&
          (latestSession.status === "ready" || latestSession.status === "error")
        ) {
          setSession(null);
        }
        if (hydrated) {
          setUiError("The last structured note could not be loaded locally, so LectureScribe returned to Home.");
        }
        return;
      }

      setCurrentDocument(stored);
    };

    void maybeLoadDocument();
  }, [hydrated, selectedDocumentId, session?.documentId, setSelectedDocumentId, setSession]);

  const filteredDocuments = useMemo(() => {
    const normalized = searchQuery.trim().toLowerCase();
    if (!normalized) {
      return documents;
    }

    return documents.filter((document) =>
      `${document.title} ${document.topic}`.toLowerCase().includes(normalized),
    );
  }, [documents, searchQuery]);

  const visiblePage = getVisiblePage(session, activeTab, selectedDocumentId);
  const sessionMatchesCurrentDocument = Boolean(
    currentDocument &&
      session?.jobId &&
      session.documentId &&
      session.documentId === currentDocument.id,
  );

  const handleJobStatus = async (
    result: JobStatusResponse,
    currentSession: AppSession,
  ) => {
    if (result.status === "completed" && result.document) {
      const document = normalizeStoredDocument(result.document);
      await saveDocument(document);
      if (currentSession.sourceType === "microphone") {
        await deleteRecording(currentSession.sessionId);
      }
      await refreshDocuments();
      setCurrentDocument(document);
      setSelectedDocumentId(document.id);
      setSession({
        ...currentSession,
        status: "ready",
        documentId: document.id,
        connectionState: "connected",
        retryableErrorKind: undefined,
        failureKind: undefined,
        retryMode: undefined,
        consecutivePollFailures: 0,
        lastKnownJobStage: "completed",
        processingStage: "completed",
        processingProgress: 100,
        processingStageStartedAt: nowIso(),
        error: undefined,
      });
      return;
    }

    if (result.status === "failed") {
      const fallbackDocument = normalizeStoredDocument(
        result.document ??
          createEmptyLectureDocument({
            id: currentSession.documentId ?? crypto.randomUUID(),
            sourceType: currentSession.sourceType ?? "microphone",
            fileCount: currentSession.fileCount,
            durationSeconds: currentSession.elapsedSeconds,
            createdAt: new Date().toISOString(),
            rawTranscript: result.transcript,
          }),
      );

      if (result.transcript) {
        await saveTranscriptFallback({
          jobId: result.jobId,
          transcript: result.transcript,
          sourceType: currentSession.sourceType ?? "microphone",
          fileCount: currentSession.fileCount,
          documentId: fallbackDocument.id,
          durationSeconds: currentSession.elapsedSeconds,
          createdAt: new Date().toISOString(),
        });
      }

      await saveDocument(fallbackDocument);
      await refreshDocuments();
      setCurrentDocument(fallbackDocument);
      setSelectedDocumentId(fallbackDocument.id);
      setSession({
        ...currentSession,
        status: "error",
        documentId: fallbackDocument.id,
        connectionState: "connected",
        retryableErrorKind: undefined,
        failureKind: result.failureKind,
        retryMode: result.retryMode,
        consecutivePollFailures: 0,
        lastKnownJobStage: "failed",
        processingStage: "failed",
        processingProgress: 100,
        processingStageStartedAt: nowIso(),
        error: result.error ?? "Structured note generation failed.",
      });
      return;
    }

    const stageChanged = currentSession.processingStage !== result.stage;

    setSession({
      ...currentSession,
      status: "processing",
      connectionState: "connected",
      retryableErrorKind: undefined,
      failureKind: undefined,
      retryMode: undefined,
      consecutivePollFailures: 0,
      lastKnownJobStage: result.stage,
      processingStage: result.stage,
      processingProgress: result.progress,
      processingStartedAt: currentSession.processingStartedAt ?? nowIso(),
      processingStageStartedAt: stageChanged
        ? nowIso()
        : currentSession.processingStageStartedAt ?? nowIso(),
      error: undefined,
    });
  };

  useEffect(() => {
    if (
      !session?.jobId ||
      (session.status !== "uploading" && session.status !== "processing")
    ) {
      return;
    }

    const failureCount = session.consecutivePollFailures ?? 0;
    const timeout = window.setTimeout(async () => {
      try {
        const result = await getJobStatus(session.jobId!);
        await handleJobStatus(result, session);
      } catch (error) {
        const latestSession = usePopupStore.getState().session;
        if (!latestSession || latestSession.jobId !== session.jobId) {
          return;
        }

        if (error instanceof ApiError) {
          if (error.kind === "network_unavailable") {
            setSession({
              ...latestSession,
              status: "processing",
              connectionState: "reconnecting",
              retryableErrorKind: error.kind,
              failureKind: latestSession.failureKind,
              retryMode: latestSession.retryMode,
              consecutivePollFailures: failureCount + 1,
              lastKnownJobStage: getLastKnownStage(latestSession),
              processingStage: getLastKnownStage(latestSession),
              processingStartedAt: latestSession.processingStartedAt ?? nowIso(),
              error: buildReconnectMessage(error.kind),
            });
            return;
          }

          if (error.kind === "job_not_found") {
            const nextFailures = failureCount + 1;
            if (nextFailures < MAX_JOB_NOT_FOUND_POLLS) {
              setSession({
                ...latestSession,
                status: "processing",
                connectionState: "reconnecting",
                retryableErrorKind: error.kind,
                failureKind: latestSession.failureKind,
                retryMode: latestSession.retryMode,
                consecutivePollFailures: nextFailures,
                lastKnownJobStage: getLastKnownStage(latestSession),
                processingStage: getLastKnownStage(latestSession),
                processingStartedAt: latestSession.processingStartedAt ?? nowIso(),
                error: buildReconnectMessage(error.kind),
              });
              return;
            }
          }
        }

        setSession({
          ...latestSession,
          status: "error",
          connectionState: "connected",
          retryableErrorKind: error instanceof ApiError ? error.kind : "server_error",
          failureKind: latestSession.failureKind,
          retryMode:
            error instanceof ApiError && error.kind === "retry_unavailable"
              ? "unavailable"
              : latestSession.retryMode,
          lastKnownJobStage: getLastKnownStage(latestSession),
          processingStageStartedAt: nowIso(),
          error: error instanceof Error ? error.message : "Unable to poll processing status",
        });
      }
    }, getPollDelay(failureCount));

    return () => {
      window.clearTimeout(timeout);
    };
  }, [session]);

  useEffect(() => {
    if (session?.status !== "recording") {
      return;
    }

    const interval = window.setInterval(() => {
      const latestSession = usePopupStore.getState().session;
      if (!latestSession || latestSession.status !== "recording") {
        return;
      }

      const elapsedSeconds = computeElapsedSeconds(latestSession);
      if (!latestSession.warningIssued && elapsedSeconds >= latestSession.warningAtSeconds) {
        setSession({
          ...latestSession,
          warningIssued: true,
        });
      }

      if (elapsedSeconds >= latestSession.maxDurationSeconds) {
        void stopRecording();
      }
    }, 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, [session?.status]);

  const uploadRecordingBlob = async (input: {
    sessionId: string;
    blob: Blob;
    mimeType: string;
    elapsedSeconds: number;
  }) => {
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

    const latestSession = usePopupStore.getState().session;
    if (!latestSession || latestSession.sessionId !== input.sessionId) {
      return;
    }

    setSession({
      ...latestSession,
      sourceType: "microphone",
      status: "processing",
      jobId: created.jobId,
      connectionState: "connected",
      retryableErrorKind: undefined,
      failureKind: undefined,
      retryMode: undefined,
      consecutivePollFailures: 0,
      lastKnownJobStage: "uploaded",
      processingStage: "uploaded",
      processingProgress: 15,
      processingStartedAt: latestSession.processingStartedAt ?? nowIso(),
      processingStageStartedAt: latestSession.processingStageStartedAt ?? nowIso(),
      error: undefined,
    });
  };

  const startRecording = async () => {
    setUiError(null);
    setActiveTab("home");
    setSelectedDocumentId(null);
    const sessionId = crypto.randomUUID();
    setSession({
      sessionId,
      sourceType: "microphone",
      status: "requestingPermission",
      startedAt: null,
      elapsedSeconds: 0,
      maxDurationSeconds: MAX_DURATION_SECONDS,
      warningAtSeconds: WARNING_AT_SECONDS,
      warningIssued: false,
    });

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType =
        ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((candidate) =>
          MediaRecorder.isTypeSupported(candidate),
        ) ?? "";

      const recorder = new MediaRecorder(stream, { mimeType: mimeType || undefined });
      recorderChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          recorderChunksRef.current.push(event.data);
        }
      };
      recorder.start(1000);
      mediaRecorderRef.current = recorder;
      mediaStreamRef.current = stream;

      setSession({
        sessionId,
        sourceType: "microphone",
        status: "recording",
        startedAt: new Date().toISOString(),
        elapsedSeconds: 0,
        maxDurationSeconds: MAX_DURATION_SECONDS,
        warningAtSeconds: WARNING_AT_SECONDS,
        warningIssued: false,
      });
    } catch (error) {
      clearLocalRecorder();
      setSession(null);
      setUiError(
        error instanceof Error
          ? `Microphone permission was not granted: ${error.message}`
          : "Microphone permission was not granted.",
      );
    }
  };

  const pauseRecording = async () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) {
      setUiError("Recording is not active.");
      return;
    }

    recorder.pause();
    const latestSession = usePopupStore.getState().session;
    if (!latestSession) {
      return;
    }

    setSession({
      ...latestSession,
      status: "paused",
      elapsedSeconds: computeElapsedSeconds(latestSession),
      startedAt: null,
    });
  };

  const resumeRecording = async () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) {
      setUiError("Recording is not active.");
      return;
    }

    recorder.resume();
    const latestSession = usePopupStore.getState().session;
    if (!latestSession) {
      return;
    }

    setSession({
      ...latestSession,
      status: "recording",
      startedAt: new Date().toISOString(),
    });
  };

  const stopRecording = async () => {
    const recorder = mediaRecorderRef.current;
    const latestSession = usePopupStore.getState().session;
    if (!recorder || !latestSession) {
      setUiError("Recording is not active.");
      return;
    }

    const elapsedSeconds = computeElapsedSeconds(latestSession);
    const mimeType = recorder.mimeType || "audio/webm";

    await new Promise<void>((resolve, reject) => {
      recorder.onerror = () => reject(new Error("Recorder error"));
      recorder.onstop = () => resolve();
      recorder.stop();
    });

    const blob = new Blob(recorderChunksRef.current, { type: mimeType });
    clearLocalRecorder();

    await saveRecording({
      sessionId: latestSession.sessionId,
      blob,
      mimeType,
      createdAt: nowIso(),
    });

    setSession({
      ...latestSession,
      sourceType: "microphone",
      status: "uploading",
      connectionState: "connected",
      retryableErrorKind: undefined,
      consecutivePollFailures: 0,
      lastKnownJobStage: "uploaded",
      startedAt: null,
      elapsedSeconds,
      processingStage: "uploaded",
      processingProgress: 10,
      processingStartedAt: nowIso(),
      processingStageStartedAt: nowIso(),
      error: undefined,
    });

    try {
      await uploadRecordingBlob({
        sessionId: latestSession.sessionId,
        blob,
        mimeType,
        elapsedSeconds,
      });
    } catch (error) {
      const current = usePopupStore.getState().session;
      if (!current) {
        return;
      }

      setSession({
        ...current,
        status: "error",
        connectionState: "connected",
        retryableErrorKind: error instanceof ApiError ? error.kind : "server_error",
        failureKind: undefined,
        retryMode: undefined,
        lastKnownJobStage: "uploaded",
        processingStageStartedAt: nowIso(),
        error: error instanceof Error ? error.message : "Upload failed",
      });
    }
  };

  const retryUpload = async () => {
    const latestSession = usePopupStore.getState().session;
    if (!latestSession) {
      return;
    }

    const entry = await getRecording(latestSession.sessionId);
    if (!entry) {
      setUiError("The original recording was not found locally, so there is nothing to retry.");
      return;
    }

    setUiError(null);
    setSession({
      ...latestSession,
      sourceType: "microphone",
      status: "uploading",
      connectionState: "connected",
      retryableErrorKind: undefined,
      failureKind: undefined,
      retryMode: undefined,
      consecutivePollFailures: 0,
      lastKnownJobStage: "uploaded",
      processingStage: "uploaded",
      processingProgress: 10,
      processingStartedAt: latestSession.processingStartedAt ?? nowIso(),
      processingStageStartedAt: nowIso(),
      error: undefined,
    });

    try {
      await uploadRecordingBlob({
        sessionId: latestSession.sessionId,
        blob: entry.blob,
        mimeType: entry.mimeType,
        elapsedSeconds: latestSession.elapsedSeconds,
      });
    } catch (error) {
      const current = usePopupStore.getState().session;
      if (!current) {
        return;
      }

      setSession({
        ...current,
        status: "error",
        connectionState: "connected",
        retryableErrorKind: error instanceof ApiError ? error.kind : "server_error",
        failureKind: undefined,
        retryMode: undefined,
        lastKnownJobStage: "uploaded",
        processingStageStartedAt: nowIso(),
        error: error instanceof Error ? error.message : "Upload failed",
      });
    }
  };

  const processUploadQueue = async () => {
    if (uploadQueue.length === 0) {
      return;
    }

    setUiError(null);
    setActiveTab("home");
    setSelectedDocumentId(null);
    const nextSession: AppSession = {
      sessionId: crypto.randomUUID(),
      sourceType: "upload",
      fileCount: uploadQueue.length,
      status: "uploading",
      connectionState: "connected",
      retryableErrorKind: undefined,
      failureKind: undefined,
      retryMode: undefined,
      consecutivePollFailures: 0,
      lastKnownJobStage: "uploaded",
      processingStartedAt: nowIso(),
      processingStageStartedAt: nowIso(),
      startedAt: null,
      elapsedSeconds: 0,
      maxDurationSeconds: MAX_DURATION_SECONDS,
      warningAtSeconds: WARNING_AT_SECONDS,
      warningIssued: false,
      processingStage: "uploaded",
      processingProgress: 10,
    };
    setSession(nextSession);

    try {
      const created = await createJob({
        sourceType: "upload",
        durationSeconds: 0,
        audioFiles: uploadQueue.map((item) => ({
          blob: item.file,
          name: item.name,
        })),
      });

      clearUploadQueue();
      setSession({
        ...nextSession,
        status: "processing",
        jobId: created.jobId,
        connectionState: "connected",
        retryableErrorKind: undefined,
        failureKind: undefined,
        retryMode: undefined,
        consecutivePollFailures: 0,
        lastKnownJobStage: "uploaded",
        processingStage: "uploaded",
        processingProgress: 15,
        processingStartedAt: nextSession.processingStartedAt ?? nowIso(),
        processingStageStartedAt: nextSession.processingStageStartedAt ?? nowIso(),
      });
    } catch (error) {
      setSession({
        ...nextSession,
        status: "error",
        connectionState: "connected",
        retryableErrorKind: error instanceof ApiError ? error.kind : "server_error",
        failureKind: undefined,
        retryMode: undefined,
        processingStageStartedAt: nowIso(),
        error: error instanceof Error ? error.message : "Upload failed",
      });
    }
  };

  const openDocument = (document: LectureDocument) => {
    setSelectedDocumentId(document.id);
    setActiveTab("home");
  };

  const goHome = () => {
    setSelectedDocumentId(null);
    setActiveTab("home");
    const latestSession = usePopupStore.getState().session;
    if (latestSession && (latestSession.status === "ready" || latestSession.status === "error")) {
      setSession(null);
    }
  };

  const exportDocument = async (document: LectureDocument) => {
    const blob = await downloadDocx(document);
    const fileName = `${document.title} - ${document.createdAt.slice(0, 10)}.docx`;
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
    await saveExportMetadata({
      documentId: document.id,
      fileName,
      exportedAt: new Date().toISOString(),
    });
  };

  const retryCurrentStructuring = async () => {
    const latestSession = usePopupStore.getState().session;
    if (!latestSession?.jobId) {
      setUiError("This note no longer has a live processing job to retry.");
      return;
    }

    setUiError(null);
    setSession({
      ...latestSession,
      status: "processing",
      connectionState: "connected",
      retryableErrorKind: undefined,
      failureKind: undefined,
      retryMode: undefined,
      consecutivePollFailures: 0,
      lastKnownJobStage: latestSession.retryMode === "source" ? "uploaded" : "structuring",
      processingStage: latestSession.retryMode === "source" ? "uploaded" : "structuring",
      processingProgress: latestSession.retryMode === "source" ? 10 : 70,
      processingStartedAt: latestSession.processingStartedAt ?? nowIso(),
      processingStageStartedAt: nowIso(),
      error: undefined,
    });

    try {
      const result = await retryStructuring(latestSession.jobId);
      await handleJobStatus(result, {
        ...latestSession,
        status: "processing",
        connectionState: "connected",
        retryableErrorKind: undefined,
        failureKind: undefined,
        retryMode: undefined,
        consecutivePollFailures: 0,
        lastKnownJobStage: latestSession.retryMode === "source" ? "uploaded" : "structuring",
        processingStage: latestSession.retryMode === "source" ? "uploaded" : "structuring",
        processingProgress: latestSession.retryMode === "source" ? 10 : 70,
        processingStartedAt: latestSession.processingStartedAt ?? nowIso(),
        processingStageStartedAt: nowIso(),
      });
    } catch (error) {
      const latest = usePopupStore.getState().session ?? latestSession;
      setSession({
        ...latest,
        status: "error",
        connectionState:
          error instanceof ApiError && error.kind === "network_unavailable"
            ? "reconnecting"
            : "connected",
        retryableErrorKind: error instanceof ApiError ? error.kind : "server_error",
        failureKind: latest.failureKind,
        retryMode:
          error instanceof ApiError && error.kind === "retry_unavailable"
            ? "unavailable"
            : latest.retryMode,
        consecutivePollFailures: latest.consecutivePollFailures ?? 0,
        lastKnownJobStage: "structuring",
        processingStageStartedAt: nowIso(),
        error:
          error instanceof Error
            ? error.message
            : latest.retryMode === "source"
              ? "Unable to retry processing"
              : "Unable to retry note generation",
      });
    }
  };

  const renameDocument = async (document: LectureDocument) => {
    const nextTitle = window.prompt("Rename lecture note", document.title)?.trim();
    if (!nextTitle) {
      return;
    }

    await updateDocumentTitle(document.id, nextTitle);
    await refreshDocuments();
    if (selectedDocumentId === document.id) {
      const updated = await getDocument(document.id);
      setCurrentDocument(updated ?? null);
    }
  };

  const removeDocument = async (document: LectureDocument) => {
    const confirmed = window.confirm(`Delete "${document.title}" from local history?`);
    if (!confirmed) {
      return;
    }

    await deleteDocument(document.id);
    await refreshDocuments();
    if (selectedDocumentId === document.id) {
      setSelectedDocumentId(null);
      setCurrentDocument(null);
    }
  };

  const expandDocument = async (document: LectureDocument) => {
    await chrome.tabs.create({
      url: chrome.runtime.getURL(
        `src/sidepanel/index.html?view=expanded&documentId=${encodeURIComponent(document.id)}`,
      ),
    });
  };

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(107,142,113,0.14),_transparent_42%),linear-gradient(180deg,#f6f1e8_0%,#efe7d8_100%)]">
      <div className="mx-auto min-h-screen max-w-5xl px-4 py-4">
        <header className="mb-4 flex items-center justify-between rounded-[28px] border border-ink/10 bg-paper/90 px-4 py-3 shadow-card backdrop-blur">
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-ink/45">LectureScribe</p>
            <p className="mt-1 font-display text-2xl text-ink">Side Panel Workspace</p>
          </div>
          <nav className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab("home");
                if (!selectedDocumentId) {
                  return;
                }
                setSelectedDocumentId(null);
              }}
              className={`rounded-full px-4 py-2 text-sm ${
                activeTab === "home" ? "bg-pine text-paper" : "border border-ink/10 text-ink"
              }`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("history")}
              className={`rounded-full px-4 py-2 text-sm ${
                activeTab === "history" ? "bg-pine text-paper" : "border border-ink/10 text-ink"
              }`}
            >
              History
            </button>
          </nav>
        </header>

        {visiblePage === "home" && (
          <HomePage
            session={session}
            errorMessage={uiError}
            uploadQueue={uploadQueue}
            isDev={import.meta.env.DEV}
            onRecord={() => {
              void startRecording();
            }}
            onSelectFiles={(files) => addUploadFiles(Array.from(files ?? []))}
            onMoveUpload={moveUploadFile}
            onRemoveUpload={removeUploadFile}
            onProcessUpload={() => {
              void processUploadQueue();
            }}
            onRetryUpload={() => {
              void retryUpload();
            }}
          />
        )}

        {visiblePage === "permission" && <PermissionPage />}

        {visiblePage === "recording" && session && (
          <RecordingPage
            session={{
              ...session,
              warningIssued: computeElapsedSeconds(session) >= session.warningAtSeconds,
            }}
            onPause={() => {
              void pauseRecording();
            }}
            onResume={() => {
              void resumeRecording();
            }}
            onStop={() => {
              void stopRecording();
            }}
          />
        )}

        {visiblePage === "processing" && session && <ProcessingPage session={session} />}

        {visiblePage === "history" && (
          <HistoryPage
            documents={filteredDocuments}
            query={searchQuery}
            onQueryChange={setSearchQuery}
            onOpen={openDocument}
            onRename={(document) => {
              void renameDocument(document);
            }}
            onDelete={(document) => {
              void removeDocument(document);
            }}
          />
        )}

        {visiblePage === "result" && currentDocument && (
          <ResultPage
            document={currentDocument}
            onBack={goHome}
            errorMessage={
              currentDocument.status === "fallback" && sessionMatchesCurrentDocument
                ? session?.error
                : undefined
            }
            onExport={() => {
              void exportDocument(currentDocument);
            }}
            onExpand={() => {
              void expandDocument(currentDocument);
            }}
            onRetryStructuring={
              currentDocument.status === "fallback" &&
              sessionMatchesCurrentDocument &&
              session?.retryMode !== "unavailable"
                ? () => {
                    void retryCurrentStructuring();
                  }
                : undefined
            }
            retryMode={sessionMatchesCurrentDocument ? session?.retryMode : undefined}
          />
        )}

        {visiblePage === "result" && !currentDocument && (
          <section className="rounded-[28px] border border-ink/10 bg-paper p-5 shadow-card">
            <p className="text-xs uppercase tracking-[0.3em] text-ink/45">Structured Notes</p>
            <h1 className="mt-2 font-display text-4xl text-ink">Loading your latest note</h1>
            <p className="mt-3 text-sm leading-6 text-ink/65">
              LectureScribe is restoring the saved document view. If that note is unavailable, the side
              panel will return to Home automatically.
            </p>
          </section>
        )}
      </div>
    </div>
  );
};
