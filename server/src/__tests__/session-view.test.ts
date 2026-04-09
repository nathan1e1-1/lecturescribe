import { describe, expect, it } from "vitest";

import {
  getRecorderBanner,
  getVisiblePage,
  type PopupSession,
} from "@lecturescribe/shared";

type TestSession = PopupSession & {
  recorderWindowId?: number;
};

const createSession = (overrides: Partial<TestSession>): TestSession => ({
  sessionId: "session-1",
  status: "idle",
  sourceType: "microphone",
  startedAt: null,
  elapsedSeconds: 0,
  maxDurationSeconds: 1800,
  warningAtSeconds: 1500,
  warningIssued: false,
  ...overrides,
});

describe("session-view", () => {
  it("keeps recorder-owned live states on the side-panel home view", () => {
    expect(getVisiblePage(createSession({ status: "requestingPermission" }), "home", null)).toBe(
      "home",
    );
    expect(
      getVisiblePage(
        createSession({ status: "recording", recorderWindowId: 42, startedAt: "2026-04-08T12:00:00.000Z" }),
        "home",
        null,
      ),
    ).toBe("home");
    expect(getVisiblePage(createSession({ status: "paused", recorderWindowId: 42 }), "home", null)).toBe(
      "home",
    );
  });

  it("still routes processing and result states to their existing views", () => {
    expect(getVisiblePage(createSession({ status: "uploading" }), "home", null)).toBe("processing");
    expect(
      getVisiblePage(createSession({ status: "ready", documentId: "doc-1" }), "home", "doc-1"),
    ).toBe("result");
    expect(getVisiblePage(createSession({ status: "idle" }), "history", null)).toBe("history");
  });

  it("returns recorder banner content only for recorder-owned live states", () => {
    expect(getRecorderBanner(createSession({ status: "idle" }))).toBeNull();
    expect(getRecorderBanner(createSession({ status: "recording" }))).toBeNull();

    expect(
      getRecorderBanner(
        createSession({
          status: "recording",
          recorderWindowId: 42,
          startedAt: "2026-04-08T12:00:00.000Z",
        }),
      ),
    ).toEqual({
      message: "LectureScribe is recording in a dedicated window.",
      actionLabel: "Focus Recorder",
      recorderWindowId: 42,
    });
  });
});
