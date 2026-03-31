import { useEffect, useState } from "react";

import type { PopupSession } from "@lecturescribe/shared";

import { StatusBanner } from "../components/StatusBanner";
import { TimerDisplay } from "../components/TimerDisplay";

interface RecordingPageProps {
  session: PopupSession;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
}

export const RecordingPage = ({ session, onPause, onResume, onStop }: RecordingPageProps) => {
  const [displaySeconds, setDisplaySeconds] = useState(session.elapsedSeconds);

  useEffect(() => {
    const computeSeconds = () => {
      if (session.status === "recording" && session.startedAt) {
        return (
          session.elapsedSeconds +
          Math.floor((Date.now() - new Date(session.startedAt).getTime()) / 1000)
        );
      }

      return session.elapsedSeconds;
    };

    setDisplaySeconds(computeSeconds());

    if (session.status !== "recording" || !session.startedAt) {
      return;
    }

    const interval = window.setInterval(() => {
      setDisplaySeconds(computeSeconds());
    }, 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, [session.elapsedSeconds, session.startedAt, session.status]);

  return (
    <div className="space-y-5">
      <section className="rounded-[28px] border border-ink/10 bg-paper p-5 shadow-card">
        <p className="text-xs uppercase tracking-[0.3em] text-ink/45">Recording</p>
        <h1 className="mt-2 font-display text-4xl text-ink">Stay present in the lecture.</h1>
        <p className="mt-3 text-sm text-ink/65">
          Record directly inside the side panel, then stop whenever you are ready to process the lecture
          into structured notes.
        </p>
        <div className="mt-6">
          <TimerDisplay seconds={displaySeconds} />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          {session.status === "paused" ? (
            <button type="button" onClick={onResume} className="rounded-2xl bg-pine px-4 py-3 text-paper">
              Resume
            </button>
          ) : (
            <button type="button" onClick={onPause} className="rounded-2xl border border-ink/10 px-4 py-3 text-ink">
              Pause
            </button>
          )}
          <button type="button" onClick={onStop} className="rounded-2xl bg-rust px-4 py-3 text-paper">
            Stop & Process
          </button>
        </div>
      </section>

      {session.warningIssued && (
        <StatusBanner tone="warning" message="You are nearing the 30-minute cap. The extension will auto-stop at the limit and begin processing." />
      )}
    </div>
  );
};
