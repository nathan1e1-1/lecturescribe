import { useState } from "react";

export const App = () => {
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const openSidePanel = async () => {
    setErrorMessage(null);
    setStatusMessage("Opening side panel...");

    try {
      const currentWindow = await chrome.windows.getCurrent();
      if (currentWindow.id === undefined) {
        throw new Error("Chrome window was unavailable.");
      }
      await chrome.sidePanel.setOptions({
        enabled: true,
        path: "src/sidepanel/index.html",
      });
      await chrome.sidePanel.open({
        windowId: currentWindow.id,
      });
      setStatusMessage("LectureScribe is ready in the side panel.");
      window.close();
    } catch (error) {
      setStatusMessage(null);
      setErrorMessage(
        error instanceof Error
          ? `LectureScribe could not open the side panel: ${error.message}`
          : "LectureScribe could not open the side panel.",
      );
    }
  };

  return (
    <div className="min-h-[420px] bg-[radial-gradient(circle_at_top,_rgba(107,142,113,0.14),_transparent_42%),linear-gradient(180deg,#f6f1e8_0%,#efe7d8_100%)] p-4">
      <section className="rounded-[28px] border border-ink/10 bg-paper p-5 shadow-card">
        <p className="text-xs uppercase tracking-[0.3em] text-ink/45">LectureScribe</p>
        <h1 className="mt-2 font-display text-4xl leading-tight text-ink">
          Open the side panel to record, upload, and review notes.
        </h1>
        <p className="mt-3 text-sm leading-6 text-ink/70">
          The side panel is now the main workspace. Use it for recording, multi-file upload, local
          history, inline preview, and expand-to-read.
        </p>
        <button
          type="button"
          onClick={() => {
            void openSidePanel();
          }}
          className="mt-8 rounded-full bg-pine px-5 py-3 text-sm font-medium text-paper"
        >
          Open LectureScribe
        </button>
        {statusMessage && <p className="mt-4 text-sm text-pine">{statusMessage}</p>}
        {errorMessage && <p className="mt-4 text-sm text-rust">{errorMessage}</p>}
      </section>
    </div>
  );
};
