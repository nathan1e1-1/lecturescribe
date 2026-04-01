import { access, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { LectureDocument, TranscriptFallback } from "@lecturescribe/shared";

const ensureDir = async (path: string) => {
  await mkdir(path, { recursive: true });
};

export class FileStore {
  readonly rootDir: string;
  readonly uploadDir: string;
  readonly documentDir: string;
  readonly transcriptDir: string;
  readonly jobDir: string;

  constructor(rootDir: string) {
    this.rootDir = rootDir;
    this.uploadDir = join(rootDir, "uploads");
    this.documentDir = join(rootDir, "documents");
    this.transcriptDir = join(rootDir, "transcripts");
    this.jobDir = join(rootDir, "jobs");
  }

  async init() {
    await Promise.all([
      ensureDir(this.rootDir),
      ensureDir(this.uploadDir),
      ensureDir(this.documentDir),
      ensureDir(this.transcriptDir),
      ensureDir(this.jobDir),
    ]);
  }

  async saveDocument(document: LectureDocument) {
    await ensureDir(this.documentDir);
    const path = join(this.documentDir, `${document.id}.json`);
    await writeFile(path, JSON.stringify(document, null, 2), "utf8");
  }

  async getDocument(documentId: string): Promise<LectureDocument | null> {
    try {
      const path = join(this.documentDir, `${documentId}.json`);
      const content = await readFile(path, "utf8");
      return JSON.parse(content) as LectureDocument;
    } catch {
      return null;
    }
  }

  async saveTranscriptFallback(fallback: TranscriptFallback) {
    await ensureDir(this.transcriptDir);
    const path = join(this.transcriptDir, `${fallback.jobId}.json`);
    await writeFile(path, JSON.stringify(fallback, null, 2), "utf8");
  }

  async getTranscriptFallback(jobId: string): Promise<TranscriptFallback | null> {
    try {
      const path = join(this.transcriptDir, `${jobId}.json`);
      const content = await readFile(path, "utf8");
      return JSON.parse(content) as TranscriptFallback;
    } catch {
      return null;
    }
  }

  async deleteTranscriptFallback(jobId: string) {
    const path = join(this.transcriptDir, `${jobId}.json`);
    await rm(path, { force: true });
  }

  async saveJobSnapshot<JobSnapshot>(jobId: string, snapshot: JobSnapshot) {
    await ensureDir(this.jobDir);
    const path = join(this.jobDir, `${jobId}.json`);
    await writeFile(path, JSON.stringify(snapshot, null, 2), "utf8");
  }

  async getJobSnapshot<JobSnapshot>(jobId: string): Promise<JobSnapshot | null> {
    try {
      const path = join(this.jobDir, `${jobId}.json`);
      const content = await readFile(path, "utf8");
      return JSON.parse(content) as JobSnapshot;
    } catch {
      return null;
    }
  }

  async listJobSnapshots<JobSnapshot>() {
    await ensureDir(this.jobDir);
    const files = await readdir(this.jobDir);
    const snapshots = await Promise.all(
      files
        .filter((file) => file.endsWith(".json"))
        .map(async (file) => {
          const content = await readFile(join(this.jobDir, file), "utf8");
          return JSON.parse(content) as JobSnapshot;
        }),
    );

    return snapshots;
  }

  async purgeUpload(filePath: string, delayMs = 5 * 60 * 1000) {
    setTimeout(async () => {
      await rm(filePath, { force: true });
    }, delayMs).unref();
  }

  async pathExists(path: string) {
    try {
      await access(path);
      return true;
    } catch {
      return false;
    }
  }

  async listStoredDocuments() {
    await ensureDir(this.documentDir);
    return readdir(this.documentDir);
  }

  getUploadPath(filename: string) {
    return join(this.uploadDir, filename);
  }

  async writeArbitraryJson(relativePath: string, payload: unknown) {
    const fullPath = join(this.rootDir, relativePath);
    await ensureDir(dirname(fullPath));
    await writeFile(fullPath, JSON.stringify(payload, null, 2), "utf8");
  }
}
