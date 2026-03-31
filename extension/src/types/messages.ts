export type OffscreenCommand =
  | { target: "offscreen"; type: "REQUEST_PERMISSION" }
  | { target: "offscreen"; type: "START_RECORDING" }
  | { target: "offscreen"; type: "PAUSE_RECORDING" }
  | { target: "offscreen"; type: "RESUME_RECORDING" }
  | { target: "offscreen"; type: "STOP_RECORDING" };

export type OffscreenResponse =
  | { ok: true; startedAt?: string; mimeType?: string; arrayBuffer?: ArrayBuffer; error?: undefined }
  | { ok: false; error: string };

export type BackgroundPayload =
  | { type: "GET_SESSION" }
  | { type: "REQUEST_PERMISSION" }
  | { type: "START_RECORDING" }
  | { type: "PAUSE_RECORDING" }
  | { type: "RESUME_RECORDING" }
  | { type: "STOP_RECORDING" }
  | { type: "RETRY_UPLOAD" }
  | { type: "RETRY_STRUCTURING"; jobId: string }
  | { type: "CLEAR_SESSION" };

export type BackgroundCommand = BackgroundPayload & { target: "background" };
