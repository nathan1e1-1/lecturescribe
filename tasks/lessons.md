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
