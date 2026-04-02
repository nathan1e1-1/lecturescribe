import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { FailureKind, InputSource, LectureDocument, ProcessingStage, ProcessingStatus } from "@lecturescribe/shared";

import type { Env } from "../config/env";

export interface JobRecord {
  id: string;
  userId: string;
  documentId: string | null;
  status: ProcessingStatus;
  stage: ProcessingStage;
  progress: number;
  error?: string;
  failureKind?: FailureKind;
  failureStage?: "transcribing" | "structuring";
  attemptCount?: number;
  canRetryFromTranscript: boolean;
  canRetryFromSource: boolean;
  sourceType: InputSource;
  sourceFileMetadata: Array<{
    fileName?: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface CloudStore {
  ensureProfile(user: { id: string; email: string }): Promise<void>;
  saveDocument(userId: string, document: LectureDocument): Promise<LectureDocument>;
  getDocument(userId: string, documentId: string): Promise<LectureDocument | null>;
  listDocuments(userId: string): Promise<LectureDocument[]>;
  renameDocument(userId: string, documentId: string, title: string): Promise<LectureDocument | null>;
  deleteDocument(userId: string, documentId: string): Promise<boolean>;
  importDocuments(userId: string, documents: LectureDocument[]): Promise<LectureDocument[]>;
  upsertJob(record: JobRecord): Promise<void>;
  getJob(userId: string, jobId: string): Promise<JobRecord | null>;
}

const normalizeDocument = (document: LectureDocument): LectureDocument => ({
  ...document,
  remoteDocumentId: document.remoteDocumentId ?? document.id,
});

export class InMemoryCloudStore implements CloudStore {
  private readonly profiles = new Map<string, { id: string; email: string }>();
  private readonly documents = new Map<string, Map<string, LectureDocument>>();
  private readonly jobs = new Map<string, Map<string, JobRecord>>();

  async ensureProfile(user: { id: string; email: string }) {
    this.profiles.set(user.id, user);
  }

  async saveDocument(userId: string, document: LectureDocument) {
    const next = normalizeDocument(document);
    const documents = this.documents.get(userId) ?? new Map<string, LectureDocument>();
    documents.set(next.id, next);
    this.documents.set(userId, documents);
    return next;
  }

  async getDocument(userId: string, documentId: string) {
    return this.documents.get(userId)?.get(documentId) ?? null;
  }

  async listDocuments(userId: string) {
    return [...(this.documents.get(userId)?.values() ?? [])].sort((left, right) =>
      right.createdAt.localeCompare(left.createdAt),
    );
  }

  async renameDocument(userId: string, documentId: string, title: string) {
    const existing = this.documents.get(userId)?.get(documentId);
    if (!existing) {
      return null;
    }

    const updated = { ...existing, title };
    await this.saveDocument(userId, updated);
    return updated;
  }

  async deleteDocument(userId: string, documentId: string) {
    return this.documents.get(userId)?.delete(documentId) ?? false;
  }

  async importDocuments(userId: string, documents: LectureDocument[]) {
    const imported: LectureDocument[] = [];
    for (const document of documents) {
      imported.push(await this.saveDocument(userId, document));
    }
    return imported;
  }

  async upsertJob(record: JobRecord) {
    const jobs = this.jobs.get(record.userId) ?? new Map<string, JobRecord>();
    jobs.set(record.id, record);
    this.jobs.set(record.userId, jobs);
  }

  async getJob(userId: string, jobId: string) {
    return this.jobs.get(userId)?.get(jobId) ?? null;
  }
}

type LectureDocumentRow = {
  id: string;
  user_id: string;
  title: string;
  topic: string;
  subtopics: LectureDocument["subtopics"];
  key_terms: LectureDocument["keyTerms"];
  summary: string;
  learning_objectives: LectureDocument["learningObjectives"];
  source_type: LectureDocument["sourceType"];
  file_count: number | null;
  duration_seconds: number;
  raw_transcript: string | null;
  status: LectureDocument["status"];
  created_at: string;
  updated_at: string;
};

const toDocumentRow = (userId: string, document: LectureDocument): LectureDocumentRow => ({
  id: document.id,
  user_id: userId,
  title: document.title,
  topic: document.topic,
  subtopics: document.subtopics,
  key_terms: document.keyTerms,
  summary: document.summary,
  learning_objectives: document.learningObjectives,
  source_type: document.sourceType,
  file_count: document.fileCount ?? null,
  duration_seconds: document.durationSeconds,
  raw_transcript: document.rawTranscript ?? null,
  status: document.status,
  created_at: document.createdAt,
  updated_at: new Date().toISOString(),
});

const fromDocumentRow = (row: LectureDocumentRow): LectureDocument =>
  normalizeDocument({
    id: row.id,
    remoteDocumentId: row.id,
    title: row.title,
    topic: row.topic,
    subtopics: row.subtopics,
    keyTerms: row.key_terms,
    summary: row.summary,
    learningObjectives: row.learning_objectives,
    sourceType: row.source_type,
    fileCount: row.file_count ?? undefined,
    durationSeconds: row.duration_seconds,
    rawTranscript: row.raw_transcript ?? undefined,
    status: row.status,
    createdAt: row.created_at,
  });

export class SupabaseCloudStore implements CloudStore {
  private readonly client: SupabaseClient;

  constructor(env: Env) {
    this.client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async ensureProfile(user: { id: string; email: string }) {
    const { error } = await this.client.from("profiles").upsert(
      {
        id: user.id,
        email: user.email,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    );

    if (error) {
      throw new Error(`Unable to ensure user profile: ${error.message}`);
    }
  }

  async saveDocument(userId: string, document: LectureDocument) {
    const row = toDocumentRow(userId, document);
    const { data, error } = await this.client
      .from("lecture_documents")
      .upsert(row, { onConflict: "id" })
      .select()
      .single<LectureDocumentRow>();

    if (error || !data) {
      throw new Error(`Unable to save lecture document: ${error?.message ?? "unknown error"}`);
    }

    return fromDocumentRow(data);
  }

  async getDocument(userId: string, documentId: string) {
    const { data, error } = await this.client
      .from("lecture_documents")
      .select("*")
      .eq("user_id", userId)
      .eq("id", documentId)
      .maybeSingle<LectureDocumentRow>();

    if (error) {
      throw new Error(`Unable to load lecture document: ${error.message}`);
    }

    return data ? fromDocumentRow(data) : null;
  }

  async listDocuments(userId: string) {
    const { data, error } = await this.client
      .from("lecture_documents")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .returns<LectureDocumentRow[]>();

    if (error) {
      throw new Error(`Unable to list lecture documents: ${error.message}`);
    }

    return (data ?? []).map(fromDocumentRow);
  }

  async renameDocument(userId: string, documentId: string, title: string) {
    const { data, error } = await this.client
      .from("lecture_documents")
      .update({ title, updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("id", documentId)
      .select("*")
      .maybeSingle<LectureDocumentRow>();

    if (error) {
      throw new Error(`Unable to rename lecture document: ${error.message}`);
    }

    return data ? fromDocumentRow(data) : null;
  }

  async deleteDocument(userId: string, documentId: string) {
    const { error, count } = await this.client
      .from("lecture_documents")
      .delete({ count: "exact" })
      .eq("user_id", userId)
      .eq("id", documentId);

    if (error) {
      throw new Error(`Unable to delete lecture document: ${error.message}`);
    }

    return Boolean(count);
  }

  async importDocuments(userId: string, documents: LectureDocument[]) {
    const rows = documents.map((document) => toDocumentRow(userId, document));
    const { data, error } = await this.client
      .from("lecture_documents")
      .upsert(rows, { onConflict: "id" })
      .select()
      .returns<LectureDocumentRow[]>();

    if (error) {
      throw new Error(`Unable to import lecture documents: ${error.message}`);
    }

    return (data ?? []).map(fromDocumentRow);
  }

  async upsertJob(record: JobRecord) {
    const { error } = await this.client.from("processing_jobs").upsert(
      {
        id: record.id,
        user_id: record.userId,
        document_id: record.documentId,
        status: record.status,
        stage: record.stage,
        progress: record.progress,
        error: record.error ?? null,
        failure_kind: record.failureKind ?? null,
        failure_stage: record.failureStage ?? null,
        attempt_count: record.attemptCount ?? null,
        can_retry_from_transcript: record.canRetryFromTranscript,
        can_retry_from_source: record.canRetryFromSource,
        source_type: record.sourceType,
        source_file_metadata: record.sourceFileMetadata,
        created_at: record.createdAt,
        updated_at: record.updatedAt,
      },
      { onConflict: "id" },
    );

    if (error) {
      throw new Error(`Unable to persist processing job: ${error.message}`);
    }
  }

  async getJob(userId: string, jobId: string) {
    const { data, error } = await this.client
      .from("processing_jobs")
      .select("*")
      .eq("user_id", userId)
      .eq("id", jobId)
      .maybeSingle<{
        id: string;
        user_id: string;
        document_id: string | null;
        status: ProcessingStatus;
        stage: ProcessingStage;
        progress: number;
        error: string | null;
        failure_kind: FailureKind | null;
        failure_stage: "transcribing" | "structuring" | null;
        attempt_count: number | null;
        can_retry_from_transcript: boolean;
        can_retry_from_source: boolean;
        source_type: InputSource;
        source_file_metadata: Array<{ fileName?: string }>;
        created_at: string;
        updated_at: string;
      }>();

    if (error) {
      throw new Error(`Unable to load processing job: ${error.message}`);
    }

    if (!data) {
      return null;
    }

    return {
      id: data.id,
      userId: data.user_id,
      documentId: data.document_id,
      status: data.status,
      stage: data.stage,
      progress: data.progress,
      error: data.error ?? undefined,
      failureKind: data.failure_kind ?? undefined,
      failureStage: data.failure_stage ?? undefined,
      attemptCount: data.attempt_count ?? undefined,
      canRetryFromTranscript: data.can_retry_from_transcript,
      canRetryFromSource: data.can_retry_from_source,
      sourceType: data.source_type,
      sourceFileMetadata: data.source_file_metadata ?? [],
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    };
  }
}
