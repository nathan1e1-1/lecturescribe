import type { BackgroundCommand, BackgroundPayload } from "../types/messages";

export const sendBackgroundCommand = async <T>(
  command: BackgroundPayload,
) =>
  chrome.runtime.sendMessage({
    ...command,
    target: "background",
  } as BackgroundCommand) as Promise<T>;
