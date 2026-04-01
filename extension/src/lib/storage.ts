import type { AppSession } from "../types/session";

const SESSION_KEY = "lecturescribe.session";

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
