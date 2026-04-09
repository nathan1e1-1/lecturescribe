import type { PopupSession } from "@lecturescribe/shared";

export type AppSession = PopupSession & {
  recorderWindowId?: number;
  connectionState?: "connected" | "reconnecting";
  retryableErrorKind?:
    | "network_unavailable"
    | "job_not_found"
    | "retry_not_found"
    | "retry_unavailable"
    | "server_error";
  consecutivePollFailures?: number;
  lastKnownJobStage?: PopupSession["processingStage"];
};
