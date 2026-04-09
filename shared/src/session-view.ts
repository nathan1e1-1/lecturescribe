import type { PopupSession } from "./lecture";

export type RecorderAwareSession = PopupSession & {
  recorderWindowId?: number;
};

export type VisiblePage = "home" | "history" | "processing" | "result";

export interface RecorderBanner {
  message: string;
  actionLabel: "Focus Recorder";
  recorderWindowId: number;
}

export const isRecorderOwnedLiveStatus = (session: RecorderAwareSession | null) =>
  Boolean(
    session?.recorderWindowId &&
      (session.status === "requestingPermission" ||
        session.status === "recording" ||
        session.status === "paused"),
  );

export const getVisiblePage = (
  session: RecorderAwareSession | null,
  activeTab: "home" | "history",
  selectedDocumentId: string | null,
): VisiblePage => {
  if (activeTab === "history") {
    return "history";
  }

  if (selectedDocumentId) {
    return "result";
  }

  if (!session) {
    return "home";
  }

  if (session.status === "uploading" || session.status === "processing") {
    return "processing";
  }

  if ((session.status === "ready" || session.status === "error") && session.documentId) {
    return "result";
  }

  return "home";
};

export const getRecorderBanner = (
  session: RecorderAwareSession | null,
): RecorderBanner | null => {
  if (!session?.recorderWindowId) {
    return null;
  }

  if (session.status === "requestingPermission") {
    return {
      message: "Approve microphone access in the dedicated recorder window.",
      actionLabel: "Focus Recorder",
      recorderWindowId: session.recorderWindowId,
    };
  }

  if (session.status === "recording") {
    return {
      message: "LectureScribe is recording in a dedicated window.",
      actionLabel: "Focus Recorder",
      recorderWindowId: session.recorderWindowId,
    };
  }

  if (session.status === "paused") {
    return {
      message: "LectureScribe is paused in the dedicated recorder window.",
      actionLabel: "Focus Recorder",
      recorderWindowId: session.recorderWindowId,
    };
  }

  return null;
};
