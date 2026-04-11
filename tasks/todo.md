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

## Resilient Processing + Retry Recovery

- [x] Trace the post-transcription `404` and retry failure through persisted server state plus client polling
- [x] Persist and recover job snapshots so polling and retry survive backend restarts
- [x] Keep the side panel in a reconnecting processing state on transient polling failures instead of failing immediately
- [x] Add restart-aware tests for job lookup and retry recovery, then rerun verification

## Resilient Recovery Review

- Outcome: Job snapshots are now a durable recovery source for polling and retry, the server can recover completed or failed jobs after restart, and the side panel stays in a reconnecting processing state instead of dropping to terminal failure on the first `404` or network miss.
- Verification: `npm run test -w server` passed with 15/15 tests. `npm run typecheck` passed across `shared`, `server`, and `extension`. `npm run build` passed across the full workspace.
- Risks or follow-ups: The remaining proof is a live browser run against the local backend to confirm that an actual upload or recording recovers cleanly when the backend is briefly unavailable or restarted mid-job.

## Retry Recovery Follow-up

- [x] Reproduce the remaining `Transcript fallback not found for retry` failure from the retry path
- [x] Add a regression test for stale failed snapshots that are missing transcripts while fallback data exists
- [x] Merge transcript fallback data into incomplete persisted snapshots before retry recovery
- [x] Re-run server tests plus full typecheck/build verification

## Retry Recovery Follow-up Review

- Outcome: Retry recovery now reconciles stale failed snapshots with their saved transcript fallback instead of letting the incomplete snapshot shadow the valid retry data.
- Verification: `npm run test -w server` passed with 16/16 tests. `npm run typecheck` passed. `npm run build` passed.
- Risks or follow-ups: A manual browser retry after restarting the backend is still the final proof that the previously stuck fallback note now recovers correctly in the live extension flow.

## Retry Root Cause Investigation

- [x] Inspect live persisted job snapshots and compare them against the retry assumptions in code
- [x] Test the hypothesis that some failed jobs never had a transcript fallback to begin with
- [x] Split retry behavior between transcript-backed retry, full reprocessing retry, and truly unavailable retry
- [x] Tighten the side-panel retry UI so it only targets the matching failed session and uses accurate messaging

## Retry Root Cause Review

- Outcome: The recurring 404s were coming from two different causes: stale snapshots shadowing valid fallback data in some cases, and jobs that failed with a connection error before any transcript was preserved in others. The backend now retries full processing when source audio still exists, returns a specific `409` when retry is impossible, and the result UI no longer falsely claims that a transcript was preserved when it was not.
- Verification: `npm run test -w server` passed with 19/19 tests. `npm run typecheck` passed. `npm run build` passed.
- Risks or follow-ups: The final check is a live browser retry on one of the existing failed notes after restarting the backend and reloading the extension bundle, to confirm the new non-404 message or full-retry path appears in the real UI.

## Transcription Reliability + Honest Failure States

- [x] Add bounded transcription retry for transient OpenAI/provider failures
- [x] Classify failure kinds and persist explicit retryability metadata on job snapshots
- [x] Return honest retry modes to the extension so fallback UI can distinguish transcript retry, source-audio retry, and unavailable retry
- [x] Re-run server tests, typecheck, and build verification

## Transcription Reliability Review

- Outcome: Added bounded server-side transcription retry with failure classification, persisted failure metadata plus retry mode on jobs, and updated the side-panel result state so it no longer guesses whether retry should regenerate notes, restart full processing, or be disabled entirely. Pre-transcript failures now stay honest, and transient transcription failures get multiple attempts before becoming terminal.
- Verification: `npm run test -w server` passed with 28/28 tests. `npm run typecheck` passed across `shared`, `server`, and `extension`. `npm run build` passed across the full workspace.
- Risks or follow-ups: The remaining proof is a live browser run against the local backend with a real OpenAI key to confirm that a transient provider failure recovers automatically in practice and that retry messaging in the side panel matches the real server state for existing failed notes.

## Hybrid Transcription Swap

- [x] Add provider-aware backend configuration for Groq transcription plus OpenAI structuring
- [x] Split the backend into transcription and note-structuring adapters behind a shared processor contract
- [x] Add provider diagnostics and keep the extension retry flow stable with clearer pre-transcript messaging
- [x] Re-run server tests, typecheck, and build verification

## Hybrid Transcription Review

- Outcome: LectureScribe now uses a configurable provider layer with Groq as the default transcription backend and OpenAI retained for structured note generation. The server exposes safe local diagnostics for provider selection and key presence, while the extension continues using the same job contract and now describes pre-transcript failures as transcription-provider failures instead of generic processing failures.
- Verification: `npm run test -w server` passed with 33/33 tests. `npm run typecheck` passed across `shared`, `server`, and `extension`. `npm run build` passed across the full workspace.
- Risks or follow-ups: Real end-to-end validation still requires restarting the backend with `GROQ_API_KEY` and `OPENAI_API_KEY` set, reloading the built extension, and verifying that a short uploaded lecture reaches structured notes through the Groq transcription path.

## Groq Structured Notes Swap

- [x] Add configurable Groq-backed structuring provider and make it the default
- [x] Update env validation so OpenAI is optional unless an OpenAI provider is selected
- [x] Keep diagnostics and provider factory output aligned with the new structuring default
- [x] Re-run server tests, typecheck, and build verification

## Groq Structured Notes Review

- Outcome: LectureScribe now defaults to Groq for both transcription and structured-note generation, while still allowing OpenAI to be selected through config if needed. The backend no longer requires `OPENAI_API_KEY` for the normal testing path, and diagnostics now show Groq as the active provider for both stages when using defaults.
- Verification: `npm run test -w server` passed with 34/34 tests. `npm run typecheck` passed across `shared`, `server`, and `extension`. `npm run build` passed across the full workspace.
- Risks or follow-ups: The remaining proof is a live upload against the restarted backend with `GROQ_API_KEY` set, to confirm Groq’s current free-tier model accepts the existing `response_format: json_object` request shape for structured notes in practice.

## Security Hardening + Supabase Auth

- [x] Add backend-proxied Supabase email/password auth routes with JWT verification and verified-email gating
- [x] Persist user-owned documents and processing jobs into Supabase-backed cloud storage
- [x] Move the side panel to an auth-required flow with cloud history import, sign-in, sign-up, reset password, and sign-out
- [x] Add endpoint rate limiting, strict validation, upload limits, security middleware, environment examples, and automated secret scans
- [x] Re-run security scans, typecheck, server tests, and full builds

## Security Hardening + Supabase Auth Review

- Outcome: LectureScribe now requires sign-in before recording or upload, verifies Supabase-backed sessions on protected routes, persists documents and jobs in cloud storage, imports legacy local notes once per user, and clears cached cloud notes on sign-out so saved content is no longer viewable from the extension after logout. The backend now enforces route-specific rate limits, strict request validation, explicit upload constraints, a non-wildcard CORS allowlist, and automated secret/bundle scans. The repo also includes a Supabase schema and `.env.example` for local setup.
- Verification: `npm run typecheck` passed across `shared`, `server`, and `extension`. `npm run security:scan` passed. `npm run test` passed with 38/38 server tests when rerun outside the sandbox. `npm run build` passed across the full workspace and the post-build bundle scan passed.
- Risks or follow-ups: Live Supabase integration has not been exercised from this environment yet, so sign-up/sign-in/reset flows still need a browser pass against a configured Supabase project. Google sign-in remains deferred. Diagnostics are development-only but still expose provider/config presence, so keep them disabled in production as currently wired.

## Live Supabase Auth Follow-up

- [x] Add local auth email redirect configuration and a friendly completion page for verify/reset flows
- [x] Fix cloud job persistence so processing jobs do not reference a document before the document exists in Supabase
- [x] Run fresh targeted tests, full typecheck, and a production build for the auth-branch follow-up work
- [x] Complete a live browser pass for sign-in and uploaded-audio processing against the configured Supabase project

## Live Supabase Auth Follow-up Review

- Outcome: Added local redirect configuration for Supabase auth emails, served a friendly `GET /auth/complete` landing page for verification and reset flows, and fixed the cloud persistence ordering bug so `processing_jobs` no longer violates the `document_id` foreign key during successful processing. The live browser pass reached the authenticated home screen and successfully processed uploaded audio into a saved cloud document.
- Verification: `npm run test -w server -- src/__tests__/auth-service.test.ts src/__tests__/router.test.ts src/__tests__/job-store.test.ts` passed. `npm run typecheck` passed across `shared`, `server`, and `extension`. `npm run build` passed across the full workspace and the extension bundle secret scan passed. Live manual verification confirmed sign-in works with Supabase and uploaded-audio processing completes through the cloud-backed auth branch.
- Risks or follow-ups: Supabase still needs the local auth completion URLs configured in `Authentication -> URL Configuration` for new verification/reset emails to land on the local completion page, and live recording from the side panel remains unreliable because the permission flow collapses back to Home.

## Recording Window Update

- [x] Extract side-panel recorder view logic into a pure helper and cover the new recorder-aware behavior with automated tests
- [x] Add a dedicated recorder window entry point and focused recorder app with home, live recording, error, and completion states
- [x] Replace side-panel-owned live recording with popup-window launch, storage-based session sync, and a Home banner with focus action
- [x] Reuse the existing authenticated recording upload pipeline for recorder-window handoff and verify static checks plus live Chrome behavior

## Recording Window Review

- Outcome: Moved live microphone capture out of the side panel and into a dedicated extension popup recorder window. The side panel now stays on Home during active recording, reacts to recorder session changes through `chrome.storage.local`, and offers a `Focus Recorder` action while the popup owns permission, timer, pause/resume, stop, and short completion behavior. The finalized recorder blob now reuses the authenticated upload pipeline before the popup auto-closes.
- Verification: `npm run test` passed with 46/46 server tests when rerun outside the sandbox so router tests could open local listeners. `npm run typecheck` passed across `shared`, `server`, and `extension`. `npm run build` passed and produced the new `dist/src/recorder/index.html` plus recorder bundle. `npm run security:scan` passed with no hardcoded secrets and no server-only env leakage into `extension/dist`.
- Risks or follow-ups: Manual Chrome verification is still required for the live recorder-window behavior itself: microphone prompt, timer/pause/resume, minimize-and-continue recording, side-panel banner/focus action, stop handoff into processing, auto-close, permission denial, and recorder-window-close cleanup.

## Google Sign-In

- [x] Add Google OAuth client support in the extension using Supabase public config plus Chrome identity permissions and callback handling
- [x] Extend the auth screen and session flow so users can continue with Google inside the side-panel auth shell
- [x] Reuse the existing authenticated import/history bootstrap after Google sign-in and keep sign-out behavior consistent
- [x] Document required Supabase redirect configuration and rerun verification commands

## Google Sign-In Review

- Outcome: Added Google OAuth sign-in to the side-panel auth screen using Supabase’s public extension config plus Chrome’s identity callback flow. LectureScribe now supports `Continue with Google` alongside email/password, saves the resulting Supabase session into the same extension auth storage, and reuses the existing cloud-history bootstrap/import flow after Google sign-in. Sign-out now clears the local Supabase OAuth state too.
- Verification: `npm run test` passed with 49/49 server tests when rerun outside the sandbox so router tests could open local listeners. `npm run typecheck` passed across `shared`, `server`, and `extension`. `npm run build` passed across the full workspace and produced the updated extension bundle with `identity` permission. `npm run security:scan` passed with no hardcoded secrets and no server-only env leakage into `extension/dist`.
- Risks or follow-ups: Live Google sign-in still requires Supabase dashboard setup for the extension callback URL. Add `https://YOUR_EXTENSION_ID.chromiumapp.org/supabase-auth` to Supabase Authentication -> URL Configuration for the currently loaded unpacked extension ID before testing the Google flow in Chrome.

## Google Sign-In Live Follow-up

- [x] Verify that the extension build includes the public Supabase config needed for Google OAuth
- [x] Confirm the OAuth launch failure is happening at the Chrome identity/Supabase callback boundary
- [x] Improve the user-facing Google OAuth error guidance with the exact callback URL shape
- [x] Re-run extension verification after the live follow-up fix

## Google Sign-In Live Follow-up Review

- Outcome: Fixed the extension build so it reads the worktree-root public `VITE_*` Supabase config, then tightened the Google OAuth error handling so Chrome’s generic “auth page couldn’t be loaded” failure now points back to the exact Supabase dashboard setup needed for the extension callback flow.
- Verification: `npm run typecheck -w extension` passed. `npm run build -w extension` passed. The rebuilt extension bundle contains the public Supabase project config and the updated Google OAuth guidance.
- Risks or follow-ups: The remaining requirement is external setup in Supabase: enable the Google provider and add the active extension callback URL (`https://<extension-id>.chromiumapp.org/supabase-auth`) to Authentication -> URL Configuration before retrying the live flow.

## Google Auth Hardening + Same-Email Account Linking

- [x] Harden stored auth-session loading so malformed client state is cleared instead of being reused
- [x] Make extension-side Google sign-out local-only after backend sign-out and remove the extra browser-client logout dependency
- [x] Add backend-backed account metadata plus a protected password-setup flow for signed-in users
- [x] Add signed-in account management UI with connected methods, connect-Google, and add-password actions
- [x] Add regression coverage for auth-session hardening and account-linking flows, then re-run verification

## Google Auth Hardening + Same-Email Account Linking Review

- Outcome: LectureScribe now validates stored auth sessions before reuse, clears malformed auth state locally, and treats extension-side Google logout as local cleanup instead of calling the browser Supabase client sign-out path. The signed-in header now exposes an account sheet with connected login methods, `Connect Google`, and in-app password setup for Google-first accounts. The backend now serves authenticated account metadata and a protected password-setup endpoint so the extension can keep provider/linking state authoritative without inventing a separate profile merge model.
- Verification: `npm run build -w shared` passed. `npm run typecheck` passed across `shared`, `server`, and `extension`. `npm run build` passed across the full workspace. `npm run security:scan` passed. `npm run test` passed with 54/54 server tests when rerun outside the sandbox so the router suite could open local listeners.
- Risks or follow-ups: Same-email linking depends on Supabase Google provider setup plus manual linking being enabled in Supabase for the signed-in `Connect Google` action. Cross-email account merge/linking is still intentionally deferred.
