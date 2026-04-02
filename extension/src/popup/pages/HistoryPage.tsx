import type { LectureDocument } from "@lecturescribe/shared";

import { DocumentCard } from "../components/DocumentCard";

interface HistoryPageProps {
  documents: LectureDocument[];
  query: string;
  onQueryChange: (query: string) => void;
  onOpen: (document: LectureDocument) => void;
  onRename: (document: LectureDocument) => void;
  onDelete: (document: LectureDocument) => void;
}

export const HistoryPage = ({
  documents,
  query,
  onQueryChange,
  onOpen,
  onRename,
  onDelete,
}: HistoryPageProps) => (
  <div className="space-y-4">
    <section className="rounded-[28px] border border-ink/10 bg-paper p-5 shadow-card">
      <p className="text-xs uppercase tracking-[0.3em] text-ink/45">History</p>
      <h1 className="mt-2 font-display text-4xl text-ink">Your cloud lecture library</h1>
      <input
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        placeholder="Search by title or topic"
        className="mt-4 w-full rounded-2xl border border-ink/10 bg-oat/50 px-4 py-3 text-sm outline-none"
      />
    </section>
    <div className="space-y-3">
      {documents.length === 0 ? (
        <div className="rounded-[28px] border border-dashed border-ink/20 bg-oat/40 p-5 text-sm text-ink/65">
          No saved lecture notes yet. Your completed sessions will appear here after they are saved to your account.
        </div>
      ) : (
        documents.map((document) => (
          <DocumentCard
            key={document.id}
            document={document}
            onOpen={() => onOpen(document)}
            onRename={() => onRename(document)}
            onDelete={() => onDelete(document)}
          />
        ))
      )}
    </div>
  </div>
);
