import type { PopupSession, RecorderBanner } from "@lecturescribe/shared";
import type { UploadQueueItem } from "../../store/popupStore";
import { RecordButton } from "../components/RecordButton";
import { StatusBanner } from "../components/StatusBanner";

const formatBytes = (value: number) => {
  if (value < 1024 * 1024) {
    return `${Math.max(1, Math.round(value / 1024))} KB`;
  }

  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
};

interface HomePageProps {
  session: PopupSession | null;
  errorMessage?: string | null;
  uploadQueue: UploadQueueItem[];
  recorderBanner: RecorderBanner | null;
  isDev: boolean;
  onRecord: () => void;
  onFocusRecorder: () => void;
  onSelectFiles: (files: FileList | null) => void;
  onMoveUpload: (id: string, direction: -1 | 1) => void;
  onRemoveUpload: (id: string) => void;
  onProcessUpload: () => void;
  onRetryUpload: () => void;
}

export const HomePage = ({
  session,
  errorMessage,
  uploadQueue,
  recorderBanner,
  isDev,
  onRecord,
  onFocusRecorder,
  onSelectFiles,
  onMoveUpload,
  onRemoveUpload,
  onProcessUpload,
  onRetryUpload,
}: HomePageProps) => (
  <div className="space-y-5">
    <section className="rounded-[28px] border border-ink/10 bg-paper p-5 shadow-card">
      <p className="text-xs uppercase tracking-[0.3em] text-ink/50">LectureScribe</p>
      <h1 className="mt-2 font-display text-4xl leading-tight text-ink">
        Capture or upload class audio without leaving the extension.
      </h1>
      <p className="mt-3 text-sm leading-6 text-ink/70">
        Record live lectures or queue uploaded audio, then turn everything into one structured study
        document you can preview here and expand into a reading tab when needed.
      </p>
    </section>

    <section className="grid gap-4 md:grid-cols-2">
      <div className="rounded-[28px] border border-pine/15 bg-paper p-5 shadow-card">
        <p className="text-xs uppercase tracking-[0.3em] text-pine/70">Record Lecture</p>
        <h2 className="mt-2 font-display text-3xl text-ink">Start from your mic</h2>
        <p className="mt-3 text-sm leading-6 text-ink/65">
          Record directly in the side panel with pause, resume, live timing, and stop-to-process.
        </p>
        <div className="mt-8 flex justify-center">
          <RecordButton
            label="Record"
            onClick={onRecord}
            disabled={
              session?.status === "requestingPermission" ||
              session?.status === "recording" ||
              session?.status === "paused" ||
              session?.status === "uploading" ||
              session?.status === "processing"
            }
          />
        </div>
        {session?.sourceType === "microphone" && session.status === "error" && !session.jobId && (
          <button
            type="button"
            onClick={onRetryUpload}
            className="mt-5 rounded-full border border-rust/20 bg-rust px-4 py-2 text-sm font-medium text-paper"
          >
            Retry Upload
          </button>
        )}
      </div>

      <div className="rounded-[28px] border border-ink/10 bg-paper p-5 shadow-card">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-ink/45">Upload Audio</p>
            <h2 className="mt-2 font-display text-3xl text-ink">Build one combined note</h2>
          </div>
          <label className="cursor-pointer rounded-full border border-ink/10 px-4 py-2 text-sm text-ink">
            Add Files
            <input
              type="file"
              accept="audio/*"
              multiple
              onChange={(event) => {
                onSelectFiles(event.target.files);
                event.currentTarget.value = "";
              }}
              className="hidden"
            />
          </label>
        </div>
        <p className="mt-3 text-sm leading-6 text-ink/65">
          Select one or more audio files, arrange them in lecture order, then process them into one
          structured note.
        </p>
        <div className="mt-5 space-y-3">
          {uploadQueue.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-ink/15 bg-oat/50 p-4 text-sm text-ink/60">
              No audio files selected yet. Add recordings, exports, or lecture clips to build one
              combined note.
            </div>
          ) : (
            uploadQueue.map((item, index) => (
              <div
                key={item.id}
                className="rounded-2xl border border-ink/10 bg-oat/55 p-4 text-sm text-ink/75"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-ink">{index + 1}. {item.name}</p>
                    <p className="mt-1 text-xs uppercase tracking-[0.2em] text-ink/45">
                      {formatBytes(item.size)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => onMoveUpload(item.id, -1)}
                      disabled={index === 0}
                      className="rounded-full border border-ink/10 px-3 py-1 disabled:opacity-40"
                    >
                      Up
                    </button>
                    <button
                      type="button"
                      onClick={() => onMoveUpload(item.id, 1)}
                      disabled={index === uploadQueue.length - 1}
                      className="rounded-full border border-ink/10 px-3 py-1 disabled:opacity-40"
                    >
                      Down
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveUpload(item.id)}
                      className="rounded-full border border-rust/20 px-3 py-1 text-rust"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
        <button
          type="button"
          onClick={onProcessUpload}
          disabled={
            uploadQueue.length === 0 ||
            session?.status === "requestingPermission" ||
            session?.status === "recording" ||
            session?.status === "paused" ||
            session?.status === "uploading" ||
            session?.status === "processing"
          }
          className="mt-5 rounded-full bg-pine px-5 py-2.5 text-sm font-medium text-paper disabled:cursor-not-allowed disabled:bg-pine/45"
        >
          Process Audio
        </button>
      </div>
    </section>

    <section className="grid gap-3">
      {recorderBanner && (
        <div className="rounded-[28px] border border-pine/20 bg-pine/5 p-4">
          <div className="flex items-center justify-between gap-3">
            <StatusBanner tone="info" message={recorderBanner.message} />
            <button
              type="button"
              onClick={onFocusRecorder}
              className="shrink-0 rounded-full border border-pine/20 px-4 py-2 text-sm font-medium text-pine"
            >
              {recorderBanner.actionLabel}
            </button>
          </div>
        </div>
      )}
      {errorMessage && <StatusBanner tone="error" message={errorMessage} />}
      {session?.status === "error" && session.jobId && (
        <StatusBanner
          tone="error"
          message={
            session.error ??
            "Processing hit an error. The transcript fallback is preserved so you can review it and retry structuring."
          }
        />
      )}
      {session?.status === "error" && !session.jobId && session.sourceType === "upload" && (
        <StatusBanner
          tone="error"
          message={
            session.error ??
            "Audio processing could not start. Adjust the upload queue and try again."
          }
        />
      )}
      <div className="rounded-[28px] border border-pine/20 bg-pine/5 p-4">
        <p className="text-xs uppercase tracking-[0.3em] text-pine/70">Future export seam</p>
        <p className="mt-2 font-display text-2xl text-ink">Obsidian-ready</p>
        <p className="mt-2 text-sm text-ink/65">
          The canonical note schema stays normalized, so markdown or vault export can be added later
          without reshaping stored documents.
        </p>
      </div>
      {isDev && (
        <div className="rounded-[28px] border border-ink/10 bg-oat/60 p-4 text-sm text-ink/70">
          <p className="text-xs uppercase tracking-[0.3em] text-ink/45">Development Helper</p>
          <p className="mt-2">
            Session: <span className="font-medium text-ink">{session?.status ?? "idle"}</span>
          </p>
          <p className="mt-1">
            Upload queue: <span className="font-medium text-ink">{uploadQueue.length}</span>
          </p>
          <p className="mt-1 text-xs text-ink/55">
            Use this card while testing queue order, recording transitions, and processing state without
            leaving the side panel.
          </p>
        </div>
      )}
    </section>
  </div>
);
