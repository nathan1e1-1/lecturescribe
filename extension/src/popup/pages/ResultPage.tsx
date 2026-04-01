import type { LectureDocument, RetryMode } from "@lecturescribe/shared";

import { StatusBanner } from "../components/StatusBanner";

interface ResultPageProps {
  document: LectureDocument;
  onBack?: () => void;
  onExport: () => void;
  onRetryStructuring?: () => void;
  onExpand?: () => void;
  expanded?: boolean;
  errorMessage?: string;
  retryMode?: RetryMode;
}

export const ResultPage = ({
  document,
  onBack,
  onExport,
  onRetryStructuring,
  onExpand,
  expanded = false,
  errorMessage,
  retryMode,
}: ResultPageProps) => {
  const hasTranscriptFallback = Boolean(document.rawTranscript?.trim());
  const effectiveRetryMode =
    retryMode ?? (hasTranscriptFallback ? "transcript" : "source");
  const fallbackMessage =
    effectiveRetryMode === "transcript"
      ? "Structured notes are not ready yet. The raw transcript has been preserved so you can retry note generation."
      : effectiveRetryMode === "source"
        ? "Transcription failed with the configured provider before a transcript fallback was preserved. You can retry processing if the original audio is still available on the server."
        : "Transcription failed with the configured provider before a transcript fallback was preserved, and the original audio is no longer available on the server. Re-upload or re-record the lecture to try again.";
  const retryLabel =
    effectiveRetryMode === "transcript" ? "Retry note generation" : "Retry processing";

  return (
  <div className={`space-y-4 ${expanded ? "mx-auto max-w-4xl px-6 py-6" : ""}`}>
    <section className="rounded-[28px] border border-ink/10 bg-paper p-5 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-ink/45">Result</p>
          <h1 className="mt-2 font-display text-4xl text-ink">{document.title}</h1>
          <p className="mt-2 text-sm text-ink/65">{new Date(document.createdAt).toLocaleString()}</p>
          <p className="mt-2 text-xs uppercase tracking-[0.2em] text-ink/45">
            {document.sourceType === "upload" ? "Uploaded audio" : "Microphone recording"}
            {document.fileCount ? ` • ${document.fileCount} file${document.fileCount === 1 ? "" : "s"}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {onExpand && (
            <button type="button" onClick={onExpand} className="rounded-full border border-ink/10 px-3 py-1 text-sm">
              Expand
            </button>
          )}
          {onBack && (
            <button type="button" onClick={onBack} className="rounded-full border border-ink/10 px-3 py-1 text-sm">
              Home
            </button>
          )}
        </div>
      </div>
      {document.status === "fallback" && (
        <div className="mt-4 space-y-3">
          <StatusBanner
            tone="warning"
            message={fallbackMessage}
          />
          {errorMessage && <StatusBanner tone="error" message={errorMessage} />}
          {onRetryStructuring && effectiveRetryMode !== "unavailable" && (
            <button type="button" onClick={onRetryStructuring} className="rounded-full bg-pine px-4 py-2 text-sm text-paper">
              {retryLabel}
            </button>
          )}
        </div>
      )}
      <div className="mt-4 grid gap-4">
        <div>
          <h2 className="font-display text-2xl text-ink">Topic</h2>
          <p className="mt-2 text-sm leading-6 text-ink/75">{document.topic}</p>
        </div>
        <div>
          <h2 className="font-display text-2xl text-ink">Subtopics</h2>
          <div className="mt-2 space-y-3">
            {document.subtopics.map((subtopic) => (
              <div key={subtopic.title} className="rounded-2xl bg-oat/60 p-3">
                <h3 className="text-base font-semibold text-ink">{subtopic.title}</h3>
                <p className="mt-1 text-sm text-ink/75">{subtopic.explanation}</p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink/70">
                  {subtopic.keyPoints.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <div>
          <h2 className="font-display text-2xl text-ink">Key Terms</h2>
          <div className="mt-2 space-y-2 text-sm text-ink/75">
            {document.keyTerms.map((term) => (
              <p key={term.term}>
                <span className="font-semibold text-ink">{term.term}:</span> {term.definition}
              </p>
            ))}
          </div>
        </div>
        <div>
          <h2 className="font-display text-2xl text-ink">Summary</h2>
          <p className="mt-2 text-sm leading-6 text-ink/75">{document.summary}</p>
        </div>
        <div>
          <h2 className="font-display text-2xl text-ink">Learning Objectives</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink/75">
            {document.learningObjectives.map((objective) => (
              <li key={objective}>{objective}</li>
            ))}
          </ul>
        </div>
      </div>
      {document.status === "completed" && (
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" onClick={onExport} className="rounded-full bg-pine px-4 py-2 text-sm text-paper">
            Export .docx
          </button>
        </div>
      )}
    </section>
  </div>
  );
};
