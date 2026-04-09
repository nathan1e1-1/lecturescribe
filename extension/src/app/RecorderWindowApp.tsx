import { useEffect, useMemo, useRef, useState } from "react";

import { loadAuthSession, saveSessionSnapshot } from "../lib/storage";
import {
  buildMicrophoneUploadErrorSession,
  buildRecorderSession,
  clearRecorderSessionIfActive,
  startMicrophoneProcessing,
} from "../lib/recording-flow";
import {
  MAX_DURATION_SECONDS,
  RECORDER_COMPLETION_DELAY_MS,
  WARNING_AT_SECONDS,
} from "../lib/recording-constants";
import type { AppSession } from "../types/session";
import { StatusBanner } from "../popup/components/StatusBanner";
import { TimerDisplay } from "../popup/components/TimerDisplay";

const nowIso = () => new Date().toISOString();

type RecorderPhase = "home" | "requestingPermission" | "recording" | "paused" | "completion";

const getRecorderMimeType = () =>
  ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((candidate) =>
    MediaRecorder.isTypeSupported(candidate),
  ) ?? "";

export const RecorderWindowApp = () => {
  const [phase, setPhase] = useState<RecorderPhase>("home");
  const [recorderSession, setRecorderSession] = useState<AppSession | null>(null);
  const [displaySeconds, setDisplaySeconds] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [completionTone, setCompletionTone] = useState<"info" | "error">("info");
  const [completionMessage, setCompletionMessage] = useState<string | null>(null);
  const [hasAuthSession, setHasAuthSession] = useState<boolean | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderChunksRef = useRef<Blob[]>([]);
  const recorderWindowIdRef = useRef<number | undefined>(undefined);
  const sessionRef = useRef<AppSession | null>(null);
  const finalizedRef = useRef(false);
  const stopInProgressRef = useRef(false);
  const completionTimeoutRef = useRef<number | undefined>(undefined);

  const activeWarningIssued = useMemo(() => {
    if (!recorderSession) {
      return false;
    }

    return recorderSession.warningIssued || displaySeconds >= recorderSession.warningAtSeconds;
  }, [displaySeconds, recorderSession]);

  const clearLocalRecorder = () => {
    mediaRecorderRef.current = null;
    recorderChunksRef.current = [];
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
  };

  const computeElapsedSeconds = (session: AppSession | null) => {
    if (!session) {
      return 0;
    }

    if (session.status === "recording" && session.startedAt) {
      return (
        session.elapsedSeconds +
        Math.floor((Date.now() - new Date(session.startedAt).getTime()) / 1000)
      );
    }

    return session.elapsedSeconds;
  };

  const persistRecorderSession = async (nextSession: AppSession) => {
    sessionRef.current = nextSession;
    setRecorderSession(nextSession);
    setDisplaySeconds(computeElapsedSeconds(nextSession));
    await saveSessionSnapshot(nextSession);
  };

  useEffect(() => {
    void chrome.windows.getCurrent().then((currentWindow) => {
      recorderWindowIdRef.current = currentWindow.id;
    });

    void loadAuthSession().then((session) => {
      setHasAuthSession(Boolean(session));
      if (!session) {
        setErrorMessage("Sign in from the side panel before starting a recording.");
      }
    });

    return () => {
      if (completionTimeoutRef.current !== undefined) {
        window.clearTimeout(completionTimeoutRef.current);
      }

      clearLocalRecorder();
      if (!finalizedRef.current) {
        void clearRecorderSessionIfActive(sessionRef.current?.sessionId);
      }
    };
  }, []);

  useEffect(() => {
    sessionRef.current = recorderSession;
  }, [recorderSession]);

  useEffect(() => {
    if (!recorderSession) {
      setDisplaySeconds(0);
      return;
    }

    setDisplaySeconds(computeElapsedSeconds(recorderSession));

    if (recorderSession.status !== "recording") {
      return;
    }

    const interval = window.setInterval(() => {
      const latestSession = sessionRef.current;
      if (!latestSession || latestSession.status !== "recording") {
        return;
      }

      const elapsedSeconds = computeElapsedSeconds(latestSession);
      setDisplaySeconds(elapsedSeconds);

      if (!latestSession.warningIssued && elapsedSeconds >= latestSession.warningAtSeconds) {
        void persistRecorderSession({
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
  }, [recorderSession]);

  const startRecording = async () => {
    const authSession = await loadAuthSession();
    if (!authSession) {
      setHasAuthSession(false);
      setErrorMessage("Sign in from the side panel before starting a recording.");
      return;
    }

    if (recorderWindowIdRef.current === undefined) {
      const currentWindow = await chrome.windows.getCurrent();
      recorderWindowIdRef.current = currentWindow.id;
    }

    const sessionId = crypto.randomUUID();
    const requestingSession = buildRecorderSession({
      sessionId,
      status: "requestingPermission",
      recorderWindowId: recorderWindowIdRef.current,
      startedAt: null,
      elapsedSeconds: 0,
      warningIssued: false,
    });

    finalizedRef.current = false;
    setErrorMessage(null);
    setCompletionMessage(null);
    setCompletionTone("info");
    setPhase("requestingPermission");
    await persistRecorderSession(requestingSession);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = getRecorderMimeType();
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

      const recordingSession = buildRecorderSession({
        sessionId,
        status: "recording",
        recorderWindowId: recorderWindowIdRef.current,
        startedAt: nowIso(),
        elapsedSeconds: 0,
        warningIssued: false,
      });
      await persistRecorderSession(recordingSession);
      setPhase("recording");
    } catch (error) {
      clearLocalRecorder();
      await clearRecorderSessionIfActive(sessionId);
      setRecorderSession(null);
      setPhase("home");
      setErrorMessage(
        error instanceof Error
          ? `Microphone permission was not granted: ${error.message}`
          : "Microphone permission was not granted.",
      );
    }
  };

  const pauseRecording = async () => {
    const recorder = mediaRecorderRef.current;
    const latestSession = sessionRef.current;
    if (!recorder || !latestSession) {
      setErrorMessage("Recording is not active.");
      return;
    }

    recorder.pause();
    const elapsedSeconds = computeElapsedSeconds(latestSession);
    const nextSession = buildRecorderSession({
      sessionId: latestSession.sessionId,
      status: "paused",
      recorderWindowId: recorderWindowIdRef.current,
      startedAt: null,
      elapsedSeconds,
      warningIssued: elapsedSeconds >= WARNING_AT_SECONDS || latestSession.warningIssued,
    });
    await persistRecorderSession(nextSession);
    setPhase("paused");
  };

  const resumeRecording = async () => {
    const recorder = mediaRecorderRef.current;
    const latestSession = sessionRef.current;
    if (!recorder || !latestSession) {
      setErrorMessage("Recording is not active.");
      return;
    }

    recorder.resume();
    const nextSession = buildRecorderSession({
      sessionId: latestSession.sessionId,
      status: "recording",
      recorderWindowId: recorderWindowIdRef.current,
      startedAt: nowIso(),
      elapsedSeconds: latestSession.elapsedSeconds,
      warningIssued: latestSession.warningIssued,
    });
    await persistRecorderSession(nextSession);
    setPhase("recording");
  };

  const stopRecording = async () => {
    if (stopInProgressRef.current) {
      return;
    }

    const recorder = mediaRecorderRef.current;
    const latestSession = sessionRef.current;
    if (!recorder || !latestSession) {
      setErrorMessage("Recording is not active.");
      return;
    }

    stopInProgressRef.current = true;
    const elapsedSeconds = computeElapsedSeconds(latestSession);
    const mimeType = recorder.mimeType || "audio/webm";

    try {
      await new Promise<void>((resolve, reject) => {
        recorder.onerror = () => reject(new Error("Recorder error"));
        recorder.onstop = () => resolve();
        recorder.stop();
      });

      const blob = new Blob(recorderChunksRef.current, { type: mimeType });
      clearLocalRecorder();
      finalizedRef.current = true;

      setPhase("completion");
      setCompletionTone("info");
      setCompletionMessage("Processing in LectureScribe...");

      await startMicrophoneProcessing({
        sessionId: latestSession.sessionId,
        blob,
        mimeType,
        elapsedSeconds,
      });

      completionTimeoutRef.current = window.setTimeout(() => {
        window.close();
      }, RECORDER_COMPLETION_DELAY_MS);
    } catch (error) {
      const failedSession = buildMicrophoneUploadErrorSession(
        {
          ...latestSession,
          sourceType: "microphone",
          startedAt: null,
          elapsedSeconds,
          maxDurationSeconds: MAX_DURATION_SECONDS,
          warningAtSeconds: WARNING_AT_SECONDS,
          warningIssued: elapsedSeconds >= WARNING_AT_SECONDS || latestSession.warningIssued,
        },
        error,
      );

      await saveSessionSnapshot(failedSession);
      setRecorderSession(failedSession);
      setPhase("completion");
      setCompletionTone("error");
      setCompletionMessage(
        error instanceof Error
          ? `${error.message} Return to LectureScribe to retry the upload.`
          : "LectureScribe could not start processing. Return to the side panel to retry the upload.",
      );
    } finally {
      stopInProgressRef.current = false;
    }
  };

  if (hasAuthSession === false) {
    return (
      <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(107,142,113,0.14),_transparent_42%),linear-gradient(180deg,#f6f1e8_0%,#efe7d8_100%)] p-4">
        <section className="rounded-[28px] border border-ink/10 bg-paper p-5 shadow-card">
          <p className="text-xs uppercase tracking-[0.3em] text-ink/45">LectureScribe Recorder</p>
          <h1 className="mt-2 font-display text-4xl text-ink">Sign in required</h1>
          <p className="mt-3 text-sm leading-6 text-ink/70">
            Open LectureScribe in the side panel and sign in before starting a recording.
          </p>
          {errorMessage && <p className="mt-4 text-sm text-rust">{errorMessage}</p>}
        </section>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(107,142,113,0.14),_transparent_42%),linear-gradient(180deg,#f6f1e8_0%,#efe7d8_100%)] p-4">
      <div className="space-y-5">
        <section className="rounded-[28px] border border-ink/10 bg-paper p-5 shadow-card">
          <p className="text-xs uppercase tracking-[0.3em] text-ink/45">LectureScribe Recorder</p>
          <h1 className="mt-2 font-display text-4xl text-ink">Dedicated recording window</h1>
          <p className="mt-3 text-sm leading-6 text-ink/70">
            Record here, then return to the side panel for processing, results, and history.
          </p>
        </section>

        {(phase === "home" || phase === "requestingPermission") && (
          <section className="rounded-[28px] border border-pine/15 bg-paper p-5 shadow-card">
            <p className="text-xs uppercase tracking-[0.3em] text-pine/70">Record Lecture</p>
            <h2 className="mt-2 font-display text-3xl text-ink">Start from your mic</h2>
            <p className="mt-3 text-sm leading-6 text-ink/65">
              LectureScribe will ask for microphone access in this window, then keep recording here
              while the side panel handles notes and history.
            </p>
            <button
              type="button"
              onClick={() => {
                void startRecording();
              }}
              disabled={phase === "requestingPermission"}
              className="mt-8 flex h-36 w-36 items-center justify-center rounded-full border border-rust/20 bg-rust text-xl font-semibold text-paper shadow-card transition hover:-translate-y-0.5 hover:bg-rust/90 disabled:cursor-not-allowed disabled:bg-rust/50"
            >
              {phase === "requestingPermission" ? "Requesting..." : "Start Recording"}
            </button>
            {phase === "requestingPermission" && (
              <div className="mt-5">
                <StatusBanner
                  tone="info"
                  message="Accept the browser microphone prompt in this window to begin recording."
                />
              </div>
            )}
            {errorMessage && (
              <div className="mt-5">
                <StatusBanner tone="error" message={errorMessage} />
              </div>
            )}
          </section>
        )}

        {(phase === "recording" || phase === "paused") && recorderSession && (
          <section className="rounded-[28px] border border-ink/10 bg-paper p-5 shadow-card">
            <p className="text-xs uppercase tracking-[0.3em] text-ink/45">Recording</p>
            <h2 className="mt-2 font-display text-3xl text-ink">Stay present in the lecture.</h2>
            <p className="mt-3 text-sm leading-6 text-ink/65">
              This window owns the microphone while LectureScribe records. You can minimize the browser
              and come back here to pause, resume, or stop.
            </p>
            <div className="mt-6">
              <TimerDisplay seconds={displaySeconds} />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              {phase === "paused" ? (
                <button
                  type="button"
                  onClick={() => {
                    void resumeRecording();
                  }}
                  className="rounded-2xl bg-pine px-4 py-3 text-paper"
                >
                  Resume
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    void pauseRecording();
                  }}
                  className="rounded-2xl border border-ink/10 px-4 py-3 text-ink"
                >
                  Pause
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void stopRecording();
                }}
                className="rounded-2xl bg-rust px-4 py-3 text-paper"
              >
                Stop & Process
              </button>
            </div>
            {activeWarningIssued && (
              <div className="mt-5">
                <StatusBanner
                  tone="warning"
                  message="You are nearing the 30-minute cap. LectureScribe will auto-stop at the limit and begin processing."
                />
              </div>
            )}
          </section>
        )}

        {phase === "completion" && completionMessage && (
          <section className="rounded-[28px] border border-ink/10 bg-paper p-5 shadow-card">
            <p className="text-xs uppercase tracking-[0.3em] text-ink/45">Recorder Status</p>
            <h2 className="mt-2 font-display text-3xl text-ink">
              {completionTone === "error" ? "Recorder handoff needs attention" : "Processing in LectureScribe"}
            </h2>
            <p className="mt-3 text-sm leading-6 text-ink/65">
              {completionTone === "error"
                ? "The recording is safe, but LectureScribe needs you back in the side panel to continue."
                : "LectureScribe is processing this recording in the side panel. This window will close automatically."}
            </p>
            <div className="mt-5">
              <StatusBanner tone={completionTone} message={completionMessage} />
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
