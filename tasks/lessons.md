# Lessons Learned

Use this file to capture corrections, recurring misses, and the rules that should prevent them next time.

- Date: 2026-03-30
- Situation: The initial recording flow tried to rely on the offscreen document to trigger microphone permission, which can fail without a visible prompt.
- Correction: Request microphone permission from a visible UI context before handing off recording to the offscreen/background flow.
- Prevention rule: For browser permissions that need user trust or prompting, ask from the visible surface first and only then move long-lived work into background/offscreen contexts.

- Date: 2026-03-30
- Situation: Chrome extension popups can dismiss permission prompts because the popup loses focus or closes during the browser prompt.
- Correction: Launch sensitive media-permission flows from a stable extension tab or page instead of the popup.
- Prevention rule: When a browser API depends on a visible, durable page lifecycle, do not anchor it to popup-only UI.

- Date: 2026-03-30
- Situation: The recorder tab auto-started recording immediately on open, which skipped the intended home-state step and changed the user flow.
- Correction: Open the recorder tab on the home UI first, then let recording begin only from an explicit button press in that tab.
- Prevention rule: When moving a flow into a new surface, preserve the user-visible state transitions unless the user explicitly asks for auto-start behavior.

- Date: 2026-03-30
- Situation: The first Phase 2 direction still leaned on separate tabs for core actions even after the product direction shifted toward keeping the workflow inside the extension.
- Correction: Move the main experience into a durable extension surface, using a side panel for core actions and reserving new tabs only for optional expanded reading.
- Prevention rule: When the user wants an extension-native workflow, prefer a side panel or extension window over popup-only or tab-heavy flows, and keep tabs as secondary views instead of the primary workspace.

- Date: 2026-03-31
- Situation: The side panel could land in result mode with a stale document ID, which rendered the workspace shell without the Home UI or note content.
- Correction: Treat missing local documents as stale state, clear the orphaned selection/session, and return the app to Home with a visible recovery message.
- Prevention rule: When a view depends on persisted IDs, always handle the “record exists in session state but not in storage” case explicitly instead of assuming the document load will succeed.

- Date: 2026-03-31
- Situation: The structured-note validator required fields that the prompt never asked the model to return, so valid note output could be rejected and downgraded to transcript fallback.
- Correction: Make the validation schema match the exact JSON shape requested from the model, then attach runtime metadata like `sourceType` and `durationSeconds` after validation.
- Prevention rule: When validating model output, define a schema for the prompt contract itself rather than reusing a richer persisted-document schema with extra runtime-only fields.

- Date: 2026-03-31
- Situation: Polling and retry treated a single `404` or temporary backend loss as a terminal failure, which stranded transcript fallback even when the server could still recover the job from persisted state.
- Correction: Persist explicit job snapshots on every stage transition, recover jobs from disk before returning `404`, and keep the client in a reconnecting processing state until repeated confirmed misses prove the job is gone.
- Prevention rule: For async job workflows, never let the client treat the first polling miss as final unless the backend contract guarantees that miss is authoritative; use persisted recovery state plus bounded retry before surfacing a terminal error.

- Date: 2026-03-31
- Situation: Retry could still fail with `Transcript fallback not found for retry` when a stale failed job snapshot existed on disk without a transcript, even though the transcript fallback file had been saved correctly.
- Correction: When recovering a persisted job snapshot, merge the saved transcript fallback into the snapshot before using it for polling or retry if the snapshot is incomplete.
- Prevention rule: If multiple persistence layers can represent the same async job, recovery must reconcile them instead of trusting the first match blindly; prefer the most complete recoverable record.

- Date: 2026-03-31
- Situation: Some live failed jobs had no transcript fallback at all because they failed with a connection error before transcript preservation, but the extension still rendered them as transcript-backed fallback notes with a retry note-generation action.
- Correction: Split retry behavior into three cases: transcript exists -> retry structuring, transcript missing but source audio still exists -> retry full processing, transcript missing and source audio is gone -> return a specific non-404 retry-unavailable error. Update the UI copy so it does not claim a preserved transcript when none exists.
- Prevention rule: Do not collapse pre-transcript failures and transcript-backed fallback into the same user-facing state; if recovery prerequisites differ, the UI and API must model them separately.

- Date: 2026-03-31
- Situation: The retry/discovery fixes still left real jobs failing during transcription because the OpenAI transcription call was single-shot, so one transient connection/provider failure became a terminal failed job with no transcript.
- Correction: Add bounded server-side transcription retry with explicit failure classification, persist the resulting failure kind/retry mode on job snapshots, and let the UI render retry actions from that contract instead of inferring from generic error strings.
- Prevention rule: For third-party async processing steps, do not model transport/provider failures as final on the first attempt. Classify retryable vs permanent failures explicitly and surface those states all the way through the persisted job contract.

- Date: 2026-03-31
- Situation: Even after retry hardening, the backend still depended on a single provider-specific OpenAI transcription path, so a provider-level connectivity issue blocked uploads without a clean way to swap or diagnose the transcription backend.
- Correction: Split transcription and structuring behind separate provider interfaces, make transcription provider selection env-driven, and expose a safe diagnostics endpoint that reports which provider and model are active without leaking secrets.
- Prevention rule: When one external provider owns a critical pipeline stage, keep that stage behind a replaceable adapter and add non-secret diagnostics early so provider failures can be isolated without rewriting the rest of the backend.

- Date: 2026-04-01
- Situation: After moving transcription to Groq, the app still required OpenAI for structured notes, so quota errors on the OpenAI account continued to block end-to-end testing even though the backend had already been partially provider-split.
- Correction: Move structured-note generation behind the same provider abstraction, make Groq the default for structuring too, and make OpenAI credentials conditional instead of globally required.
- Prevention rule: Once a pipeline is provider-split, finish the split for any remaining mandatory stages before assuming the system is testable without the original vendor. Partial abstraction still leaves hard dependencies.

- Date: 2026-04-01
- Situation: During the auth migration, the side panel correctly gated the main workspace behind sign-in, but cached lecture documents could still be read from the expanded-note tab because it loaded IndexedDB directly and sign-out did not clear the cached cloud library.
- Correction: Clear cached cloud documents/transcripts/exports on sign-out or unauthorized session loss, and require an active auth session before the expanded-note tab will load a saved lecture.
- Prevention rule: When moving from local-first to auth-required behavior, audit every alternate entry point and cache-backed view. Sign-out must revoke access to cached protected content, not just hide the main screen.

- Date: 2026-04-08
- Situation: While testing the auth branch, the side panel kept showing the old unauthenticated home screen because Chrome was still loading the unpacked extension from the main repo `extension/dist` instead of the worktree build, which also changed the effective extension ID and broke the CORS allowlist.
- Correction: Verify the exact unpacked extension source path and active extension ID before debugging runtime auth or API issues, especially when testing from a hidden git worktree.
- Prevention rule: For extension worktree testing, confirm Chrome is loading the intended `dist` folder and update any exact-match origin allowlists to the active extension ID before investigating app logic.

- Date: 2026-04-09
- Situation: Google sign-in showed as “not configured” even though `.env.local` already had the public `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` values, because the extension build was reading env files relative to `extension/` instead of the worktree root.
- Correction: Point the extension Vite config at the repo-level env directory so browser-safe public config is actually injected into the built bundle.
- Prevention rule: When an extension/frontend package depends on repo-root `VITE_*` variables, explicitly set the bundler env directory instead of assuming root-level env files will be discovered automatically.

- Date: 2026-04-09
- Situation: Tightening the stored auth-session schema would have signed out every upgrading user, and the new Google flow briefly made backend account hydration a hard dependency after OAuth completed.
- Correction: Add an explicit migration path for legacy stored sessions, and treat post-OAuth account metadata refresh as best-effort when the issued session is already valid.
- Prevention rule: When extending persisted auth state, support the previous stored shape until a migration path exists, and never put a fresh third-party login behind an immediate non-essential backend round-trip.
