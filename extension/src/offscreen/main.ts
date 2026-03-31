import type { OffscreenCommand, OffscreenResponse } from "../types/messages";

let mediaRecorder: MediaRecorder | null = null;
let stream: MediaStream | null = null;
let chunks: Blob[] = [];
let startedAt: string | null = null;

const preferredMimeTypes = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
];

const getMimeType = () =>
  preferredMimeTypes.find((candidate) => MediaRecorder.isTypeSupported(candidate)) ?? "";

const requestMicrophone = async () => {
  if (stream) {
    return stream;
  }

  stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  return stream;
};

const stopTracks = () => {
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
};

chrome.runtime.onMessage.addListener((message: OffscreenCommand, _sender, sendResponse) => {
  if (message.target !== "offscreen") {
    return false;
  }

  const respond = (response: OffscreenResponse) => sendResponse(response);

  void (async () => {
    try {
      if (message.type === "REQUEST_PERMISSION") {
        const grantedStream = await requestMicrophone();
        grantedStream.getTracks().forEach((track) => track.stop());
        stream = null;
        respond({ ok: true });
        return;
      }

      if (message.type === "START_RECORDING") {
        const activeStream = await requestMicrophone();
        chunks = [];
        startedAt = new Date().toISOString();
        mediaRecorder = new MediaRecorder(activeStream, {
          mimeType: getMimeType() || undefined,
        });
        mediaRecorder.ondataavailable = (event) => {
          if (event.data.size > 0) {
            chunks.push(event.data);
          }
        };
        mediaRecorder.start(1000);
        respond({ ok: true, startedAt });
        return;
      }

      if (!mediaRecorder) {
        respond({ ok: false, error: "No active recording session" });
        return;
      }

      if (message.type === "PAUSE_RECORDING") {
        mediaRecorder.pause();
        respond({ ok: true });
        return;
      }

      if (message.type === "RESUME_RECORDING") {
        mediaRecorder.resume();
        respond({ ok: true });
        return;
      }

      if (message.type === "STOP_RECORDING") {
        const mimeType = mediaRecorder.mimeType || getMimeType() || "audio/webm";
        await new Promise<void>((resolve, reject) => {
          if (!mediaRecorder) {
            resolve();
            return;
          }

          mediaRecorder.onerror = () => reject(new Error("Recorder error"));
          mediaRecorder.onstop = () => resolve();
          mediaRecorder.stop();
        });

        const blob = new Blob(chunks, { type: mimeType });
        const arrayBuffer = await blob.arrayBuffer();
        mediaRecorder = null;
        chunks = [];
        stopTracks();
        respond({ ok: true, arrayBuffer, mimeType, startedAt: startedAt ?? undefined });
        return;
      }
    } catch (error) {
      stopTracks();
      mediaRecorder = null;
      chunks = [];
      respond({
        ok: false,
        error: error instanceof Error ? error.message : "Offscreen recording failed",
      });
    }
  })();

  return true;
});
