import type { PopupSession } from "@lecturescribe/shared";

const stageLabel: Record<string, string> = {
  uploaded: "Uploading lecture audio",
  transcribing: "Transcribing the lecture",
  structuring: "Structuring study notes",
  completed: "Completed",
  failed: "Needs attention",
};

interface ProcessingPageProps {
  session: PopupSession;
}

export const ProcessingPage = ({ session }: ProcessingPageProps) => (
  <div className="space-y-5">
    <section className="rounded-[28px] border border-ink/10 bg-paper p-5 shadow-card">
      <p className="text-xs uppercase tracking-[0.3em] text-ink/45">Processing</p>
      <h1 className="mt-2 font-display text-4xl text-ink">Turning the lecture into a study document.</h1>
      <p className="mt-3 text-sm text-ink/65">
        The server job keeps running even if you close the side panel. LectureScribe will rehydrate the
        job state the next time you open it.
      </p>
      <div className="mt-6 rounded-2xl bg-oat p-4">
        <div className="flex items-center justify-between text-sm text-ink/70">
          <span>{stageLabel[session.processingStage ?? "uploaded"] ?? "Processing"}</span>
          <span>{session.processingProgress ?? 0}%</span>
        </div>
        <div className="mt-3 h-3 overflow-hidden rounded-full bg-paper">
          <div
            className="h-full rounded-full bg-pine transition-all"
            style={{ width: `${session.processingProgress ?? 8}%` }}
          />
        </div>
      </div>
    </section>
  </div>
);
