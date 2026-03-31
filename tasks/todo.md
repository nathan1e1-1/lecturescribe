# Task Plan

## LectureScribe V1 Chrome Extension MVP

- [x] Define the task and confirm the approved implementation plan
- [x] Scaffold the monorepo workspace, shared TypeScript config, and package scripts
- [x] Implement the extension shell, popup screens, and calm academic UI system
- [x] Implement MV3 background/offscreen recording flow and popup state rehydration
- [x] Implement local persistence with `chrome.storage.local` and IndexedDB helpers
- [x] Implement the Node API, in-process job pipeline, schema validation, and `.docx` export
- [x] Connect the extension to the API for upload, polling, retry, result storage, and export
- [x] Add targeted tests for schema validation and core server behaviors
- [x] Run verification commands and capture the results below

## Progress Notes

- Approved scope: extension-first MVP with a small backend, microphone input only, local-first history, future seams for audio upload and Obsidian export.

## Review

- Outcome: Implemented a fresh LectureScribe monorepo with a Vite/React/CRXJS Chrome extension, a small Express/OpenAI backend, shared Zod-backed contracts, local-first extension persistence, retryable transcript fallback handling, and `.docx` export.
- Verification: `npm test` passed with 5/5 tests. `npm run typecheck` passed for `shared`, `server`, and `extension`. `npm run build` passed and produced `server/dist` plus `extension/dist`.
- Risks or follow-ups: The extension is wired for `http://localhost:3001` by default and still needs real OpenAI credentials plus a manual Chrome load-test for microphone permissions, offscreen behavior, and the full end-to-end recording flow.

## LectureScribe V2 Side Panel + Multi-File Upload

- [x] Define the V2 scope and lock the side-panel-first design
- [x] Convert the popup into a side-panel launcher and add side panel entrypoints
- [x] Move the main app flow into the side panel and keep inline preview there
- [x] Add multi-file upload queue, remove/reorder controls, and process action
- [x] Extend the API and server job pipeline for ordered multi-file upload jobs
- [x] Add expanded note reading in a dedicated extension tab
- [x] Add development-only helpers/diagnostics for recording and upload state
- [x] Add or update tests for combined upload processing and document metadata
- [x] Run verification commands and capture the results below

## V2 Progress Notes

- Approved scope: side panel is the primary experience, popup is only a launcher, upload supports multiple files that are combined into one structured note in displayed order.

## V2 Review

- Outcome: Shifted LectureScribe into a side-panel-first extension, reduced the popup to a launcher, added inline preview plus expand-to-tab reading, and implemented ordered multi-file upload that produces one combined structured note. The server now accepts multiple upload files, transcribes them in request order, concatenates the transcript in that same order, and returns one document with upload metadata.
- Verification: `npm run build -w shared` passed. `npm run test -w server` passed with 8/8 tests, including the new multi-file job and router upload coverage. `npm run typecheck` passed across `shared`, `server`, and `extension`. `npm run build` passed and produced the updated extension bundle with popup and side-panel entrypoints.
- Risks or follow-ups: Manual Chrome verification is still required for real microphone capture in the side panel, multi-file upload against a live backend/OpenAI key, popup-to-side-panel opening behavior, and expand-to-tab reading inside Chrome itself.

## Side Panel Bugfix: Home + Structured Notes

- [x] Reproduce and trace the blank side-panel shell after opening Home
- [x] Fix stale selected-note/session handling so the app returns to Home when a saved note is missing
- [x] Tighten result handoff so completed or fallback notes are set in view immediately after processing
- [x] Re-run verification commands and capture the results below

## Side Panel Bugfix Review

- Outcome: Fixed the side panel getting stranded on the workspace shell when a stale result document ID was present without a locally stored note, and made completed/fallback notes populate the result view immediately after processing.
- Verification: `npm run test -w server` passed with 8/8 tests. `npm run typecheck` passed. `npm run build` passed.
- Risks or follow-ups: A real Chrome/manual check is still needed to confirm the Home screen renders after reload with stale state and that live upload/recording transitions into the structured-note preview with a working backend and valid audio.

## Structured Notes + Progress Fixes

- [x] Trace why successful transcript generation still falls back instead of producing structured notes
- [x] Fix the server-side structured-note validation to match the shape requested from the model
- [x] Preserve processing-stage timing so progress does not visually restart after tab switches
- [x] Re-run verification commands and capture the results below

## Structured Notes + Progress Review

- Outcome: Fixed a schema mismatch that could reject valid model output and force transcript-only fallback, and persisted processing-stage timing so the progress indicator no longer resets when leaving History and returning Home.
- Verification: `npm run test -w server` passed with 9/9 tests. `npm run typecheck` passed. `npm run build` passed.
- Risks or follow-ups: A real browser run with valid audio and a live OpenAI key is still required to confirm the structured-note output quality on actual lecture content and to observe real processing times for longer uploads.
