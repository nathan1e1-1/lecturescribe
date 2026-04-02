import { openDB, type DBSchema } from "idb";

import type { LectureDocument, TranscriptFallback } from "@lecturescribe/shared";

interface RecordingEntry {
  sessionId: string;
  blob: Blob;
  mimeType: string;
  createdAt: string;
}

interface ExportEntry {
  documentId: string;
  fileName: string;
  exportedAt: string;
}

interface LectureScribeDb extends DBSchema {
  recordings: {
    key: string;
    value: RecordingEntry;
  };
  documents: {
    key: string;
    value: LectureDocument;
  };
  transcripts: {
    key: string;
    value: TranscriptFallback;
  };
  exports: {
    key: string;
    value: ExportEntry;
  };
}

const dbPromise = openDB<LectureScribeDb>("lecturescribe-db", 1, {
  upgrade(db) {
    db.createObjectStore("recordings", { keyPath: "sessionId" });
    db.createObjectStore("documents", { keyPath: "id" });
    db.createObjectStore("transcripts", { keyPath: "jobId" });
    db.createObjectStore("exports", { keyPath: "documentId" });
  },
});

export const saveRecording = async (entry: RecordingEntry) => {
  const db = await dbPromise;
  await db.put("recordings", entry);
};

export const getRecording = async (sessionId: string) => {
  const db = await dbPromise;
  return db.get("recordings", sessionId);
};

export const deleteRecording = async (sessionId: string) => {
  const db = await dbPromise;
  await db.delete("recordings", sessionId);
};

export const saveDocument = async (document: LectureDocument) => {
  const db = await dbPromise;
  await db.put("documents", document);
};

export const getDocument = async (id: string) => {
  const db = await dbPromise;
  return db.get("documents", id);
};

export const listDocuments = async () => {
  const db = await dbPromise;
  const documents = await db.getAll("documents");
  return documents.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
};

export const replaceDocuments = async (documents: LectureDocument[]) => {
  const db = await dbPromise;
  const transaction = db.transaction("documents", "readwrite");
  await transaction.store.clear();
  for (const document of documents) {
    await transaction.store.put(document);
  }
  await transaction.done;
};

export const clearCachedLibrary = async () => {
  const db = await dbPromise;
  const transaction = db.transaction(["documents", "transcripts", "exports"], "readwrite");
  await transaction.objectStore("documents").clear();
  await transaction.objectStore("transcripts").clear();
  await transaction.objectStore("exports").clear();
  await transaction.done;
};

export const deleteDocument = async (id: string) => {
  const db = await dbPromise;
  await db.delete("documents", id);
};

export const updateDocumentTitle = async (id: string, title: string) => {
  const db = await dbPromise;
  const document = await db.get("documents", id);
  if (!document) {
    return null;
  }
  const updated = { ...document, title };
  await db.put("documents", updated);
  return updated;
};

export const saveTranscriptFallback = async (fallback: TranscriptFallback) => {
  const db = await dbPromise;
  await db.put("transcripts", fallback);
};

export const getTranscriptFallback = async (jobId: string) => {
  const db = await dbPromise;
  return db.get("transcripts", jobId);
};

export const deleteTranscriptFallback = async (jobId: string) => {
  const db = await dbPromise;
  await db.delete("transcripts", jobId);
};

export const saveExportMetadata = async (entry: ExportEntry) => {
  const db = await dbPromise;
  await db.put("exports", entry);
};
