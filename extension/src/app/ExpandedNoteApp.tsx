import { useEffect, useState } from "react";

import type { LectureDocument } from "@lecturescribe/shared";

import { downloadDocx } from "../lib/api";
import { getDocument, saveExportMetadata } from "../lib/db";
import { ResultPage } from "../popup/pages/ResultPage";

interface ExpandedNoteAppProps {
  documentId: string | null;
}

export const ExpandedNoteApp = ({ documentId }: ExpandedNoteAppProps) => {
  const [document, setDocument] = useState<LectureDocument | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;

    const loadDocument = async () => {
      if (!documentId) {
        setErrorMessage("No lecture document was selected for expansion.");
        return;
      }

      const stored = await getDocument(documentId);
      if (!mounted) {
        return;
      }

      if (!stored) {
        setErrorMessage("This lecture note could not be found in local history.");
        return;
      }

      setDocument(stored);
      setErrorMessage(null);
    };

    void loadDocument();

    return () => {
      mounted = false;
    };
  }, [documentId]);

  const exportDocument = async (currentDocument: LectureDocument) => {
    const blob = await downloadDocx(currentDocument);
    const fileName = `${currentDocument.title} - ${currentDocument.createdAt.slice(0, 10)}.docx`;
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
    await saveExportMetadata({
      documentId: currentDocument.id,
      fileName,
      exportedAt: new Date().toISOString(),
    });
  };

  if (errorMessage) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-8">
        <section className="rounded-[28px] border border-ink/10 bg-paper p-6 shadow-card">
          <p className="text-xs uppercase tracking-[0.3em] text-ink/45">Expanded Note</p>
          <h1 className="mt-2 font-display text-4xl text-ink">Lecture note unavailable</h1>
          <p className="mt-4 text-sm leading-6 text-ink/70">{errorMessage}</p>
        </section>
      </div>
    );
  }

  if (!document) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-8">
        <section className="rounded-[28px] border border-ink/10 bg-paper p-6 shadow-card">
          <p className="text-xs uppercase tracking-[0.3em] text-ink/45">Expanded Note</p>
          <h1 className="mt-2 font-display text-4xl text-ink">Loading lecture note</h1>
        </section>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(107,142,113,0.14),_transparent_42%),linear-gradient(180deg,#f6f1e8_0%,#efe7d8_100%)]">
      <ResultPage
        document={document}
        expanded
        onExport={() => {
          void exportDocument(document);
        }}
      />
    </div>
  );
};
