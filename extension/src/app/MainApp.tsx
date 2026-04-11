import { useEffect, useMemo, useRef, useState } from "react";

import {
  type AuthSession,
  createEmptyLectureDocument,
  getRecorderBanner,
  getVisiblePage,
  isRecorderOwnedLiveStatus,
  type JobStatusResponse,
  type LectureDocument,
} from "@lecturescribe/shared";

import {
  ApiError,
  createJob,
  deleteDocumentFromServer,
  downloadDocx,
  fetchAuthUser,
  fetchDocuments,
  getJobStatus,
  importLocalNotes,
  linkGoogle,
  renameDocument as renameRemoteDocument,
  resetPassword,
  retryStructuring,
  setPassword,
  signIn,
  signInWithGoogle,
  signOut,
  signUp,
} from "../lib/api";
import {
  clearCachedLibrary,
  deleteDocument,
  deleteRecording,
  getDocument,
  listDocuments,
  replaceDocuments,
  saveDocument,
  saveExportMetadata,
  saveTranscriptFallback,
} from "../lib/db";
import {
  clearAuthSession,
  clearSessionSnapshot,
  hasImportedLocalNotes,
  loadAuthSession,
  loadSessionSnapshot,
  markLocalNotesImported,
  onSessionSnapshotChange,
  saveSessionSnapshot,
} from "../lib/storage";
import {
  buildMicrophoneUploadErrorSession,
  retrySavedMicrophoneProcessing,
} from "../lib/recording-flow";
import {
  MAX_DURATION_SECONDS,
  RECORDER_WINDOW_HEIGHT,
  RECORDER_WINDOW_WIDTH,
  WARNING_AT_SECONDS,
} from "../lib/recording-constants";
import { usePopupStore } from "../store/popupStore";
import type { AppSession } from "../types/session";
import { AuthPage } from "../popup/pages/AuthPage";
import { AccountSheet } from "../popup/pages/AccountSheet";
import { HistoryPage } from "../popup/pages/HistoryPage";
import { HomePage } from "../popup/pages/HomePage";
import { ProcessingPage } from "../popup/pages/ProcessingPage";
import { ResultPage } from "../popup/pages/ResultPage";
import { isGoogleAuthConfigured } from "../lib/supabase-auth";
const POLL_BASE_DELAY_MS = 1500;
const POLL_MAX_DELAY_MS = 8000;
const MAX_JOB_NOT_FOUND_POLLS = 3;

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

const isUnauthorizedApiError = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.kind === "unauthorized";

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
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [accountInfo, setAccountInfo] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const skipNextSessionPersistRef = useRef(false);

  const refreshDocuments = async (nextAuthSession?: AuthSession | null) => {
    const effectiveSession = nextAuthSession ?? authSession;
    if (!effectiveSession) {
      setDocuments([]);
      return;
    }

    const remoteDocuments = await fetchDocuments();
    await replaceDocuments(remoteDocuments);
    setDocuments(remoteDocuments);
  };

  const handleUnauthorized = async (message = "Sign in to continue.") => {
    await clearAuthSession();
    await clearSessionSnapshot();
    await clearCachedLibrary();
    setAuthSession(null);
    setAccountOpen(false);
    setAccountError(null);
    setAccountInfo(null);
    setDocuments([]);
    setCurrentDocument(null);
    setSelectedDocumentId(null);
    setSession(null);
    setInfoMessage(null);
    setUiError(message);
  };

  const syncCloudDocuments = async (nextAuthSession: AuthSession) => {
    const cachedDocuments = await listDocuments();
    const alreadyImported = await hasImportedLocalNotes(nextAuthSession.user.id);

    if (!alreadyImported && cachedDocuments.length > 0) {
      await importLocalNotes(cachedDocuments);
      await markLocalNotesImported(nextAuthSession.user.id);
      setInfoMessage("Imported your earlier local lecture notes into your account.");
    }

    await refreshDocuments(nextAuthSession);
  };

  useEffect(() => {
    let mounted = true;

    const hydrate = async () => {
      const [savedDocuments, snapshot, savedAuthSession] = await Promise.all([
        listDocuments(),
        loadSessionSnapshot(),
        loadAuthSession(),
      ]);
      if (!mounted) {
        return;
      }

      setAuthSession(savedAuthSession);

      if (
        snapshot &&
        (snapshot.status === "recording" ||
          snapshot.status === "paused" ||
          snapshot.status === "requestingPermission")
      ) {
        if (snapshot.recorderWindowId) {
          try {
            await chrome.windows.get(snapshot.recorderWindowId);
            setSession(snapshot);
            setActiveTab("home");
            setSelectedDocumentId(null);
          } catch {
            setSession(null);
            setUiError("Recording ended because the recorder window is no longer available.");
            await clearSessionSnapshot();
          }
        } else {
          setSession(null);
          setUiError(
            "Recording ended because the side panel was closed. Start a new recording to continue.",
          );
          await clearSessionSnapshot();
        }
      } else {
        setSession(snapshot);
        setSelectedDocumentId(snapshot?.documentId ?? null);
      }

      if (savedAuthSession) {
        try {
          const nextSession = await fetchAuthUser();
          if (!mounted) {
            return;
          }

          setAuthSession(nextSession);
          const alreadyImported = await hasImportedLocalNotes(savedAuthSession.user.id);
          if (!alreadyImported && savedDocuments.length > 0) {
            await importLocalNotes(savedDocuments);
            await markLocalNotesImported(nextSession.user.id);
            setInfoMessage("Imported your earlier local lecture notes into your account.");
          }

          await refreshDocuments(nextSession);
        } catch (error) {
          if (error instanceof ApiError && error.kind === "unauthorized") {
            await handleUnauthorized(error.message);
          } else {
            setDocuments(savedDocuments);
            setUiError(
              error instanceof Error ? error.message : "Unable to load your cloud lecture history.",
            );
          }
        }
      } else {
        setDocuments([]);
      }

      setHydrated(true);
    };

    void hydrate();

    return () => {
      mounted = false;
    };
  }, [setActiveTab, setDocuments, setSelectedDocumentId, setSession]);

  useEffect(() => {
    const unsubscribe = onSessionSnapshotChange((nextSession) => {
      skipNextSessionPersistRef.current = true;
      setSession(nextSession);

      if (
        nextSession &&
        (isRecorderOwnedLiveStatus(nextSession) ||
          nextSession.status === "uploading" ||
          nextSession.status === "processing")
      ) {
        setActiveTab("home");
        setSelectedDocumentId(null);
        setCurrentDocument(null);
      }
    });

    return unsubscribe;
  }, [setActiveTab, setSelectedDocumentId, setSession]);

  useEffect(() => {
    if (!hydrated) {
      return;
    }

    if (skipNextSessionPersistRef.current) {
      skipNextSessionPersistRef.current = false;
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

      const inMemory = documents.find((document) => document.id === targetId) ?? null;
      const stored = inMemory ?? (await getDocument(targetId));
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
  }, [documents, hydrated, selectedDocumentId, session?.documentId, setSelectedDocumentId, setSession]);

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
  const recorderBanner = getRecorderBanner(session);
  const sessionMatchesCurrentDocument = Boolean(
    currentDocument &&
      session?.jobId &&
      session.documentId &&
      session.documentId === currentDocument.id,
  );

  const focusRecorderWindow = async () => {
    if (!recorderBanner) {
      return;
    }

    try {
      await chrome.windows.update(recorderBanner.recorderWindowId, { focused: true });
    } catch (error) {
      await clearSessionSnapshot();
      setSession(null);
      setUiError(
        error instanceof Error
          ? `LectureScribe could not find the recorder window: ${error.message}`
          : "LectureScribe could not find the recorder window.",
      );
    }
  };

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
          if (error.kind === "unauthorized") {
            await handleUnauthorized(error.message);
            return;
          }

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
          retryableErrorKind:
            error instanceof ApiError && error.kind !== "unauthorized"
              ? error.kind
              : "server_error",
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

  const openRecordingWindow = async () => {
    if (!authSession) {
      await handleUnauthorized();
      return;
    }

    setUiError(null);
    setInfoMessage(null);
    setActiveTab("home");
    setSelectedDocumentId(null);

    const latestSession = usePopupStore.getState().session;
    if (isRecorderOwnedLiveStatus(latestSession) && latestSession?.recorderWindowId) {
      try {
        await chrome.windows.update(latestSession.recorderWindowId, { focused: true });
        return;
      } catch {
        await clearSessionSnapshot();
        setSession(null);
      }
    }

    try {
      await chrome.windows.create({
        url: chrome.runtime.getURL("src/recorder/index.html"),
        type: "popup",
        width: RECORDER_WINDOW_WIDTH,
        height: RECORDER_WINDOW_HEIGHT,
        focused: true,
      });
    } catch (error) {
      setUiError(
        error instanceof Error
          ? `LectureScribe could not open the recorder window: ${error.message}`
          : "LectureScribe could not open the recorder window.",
      );
    }
  };

  const retryUpload = async () => {
    const latestSession = usePopupStore.getState().session;
    if (!latestSession) {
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
      const nextSession = await retrySavedMicrophoneProcessing({
        sessionId: latestSession.sessionId,
        elapsedSeconds: latestSession.elapsedSeconds,
      });
      setSession(nextSession);
    } catch (error) {
      if (isUnauthorizedApiError(error)) {
        await handleUnauthorized(error.message);
        return;
      }

      setSession(buildMicrophoneUploadErrorSession(latestSession, error));
    }
  };

  const processUploadQueue = async () => {
    if (uploadQueue.length === 0) {
      return;
    }

    if (!authSession) {
      await handleUnauthorized();
      return;
    }

    setUiError(null);
    setInfoMessage(null);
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
      if (isUnauthorizedApiError(error)) {
        await handleUnauthorized(error.message);
        return;
      }

      setSession({
        ...nextSession,
        status: "error",
        connectionState: "connected",
        retryableErrorKind:
          error instanceof ApiError && error.kind !== "unauthorized"
            ? error.kind
            : "server_error",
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
    setUiError(null);

    try {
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
    } catch (error) {
      if (isUnauthorizedApiError(error)) {
        await handleUnauthorized(error.message);
        return;
      }

      setUiError(error instanceof Error ? error.message : "Unable to export this lecture.");
    }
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
      if (isUnauthorizedApiError(error)) {
        await handleUnauthorized(error.message);
        return;
      }

      const latest = usePopupStore.getState().session ?? latestSession;
      setSession({
        ...latest,
        status: "error",
        connectionState:
          error instanceof ApiError && error.kind === "network_unavailable"
            ? "reconnecting"
            : "connected",
        retryableErrorKind:
          error instanceof ApiError && error.kind !== "unauthorized"
            ? error.kind
            : "server_error",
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

    setUiError(null);

    try {
      const updated = await renameRemoteDocument(document.remoteDocumentId ?? document.id, nextTitle);
      await refreshDocuments();
      if (selectedDocumentId === document.id) {
        setCurrentDocument(normalizeStoredDocument(updated));
      }
    } catch (error) {
      if (isUnauthorizedApiError(error)) {
        await handleUnauthorized(error.message);
        return;
      }

      setUiError(error instanceof Error ? error.message : "Unable to rename this lecture.");
    }
  };

  const removeDocument = async (document: LectureDocument) => {
    const confirmed = window.confirm(`Delete "${document.title}" from your cloud history?`);
    if (!confirmed) {
      return;
    }

    setUiError(null);

    try {
      await deleteDocumentFromServer(document.remoteDocumentId ?? document.id);
      await deleteDocument(document.id);
      await refreshDocuments();
      if (selectedDocumentId === document.id) {
        setSelectedDocumentId(null);
        setCurrentDocument(null);
      }
    } catch (error) {
      if (isUnauthorizedApiError(error)) {
        await handleUnauthorized(error.message);
        return;
      }

      setUiError(error instanceof Error ? error.message : "Unable to delete this lecture.");
    }
  };

  const handleSignIn = async (input: { email: string; password: string }) => {
    setAuthBusy(true);
    setUiError(null);
    setInfoMessage(null);
    setAccountError(null);
    setAccountInfo(null);

    try {
      const nextSession = await signIn(input);
      setAuthSession(nextSession);
      await syncCloudDocuments(nextSession);
      setActiveTab("home");
      setSelectedDocumentId(null);
      setCurrentDocument(null);
    } catch (error) {
      setUiError(error instanceof Error ? error.message : "Unable to sign in.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignUp = async (input: { email: string; password: string }) => {
    setAuthBusy(true);
    setUiError(null);
    setInfoMessage(null);
    setAccountError(null);
    setAccountInfo(null);

    try {
      const response = await signUp(input);
      setInfoMessage(response.message);
    } catch (error) {
      setUiError(error instanceof Error ? error.message : "Unable to create your account.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setUiError(null);
    setInfoMessage(null);
    setAccountError(null);
    setAccountInfo(null);

    try {
      const nextSession = await signInWithGoogle();
      setAuthSession(nextSession);
      await syncCloudDocuments(nextSession);
      setActiveTab("home");
      setSelectedDocumentId(null);
      setCurrentDocument(null);
    } catch (error) {
      setUiError(error instanceof Error ? error.message : "Unable to sign in with Google.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResetPassword = async (input: { email: string }) => {
    setAuthBusy(true);
    setUiError(null);
    setInfoMessage(null);
    setAccountError(null);
    setAccountInfo(null);

    try {
      const response = await resetPassword(input.email);
      setInfoMessage(response.message);
    } catch (error) {
      setUiError(error instanceof Error ? error.message : "Unable to send a reset email.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    setUiError(null);
    setInfoMessage(null);
    setAccountError(null);
    setAccountInfo(null);

    try {
      await signOut();
    } catch (error) {
      if (!isUnauthorizedApiError(error)) {
        setUiError(error instanceof Error ? error.message : "Unable to sign out cleanly.");
      }
    } finally {
      await clearSessionSnapshot();
      await clearCachedLibrary();
      setAuthSession(null);
      setAccountOpen(false);
      setDocuments([]);
      setCurrentDocument(null);
      setSelectedDocumentId(null);
      setSearchQuery("");
      setSession(null);
      clearUploadQueue();
      setAuthBusy(false);
    }
  };

  const handleConnectGoogle = async () => {
    if (!authSession) {
      await handleUnauthorized();
      return;
    }

    setAuthBusy(true);
    setAccountError(null);
    setAccountInfo(null);

    try {
      const nextSession = await linkGoogle(authSession);
      setAuthSession(nextSession);
      setAccountInfo("Google sign-in is now connected to this LectureScribe account.");
    } catch (error) {
      if (isUnauthorizedApiError(error)) {
        await handleUnauthorized(error.message);
        return;
      }

      setAccountError(error instanceof Error ? error.message : "Unable to connect Google sign-in.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAddPassword = async (password: string) => {
    if (!authSession) {
      await handleUnauthorized();
      return;
    }

    setAuthBusy(true);
    setAccountError(null);
    setAccountInfo(null);

    try {
      const nextUser = await setPassword(password);
      setAuthSession({ ...authSession, user: nextUser });
      setAccountInfo("Email and password sign-in is now connected to this account.");
    } catch (error) {
      if (isUnauthorizedApiError(error)) {
        await handleUnauthorized(error.message);
        return;
      }

      setAccountError(error instanceof Error ? error.message : "Unable to add password sign-in.");
    } finally {
      setAuthBusy(false);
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
          {authSession ? (
            <div className="flex items-center gap-3">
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
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setAccountOpen((current) => !current);
                    setAccountError(null);
                    setAccountInfo(null);
                  }}
                  disabled={authBusy}
                  className="rounded-full border border-ink/10 px-4 py-2 text-sm text-ink disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Account
                </button>
                {accountOpen && (
                  <AccountSheet
                    email={authSession.user.email}
                    authProviders={authSession.user.authProviders}
                    hasPassword={authSession.user.hasPassword}
                    googleEnabled={isGoogleAuthConfigured()}
                    loading={authBusy}
                    errorMessage={accountError}
                    infoMessage={accountInfo}
                    onClose={() => {
                      setAccountOpen(false);
                      setAccountError(null);
                      setAccountInfo(null);
                    }}
                    onConnectGoogle={() => {
                      void handleConnectGoogle();
                    }}
                    onAddPassword={(password) => {
                      void handleAddPassword(password);
                    }}
                    onSignOut={() => {
                      void handleSignOut();
                    }}
                  />
                )}
              </div>
            </div>
          ) : (
            <p className="text-sm text-ink/60">Sign in to unlock cloud recording and upload.</p>
          )}
        </header>

        {!authSession && (
          <AuthPage
            errorMessage={uiError}
            infoMessage={infoMessage}
            loading={authBusy}
            googleEnabled={isGoogleAuthConfigured()}
            onSignIn={(input) => {
              void handleSignIn(input);
            }}
            onSignUp={(input) => {
              void handleSignUp(input);
            }}
            onResetPassword={(input) => {
              void handleResetPassword(input);
            }}
            onGoogleSignIn={() => {
              void handleGoogleSignIn();
            }}
          />
        )}

        {authSession && visiblePage === "home" && (
          <HomePage
            session={session}
            errorMessage={uiError}
            uploadQueue={uploadQueue}
            recorderBanner={recorderBanner}
            isDev={import.meta.env.DEV}
            onRecord={() => {
              void openRecordingWindow();
            }}
            onFocusRecorder={() => {
              void focusRecorderWindow();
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

        {authSession && visiblePage === "processing" && session && <ProcessingPage session={session} />}

        {authSession && visiblePage === "history" && (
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

        {authSession && visiblePage === "result" && currentDocument && (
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

        {authSession && visiblePage === "result" && !currentDocument && (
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
