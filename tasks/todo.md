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
