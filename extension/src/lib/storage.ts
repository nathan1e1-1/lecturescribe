import { parseStoredAuthSession, type AuthSession } from "@lecturescribe/shared";

import type { AppSession } from "../types/session";

export const SESSION_KEY = "lecturescribe.session";
export const AUTH_SESSION_KEY = "lecturescribe.authSession";
const IMPORTED_USERS_KEY = "lecturescribe.importedUsers";

export const saveSessionSnapshot = async (session: AppSession) => {
  await chrome.storage.local.set({ [SESSION_KEY]: session });
};

export const loadSessionSnapshot = async (): Promise<AppSession | null> => {
  const result = await chrome.storage.local.get(SESSION_KEY);
  return (result[SESSION_KEY] as AppSession | undefined) ?? null;
};

export const clearSessionSnapshot = async () => {
  await chrome.storage.local.remove(SESSION_KEY);
};

export const onSessionSnapshotChange = (listener: (session: AppSession | null) => void) => {
  const wrapped = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== "local" || !(SESSION_KEY in changes)) {
      return;
    }

    listener((changes[SESSION_KEY]?.newValue as AppSession | undefined) ?? null);
  };

  chrome.storage.onChanged.addListener(wrapped);
  return () => {
    chrome.storage.onChanged.removeListener(wrapped);
  };
};

export const saveAuthSession = async (session: AuthSession) => {
  await chrome.storage.local.set({ [AUTH_SESSION_KEY]: session });
};

export const loadAuthSession = async (): Promise<AuthSession | null> => {
  const result = await chrome.storage.local.get(AUTH_SESSION_KEY);
  const parsed = parseStoredAuthSession(result[AUTH_SESSION_KEY]);
  if (parsed) {
    return parsed;
  }

  if (result[AUTH_SESSION_KEY] !== undefined) {
    await chrome.storage.local.remove(AUTH_SESSION_KEY);
  }

  return null;
};

export const clearAuthSession = async () => {
  await chrome.storage.local.remove(AUTH_SESSION_KEY);
};

const loadImportedUsers = async (): Promise<string[]> => {
  const result = await chrome.storage.local.get(IMPORTED_USERS_KEY);
  return (result[IMPORTED_USERS_KEY] as string[] | undefined) ?? [];
};

export const hasImportedLocalNotes = async (userId: string) => {
  const importedUsers = await loadImportedUsers();
  return importedUsers.includes(userId);
};

export const markLocalNotesImported = async (userId: string) => {
  const importedUsers = await loadImportedUsers();
  if (importedUsers.includes(userId)) {
    return;
  }

  await chrome.storage.local.set({
    [IMPORTED_USERS_KEY]: [...importedUsers, userId],
  });
};
