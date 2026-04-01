import { useEffect, useMemo, useState } from "react";

import type { AppSession } from "../../types/session";

const stageLabel: Record<string, string> = {
  uploaded: "Uploading lecture audio",
  transcribing: "Transcribing the lecture",
  structuring: "Structuring study notes",
  completed: "Completed",
  failed: "Needs attention",
};

const stageDetail: Record<string, string> = {
  uploaded: "Sending the audio to the server before note generation begins.",
  transcribing:
    "OpenAI is turning the lecture into text. Longer recordings can stay in this step for a few minutes.",
  structuring:
    "The transcript is ready. LectureScribe is now shaping it into topic sections, key terms, and summary notes.",
  completed: "Your structured lecture note is ready.",
  failed: "Processing needs attention before the note can be completed.",
};

const reconnectDetail: Record<string, string> = {
  uploaded:
    "LectureScribe is reconnecting to the backend before upload state can continue. Your current processing context is preserved.",
  transcribing:
    "The transcript job is still being recovered. LectureScribe will resume polling automatically as soon as the backend responds again.",
  structuring:
    "LectureScribe is reconnecting while note generation finishes. The current transcript and stage context have been preserved.",
  completed: "LectureScribe is reconnecting to restore the finished note.",
  failed: "LectureScribe is reconnecting so you can recover the failed note state cleanly.",
};

const estimateProgress = (
  stage: AppSession["processingStage"],
  baseProgress: number,
  elapsedSeconds: number,
) => {
  if (stage === "uploaded") {
    return Math.min(Math.max(baseProgress, 10 + elapsedSeconds * 3), 28);
  }

  if (stage === "transcribing") {
    return Math.min(Math.max(baseProgress, 30 + elapsedSeconds * 0.45), 68);
  }

  if (stage === "structuring") {
    return Math.min(Math.max(baseProgress, 70 + elapsedSeconds * 1.1), 94);
  }

  if (stage === "completed" || stage === "failed") {
    return 100;
  }

  return baseProgress;
};

interface ProcessingPageProps {
  session: AppSession;
}

export const ProcessingPage = ({ session }: ProcessingPageProps) => {
  const [stageStartedAt, setStageStartedAt] = useState(
    session.processingStageStartedAt
      ? new Date(session.processingStageStartedAt).getTime()
      : Date.now(),
  );
  const [anchorProgress, setAnchorProgress] = useState(session.processingProgress ?? 0);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    setStageStartedAt(
      session.processingStageStartedAt
        ? new Date(session.processingStageStartedAt).getTime()
        : Date.now(),
    );
    setAnchorProgress(session.processingProgress ?? 0);
  }, [session.processingProgress, session.processingStage, session.processingStageStartedAt]);

  useEffect(() => {
    if ((session.processingProgress ?? 0) > anchorProgress) {
      setAnchorProgress(session.processingProgress ?? 0);
    }
  }, [anchorProgress, session.processingProgress]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, []);

  const displayedProgress = useMemo(() => {
    const elapsedSeconds = Math.max(0, (now - stageStartedAt) / 1000);
    return Math.round(
      estimateProgress(session.processingStage, anchorProgress, elapsedSeconds),
    );
  }, [anchorProgress, now, session.processingStage, stageStartedAt]);

  const currentStage = session.processingStage ?? "uploaded";
  const isReconnecting = session.connectionState === "reconnecting";

  return (
    <div className="space-y-5">
      <section className="rounded-[28px] border border-ink/10 bg-paper p-5 shadow-card">
        <p className="text-xs uppercase tracking-[0.3em] text-ink/45">Processing</p>
        <h1 className="mt-2 font-display text-4xl text-ink">Turning the lecture into a study document.</h1>
        <p className="mt-3 text-sm text-ink/65">
          The server job keeps running even if you close the side panel. LectureScribe will rehydrate the
          job state the next time you open it.
        </p>
        {isReconnecting && (
          <div className="mt-4 rounded-2xl border border-burnt/15 bg-burnt/10 px-4 py-3 text-sm text-ink/80">
            Reconnecting to the LectureScribe server. Your processing job is still being recovered.
          </div>
        )}
        <div className="mt-6 rounded-2xl bg-oat p-4">
          <div className="flex items-center justify-between text-sm text-ink/70">
            <span>{isReconnecting ? "Reconnecting to the server" : stageLabel[currentStage] ?? "Processing"}</span>
            <span>{displayedProgress}%</span>
          </div>
          <div className="mt-3 h-3 overflow-hidden rounded-full bg-paper">
            <div
              className="h-full rounded-full bg-pine transition-all duration-700"
              style={{ width: `${displayedProgress}%` }}
            />
          </div>
          <p className="mt-3 text-sm leading-6 text-ink/65">
            {isReconnecting
              ? reconnectDetail[currentStage] ??
                "LectureScribe is reconnecting and will resume processing automatically."
              : stageDetail[currentStage] ?? "LectureScribe is still processing your audio."}
          </p>
        </div>
      </section>
    </div>
  );
};
