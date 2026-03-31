import type { PopupSession } from "@lecturescribe/shared";

const SESSION_KEY = "lecturescribe.session";

export const saveSessionSnapshot = async (session: PopupSession) => {
  await chrome.storage.local.set({ [SESSION_KEY]: session });
};

export const loadSessionSnapshot = async (): Promise<PopupSession | null> => {
  const result = await chrome.storage.local.get(SESSION_KEY);
  return (result[SESSION_KEY] as PopupSession | undefined) ?? null;
};

export const clearSessionSnapshot = async () => {
  await chrome.storage.local.remove(SESSION_KEY);
};

