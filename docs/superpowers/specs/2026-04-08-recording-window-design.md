# LectureScribe Recording Window Design

Date: 2026-04-08
Status: Approved for spec review

## Summary

LectureScribe should remain side-panel-first for authentication, upload, processing, history, and note viewing. The only behavior moving out of the side panel is live microphone recording.

The recording flow should open a dedicated extension popup window from the side panel. That window will own microphone permission, active recording, pause/resume, stop, and short completion messaging. After stop, it will hand the finalized audio into the existing authenticated processing pipeline so the side panel can continue showing processing state, results, retry, export, and cloud-backed history.

This change is intentionally narrow. It fixes the unstable side-panel `getUserMedia()` behavior without redesigning upload, auth, or document handling.

## Goals

- Keep the main LectureScribe experience in the side panel.
- Make live recording reliable by moving it to a more stable extension surface.
- Keep recording inside the extension product instead of opening a full browser tab.
- Preserve the existing authenticated processing and cloud-save pipeline after recording stops.
- Ensure minimizing the browser does not interrupt an active recording session.

## Non-Goals

- Persist recording across browser restart or browser quit.
- Continue recording after the dedicated recording window is closed.
- Reintroduce offscreen/background-owned live recording for this update.
- Redesign upload, history, auth, or result viewing.

## Recommended Approach

Use a dedicated extension popup window as the live recording surface.

Alternatives considered:

1. Extension popup window, recommended.
   Keeps recording inside the extension, gives `getUserMedia()` a durable visible surface, and is less disruptive than opening a full tab.

2. Extension tab.
   Likely reliable, but feels heavier and less discrete than needed.

3. Keep recording in the side panel with hidden helpers.
   Smallest surface change, but repeats the fragile permission path that is already failing in practice.

The popup-window approach gives the cleanest trade-off between reliability and user experience.

## Product Shape

### Side panel responsibilities

The side panel remains the primary product surface and continues to own:

- authentication and session handling
- Home
- Upload Audio
- processing and reconnecting states
- History
- inline note preview
- expand-to-tab reading

### Recording window responsibilities

The dedicated recording window owns only the live microphone flow:

- microphone permission request
- recording home state
- active timer
- pause
- resume
- stop
- recording-specific errors
- short completion state after successful handoff

The recording window is a focused sub-surface, not a second full application shell.

## User Flow

1. The user opens LectureScribe in the side panel and clicks `Record Lecture`.
2. The extension opens a dedicated extension popup window for recording.
3. The recording window starts on a small recording-home screen with a `Start Recording` action.
4. Microphone permission is requested from that window.
5. If permission is granted, the window switches into the active recording UI with timer, pause, resume, and stop.
6. When the user stops recording:
   - the audio blob is finalized
   - the recording is saved locally with session metadata
   - the existing authenticated processing pipeline is started
7. The recording window shows a short completion state indicating that processing continues in LectureScribe.
8. The side panel becomes the canonical place to watch processing, view results, retry, export, and access history.

## State Ownership

### Side panel state

The side panel continues to own:

- auth session
- cloud library state
- processing job polling
- reconnecting behavior
- result and fallback UI
- document selection/history state

### Recording window state

The recording window owns:

- local `MediaStream`
- local `MediaRecorder`
- local timer state
- pause/resume transitions
- permission and recording errors

### Handoff contract

When recording stops, the recording window persists a finalized local recording payload with:

- `sessionId`
- `mimeType`
- `blob`
- `durationSeconds`
- `createdAt`

After persistence, it triggers the existing authenticated processing flow that already uploads recordings and tracks the job state.

The side panel does not need to own the active `MediaRecorder`; it only needs the finalized recording payload and resulting processing session.

## Error Handling

### Permission denied

- Stay in the recording window.
- Show a clear microphone-permission error.
- Do not silently return to the side panel Home screen.

### Recording fails mid-session

- Stay in the recording window.
- Show a clear recording error with a retry path.
- Do not pretend recording continued.

### User closes the recording window while recording

- Treat the recording as canceled unless a valid blob was already finalized.
- Clear any in-progress recording-only state.
- Do not leave the side panel in a fake recording state.

### Upload or processing fails after handoff

- The recording window is no longer the source of truth after handoff.
- The side panel shows the existing authenticated upload/processing/retry/fallback behavior.

## Minimize Behavior

Minimizing the browser or the recording window should not interrupt an active recording session as long as the recording window remains open.

Explicit behavior requirements:

- minimized browser: recording should continue
- backgrounded browser: recording should continue
- closed recording window: recording ends or cancels
- browser quit/restart: recording does not survive

This minimize behavior is important enough to be part of the acceptance criteria, not an implied side effect.

## UI Shape

### Side panel

The side panel keeps the existing `Record Lecture` card, but its action changes from direct recording start to launching the dedicated recording window.

### Recording window screens

The recording window should have three simple states:

1. Recording home
   Explains that recording will happen in this window and provides `Start Recording`.

2. Active recording
   Shows:
   - elapsed time
   - pause/resume
   - stop
   - recording warnings such as duration threshold when applicable

3. Completion state
   Shows a short message such as “Processing in LectureScribe” after handoff succeeds.
   This state exists briefly so the handoff feels intentional and gives a place to surface immediate post-stop errors.

## Architecture Notes

- Keep the side panel as the main authenticated app shell.
- Add a dedicated extension entry point for the recording window.
- Reuse existing local recording persistence rather than inventing a second storage format.
- Reuse the existing authenticated upload and job polling path after stop.
- Avoid reintroducing background/offscreen ownership for live capture in this update.

## Testing Plan

### Manual acceptance

- From the side panel, click `Record Lecture` and confirm the dedicated recording window opens.
- Click `Start Recording` and confirm the microphone permission prompt appears from that window.
- Confirm active recording UI appears with a running timer.
- Minimize the browser during recording, restore it, and confirm recording continues.
- Pause and resume successfully.
- Stop recording and confirm the short completion state appears.
- Confirm the side panel automatically moves into uploading/processing.
- Confirm the resulting structured note is saved and appears in cloud-backed history.
- Deny microphone permission and confirm the recording window stays open with a visible error instead of bouncing back to Home.

### Regression checks

- Upload flow remains side-panel-only and unchanged.
- Auth flow remains side-panel-only and unchanged.
- Processing, retry, export, and cloud history continue to work after recorded-audio handoff.

## Risks

- Extension popup-window behavior can still vary by platform, so the minimize behavior must be tested directly in Chrome.
- Passing the finalized recording from the recording window into the existing processing flow needs a clean contract so the side panel does not get stuck waiting for a recording session it no longer owns.
- The current side-panel code assumes active recording lives in `MainApp`, so the implementation will need to split recording concerns without regressing upload or processing state.

## Rollout

Ship this as the next focused extension update after the auth/cloud work. Do not bundle unrelated upload, auth, or schema changes with it. The success condition is a stable recording flow that no longer collapses back to Home and that feeds directly into the existing authenticated processing pipeline.
