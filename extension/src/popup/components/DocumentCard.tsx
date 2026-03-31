import type { LectureDocument } from "@lecturescribe/shared";

interface DocumentCardProps {
  document: LectureDocument;
  onOpen: () => void;
  onRename: () => void;
  onDelete: () => void;
}

export const DocumentCard = ({ document, onOpen, onRename, onDelete }: DocumentCardProps) => (
  <article className="rounded-3xl border border-ink/10 bg-paper p-4 shadow-card">
    <button type="button" className="w-full text-left" onClick={onOpen}>
      <p className="font-display text-2xl text-ink">{document.title}</p>
      <p className="mt-1 text-sm text-ink/60">{new Date(document.createdAt).toLocaleString()}</p>
      <p className="mt-3 line-clamp-2 text-sm text-ink/80">{document.summary}</p>
    </button>
    <div className="mt-4 flex gap-2 text-sm">
      <button type="button" onClick={onRename} className="rounded-full border border-ink/10 px-3 py-1">
        Rename
      </button>
      <button type="button" onClick={onDelete} className="rounded-full border border-rust/20 px-3 py-1 text-rust">
        Delete
      </button>
    </div>
  </article>
);

