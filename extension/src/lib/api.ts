import {
  authCredentialsSchema,
  authUserEnvelopeSchema,
  authSessionEnvelopeSchema,
  authStatusSchema,
  importLocalDocumentsSchema,
  jobResponseSchema,
  jobStatusResponseSchema,
  refreshSessionSchema,
  resetPasswordSchema,
  setPasswordSchema,
  type AuthSession,
  type InputSource,
  type LectureDocument,
  updateDocumentTitleSchema,
} from "@lecturescribe/shared";

import { clearAuthSession, loadAuthSession, saveAuthSession } from "./storage";
import {
  clearGoogleOAuthState,
  linkGoogleIdentity as startGoogleLink,
  signInWithGoogle as startGoogleSignIn,
} from "./supabase-auth";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3001";

export type ApiErrorKind =
  | "network_unavailable"
  | "job_not_found"
  | "retry_not_found"
  | "retry_unavailable"
  | "unauthorized"
  | "server_error";

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;

  constructor(kind: ApiErrorKind, message: string, status?: number) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
  }
}

const parseErrorMessage = async (response: Response, fallbackMessage: string) => {
  try {
    const payload = (await response.json()) as { error?: string };
    return payload.error ?? fallbackMessage;
  } catch {
    return fallbackMessage;
  }
};

const parseAuthSession = async (response: Response) => {
  const payload = authSessionEnvelopeSchema.parse(await response.json());
  await saveAuthSession(payload.session);
  return payload.session;
};

const parseAuthUser = async (response: Response) => {
  const payload = authUserEnvelopeSchema.parse(await response.json());
  return payload.user;
};

const request = async (path: string, init?: RequestInit) => {
  try {
    return await fetch(`${API_BASE_URL}${path}`, init);
  } catch (error) {
    throw new ApiError(
      "network_unavailable",
      error instanceof Error
        ? `LectureScribe could not reach the backend: ${error.message}`
        : "LectureScribe could not reach the backend.",
    );
  }
};

const requestAccountUser = async (accessToken: string) => {
  const response = await request("/api/auth/me", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new ApiError(
      response.status === 401 ? "unauthorized" : "server_error",
      await parseErrorMessage(response, "Unable to load your account."),
      response.status,
    );
  }

  return parseAuthUser(response);
};

const tryRefreshAccountUser = async (session: AuthSession) => {
  try {
    const user = await requestAccountUser(session.accessToken);
    const nextSession = { ...session, user };
    await saveAuthSession(nextSession);
    return nextSession;
  } catch (error) {
    if (
      error instanceof ApiError &&
      (error.kind === "network_unavailable" || error.kind === "server_error")
    ) {
      return session;
    }

    throw error;
  }
};

const refreshStoredSession = async (current: AuthSession) => {
  const response = await request("/api/auth/refresh", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(refreshSessionSchema.parse({ refreshToken: current.refreshToken })),
  });

  if (!response.ok) {
    await clearAuthSession();
    throw new ApiError(
      "unauthorized",
      await parseErrorMessage(response, "Your session has expired. Please sign in again."),
      response.status,
    );
  }

  return parseAuthSession(response);
};

const ensureValidSession = async () => {
  const session = await loadAuthSession();
  if (!session) {
    throw new ApiError("unauthorized", "Sign in to continue.");
  }

  const expiresAt = new Date(session.expiresAt).getTime();
  if (Number.isNaN(expiresAt) || expiresAt <= Date.now() + 30_000) {
    return refreshStoredSession(session);
  }

  return session;
};

const authorizedFetch = async (path: string, init?: RequestInit, retryOnUnauthorized = true) => {
  const session = await ensureValidSession();
  const response = await request(path, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      Authorization: `Bearer ${session.accessToken}`,
    },
  });

  if (response.status === 401 && retryOnUnauthorized) {
    const refreshed = await refreshStoredSession(session);
    return request(path, {
      ...init,
      headers: {
        ...(init?.headers ?? {}),
        Authorization: `Bearer ${refreshed.accessToken}`,
      },
    });
  }

  return response;
};

export const signUp = async (input: { email: string; password: string }) => {
  const response = await request("/api/auth/sign-up", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(authCredentialsSchema.parse(input)),
  });

  if (!response.ok) {
    throw new ApiError(
      response.status === 429 ? "server_error" : "server_error",
      await parseErrorMessage(response, "Unable to sign up."),
      response.status,
    );
  }

  return authStatusSchema.parse(await response.json());
};

export const signIn = async (input: { email: string; password: string }) => {
  const response = await request("/api/auth/sign-in", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(authCredentialsSchema.parse(input)),
  });

  if (!response.ok) {
    throw new ApiError(
      response.status === 401 || response.status === 403 ? "unauthorized" : "server_error",
      await parseErrorMessage(response, "Unable to sign in."),
      response.status,
    );
  }

  return parseAuthSession(response);
};

export const signInWithGoogle = async () => {
  const session = await startGoogleSignIn();
  await saveAuthSession(session);
  return tryRefreshAccountUser(session);
};

export const resetPassword = async (email: string) => {
  const response = await request("/api/auth/reset-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(resetPasswordSchema.parse({ email })),
  });

  if (!response.ok) {
    throw new ApiError(
      "server_error",
      await parseErrorMessage(response, "Unable to reset password."),
      response.status,
    );
  }

  return authStatusSchema.parse(await response.json());
};

export const signOut = async () => {
  const session = await loadAuthSession();
  const response = await request("/api/auth/sign-out", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(session ? { Authorization: `Bearer ${session.accessToken}` } : {}),
    },
    body: JSON.stringify({ refreshToken: session?.refreshToken }),
  });

  await clearAuthSession();
  await clearGoogleOAuthState();

  if (response.status === 401) {
    return { ok: true, message: "Signed out." } as const;
  }

  if (!response.ok) {
    throw new ApiError(
      "server_error",
      await parseErrorMessage(response, "Unable to sign out."),
      response.status,
    );
  }

  return authStatusSchema.parse(await response.json());
};

export const fetchAuthUser = async () => {
  const session = await ensureValidSession();
  return tryRefreshAccountUser(session);
};

export const setPassword = async (password: string) => {
  const response = await authorizedFetch("/api/auth/set-password", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(setPasswordSchema.parse({ password })),
  });

  if (!response.ok) {
    throw new ApiError(
      response.status === 401 ? "unauthorized" : "server_error",
      await parseErrorMessage(response, "Unable to add password sign-in."),
      response.status,
    );
  }

  const user = await parseAuthUser(response);
  const session = await loadAuthSession();
  if (session) {
    await saveAuthSession({ ...session, user });
  }
  return user;
};

export const linkGoogle = async (currentSession: AuthSession) => {
  const session = await startGoogleLink(currentSession);
  await saveAuthSession(session);
  return tryRefreshAccountUser(session);
};

export const fetchDocuments = async () => {
  const response = await authorizedFetch("/api/documents");

  if (!response.ok) {
    if (response.status === 401) {
      throw new ApiError(
        "unauthorized",
        await parseErrorMessage(response, "Sign in to continue."),
        response.status,
      );
    }

    throw new ApiError(
      "server_error",
      await parseErrorMessage(response, "Unable to load your lecture history."),
      response.status,
    );
  }

  const payload = (await response.json()) as { documents: LectureDocument[] };
  return payload.documents;
};

export const importLocalNotes = async (documents: LectureDocument[]) => {
  const response = await authorizedFetch("/api/auth/import-local-notes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(importLocalDocumentsSchema.parse({ documents })),
  });

  if (!response.ok) {
    throw new ApiError(
      response.status === 401 ? "unauthorized" : "server_error",
      await parseErrorMessage(response, "Unable to import your local lecture notes."),
      response.status,
    );
  }

  const payload = (await response.json()) as { documents: LectureDocument[] };
  return payload.documents;
};

export const renameDocument = async (documentId: string, title: string) => {
  const response = await authorizedFetch(`/api/documents/${documentId}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(updateDocumentTitleSchema.parse({ title })),
  });

  if (!response.ok) {
    throw new ApiError(
      response.status === 401 ? "unauthorized" : "server_error",
      await parseErrorMessage(response, "Unable to rename this lecture."),
      response.status,
    );
  }

  const payload = (await response.json()) as { document: LectureDocument };
  return payload.document;
};

export const deleteDocumentFromServer = async (documentId: string) => {
  const response = await authorizedFetch(`/api/documents/${documentId}`, {
    method: "DELETE",
  });

  if (!response.ok && response.status !== 204) {
    throw new ApiError(
      response.status === 401 ? "unauthorized" : "server_error",
      await parseErrorMessage(response, "Unable to delete this lecture."),
      response.status,
    );
  }
};

export const createJob = async (input: {
  sourceType: InputSource;
  durationSeconds: number;
  blob?: Blob;
  audioFiles?: Array<{
    blob: Blob;
    name: string;
  }>;
}) => {
  const formData = new FormData();
  const audioFiles =
    input.audioFiles ??
    (input.blob ? [{ blob: input.blob, name: "lecture.webm" }] : []);

  if (audioFiles.length === 0) {
    throw new Error("No audio files were provided.");
  }

  for (const audioFile of audioFiles) {
    formData.append("audio", audioFile.blob, audioFile.name);
  }
  formData.append("sourceType", input.sourceType);
  formData.append("durationSeconds", `${input.durationSeconds}`);

  const response = await authorizedFetch("/api/jobs", {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    const kind = response.status === 401 ? "unauthorized" : "server_error";
    throw new ApiError(kind, await parseErrorMessage(response, "Upload failed"), response.status);
  }

  return jobResponseSchema.parse(await response.json());
};

export const getJobStatus = async (jobId: string) => {
  const response = await authorizedFetch(`/api/jobs/${jobId}`);

  if (!response.ok) {
    if (response.status === 401) {
      throw new ApiError(
        "unauthorized",
        await parseErrorMessage(response, "Sign in to continue."),
        response.status,
      );
    }

    if (response.status === 404) {
      throw new ApiError(
        "job_not_found",
        await parseErrorMessage(response, "Processing job not found"),
        response.status,
      );
    }

    throw new ApiError(
      "server_error",
      await parseErrorMessage(response, "Unable to fetch processing status"),
      response.status,
    );
  }
  return jobStatusResponseSchema.parse(await response.json());
};

export const retryStructuring = async (jobId: string) => {
  const response = await authorizedFetch(`/api/jobs/${jobId}/retry-structure`, {
    method: "POST",
  });

  if (!response.ok) {
    if (response.status === 401) {
      throw new ApiError(
        "unauthorized",
        await parseErrorMessage(response, "Sign in to continue."),
        response.status,
      );
    }

    if (response.status === 404) {
      throw new ApiError(
        "retry_not_found",
        await parseErrorMessage(response, "Unable to retry note generation"),
        response.status,
      );
    }

    if (response.status === 409) {
      throw new ApiError(
        "retry_unavailable",
        await parseErrorMessage(response, "This lecture can no longer be retried."),
        response.status,
      );
    }

    throw new ApiError(
      "server_error",
      await parseErrorMessage(response, "Unable to retry note generation"),
      response.status,
    );
  }
  return jobStatusResponseSchema.parse(await response.json());
};

export const downloadDocx = async (document: LectureDocument) => {
  if (!document.remoteDocumentId) {
    throw new Error("This note cannot be exported because its server copy is unavailable.");
  }

  const response = await authorizedFetch(`/api/documents/${document.remoteDocumentId}/export/docx`);

  if (!response.ok) {
    throw new ApiError(
      response.status === 401 ? "unauthorized" : "server_error",
      await parseErrorMessage(response, "Unable to export this lecture"),
      response.status,
    );
  }

  return response.blob();
};
