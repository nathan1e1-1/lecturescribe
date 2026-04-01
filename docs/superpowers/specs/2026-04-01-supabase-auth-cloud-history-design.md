# LectureScribe Auth And Cloud Persistence Design

## Summary

LectureScribe will move from a local-first extension to an authenticated cloud-backed product using Supabase Auth and Supabase Postgres. Users must sign in before they can record or upload audio. The extension will present a full signed-out auth experience inside the side panel, while the backend becomes the canonical write layer for saved lecture documents, processing jobs, and history.

This first auth-backed version will ship email/password sign up, sign in, and reset password. The design will leave clean seams for Google sign-in later, but Google OAuth is not required for the first release unless the Supabase provider wiring is already available.

## Goals

- Require authentication before recording or uploading audio
- Make Supabase the source of truth for saved lecture history
- Keep persistence ownership on the backend
- Preserve existing local notes by importing them into the signed-in account once
- Protect all history, retry, export, and processing operations by user ownership

## Non-Goals

- Shared/team documents
- Billing or entitlement management
- Advanced profile management
- Offline-first sync conflict resolution
- Full Google sign-in rollout in the initial auth release

## Context

Current LectureScribe behavior is local-first:

- The extension stores lecture history in IndexedDB
- The backend has no user model or authentication
- The backend persists processing state through local file-based storage
- The extension can record, upload, process, preview, retry, and export notes

The new auth-backed version should preserve the current note pipeline and UI shape while changing identity, ownership, and persistence boundaries.

## Approaches Considered

### 1. Supabase-first backend

The extension authenticates with Supabase from the side panel, sends the access token to the backend, and the backend verifies the token before handling any protected operation. The backend writes lecture documents and processing jobs into Postgres and returns saved records to the extension.

Pros:

- Matches the requirement to require sign-in before recording or upload
- Makes Supabase the source of truth immediately
- Keeps write ownership and security boundaries on the backend
- Fits the existing processing architecture cleanly

Cons:

- Requires backend auth verification and database integration work
- Adds migration work from existing IndexedDB history

### 2. Client-direct Supabase writes

The extension authenticates with Supabase and writes lecture documents directly to Postgres, while the backend only processes audio.

Pros:

- Less backend CRUD code
- Faster to wire simple reads and writes

Cons:

- Splits ownership between client and server
- Complicates import, retry, and processing consistency
- Increases the amount of auth-sensitive logic in the extension

### 3. Hybrid local-first sync

The extension remains local-first and syncs data to Supabase in the background after sign-in.

Pros:

- Good offline story
- Less immediate disruption to local data flow

Cons:

- Conflicts with the chosen requirement that Supabase becomes the source of truth
- Adds sync and conflict complexity early

## Chosen Approach

Use the Supabase-first backend model.

This is the cleanest fit for the product rules already chosen:

- sign-in is required before recording or upload
- Supabase is the source of truth after sign-in
- the backend saves completed notes before returning them
- legacy local notes are imported once, then cloud history becomes canonical

## Product Surface

The side panel becomes the authenticated product surface. Signed-out users land on an auth shell inside the extension with:

- sign up with email/password
- sign in with email/password
- reset password

Google sign-in should be supported by architecture but deferred in the initial release unless the Supabase OAuth setup is already ready.

After successful sign-in, the user is taken into the normal authenticated LectureScribe app shell:

- Home
- Recording flow
- Upload flow
- Processing
- History
- Inline preview
- Expand into a dedicated note-reading tab

## Auth And Session Flow

### Side-panel auth experience

The side panel should render an auth shell when no valid Supabase session exists. This auth shell should support sign up, sign in, and reset password without leaving the extension UI.

### Session storage

The extension stores the Supabase session in extension-local storage and attaches the access token to all protected backend requests.

### Session refresh

When the session expires, the extension should attempt silent refresh through Supabase. If refresh fails, the user returns to the auth shell and recording/upload actions remain blocked until they sign in again.

### Sign-out

Signing out clears local session state from the extension but does not delete cloud data from the user account.

## Legacy Local-Note Import

On the first successful sign-in, the extension should check IndexedDB for legacy locally saved lecture documents created before auth existed.

If local notes are found:

1. Show a one-time import step before entering the normal authenticated Home screen
2. Send the local note payloads to a backend import endpoint
3. Let the backend persist the imported notes into Supabase under the authenticated user
4. Mark imported local notes so the import is not repeated
5. Switch History to the cloud library after import finishes

If import fails, the extension must not silently destroy the local notes. The import can be retried, and local documents should remain available as the source for retrying the import until migration succeeds.

## Data Ownership Model

Supabase Auth is the identity provider. Supabase Postgres is the canonical source of truth for saved lecture documents and user-owned processing history. The backend is the canonical write layer.

This means:

- the extension does not directly write lecture history into Supabase tables
- the backend saves completed notes, fallback-capable records, and job state into Postgres
- once signed in, the extension no longer treats IndexedDB as the primary source for completed note history

IndexedDB remains useful for:

- temporary pending audio blobs
- short-lived local session aids
- one-time legacy note import source

## Backend Responsibilities

The backend must:

- verify Supabase JWTs on all protected routes
- scope every read and write by authenticated `user_id`
- save completed structured notes into Postgres before returning them
- save retry-capable job and fallback state for the owning user
- serve cloud-backed history, document detail, rename, delete, retry, and export operations

The existing file-based persistence may remain temporarily for transient source files and low-level recovery, but user-visible history must come from Postgres.

## Database Schema

### `profiles`

- `id` UUID, same as Supabase auth user id
- `email`
- `created_at`
- `updated_at`

This table exists for application profile metadata and future expansion. The initial implementation can keep it minimal.

### `lecture_documents`

- `id` UUID
- `user_id` UUID
- `title`
- `topic`
- `subtopics` JSONB
- `key_terms` JSONB
- `summary`
- `learning_objectives` JSONB
- `source_type`
- `file_count`
- `duration_seconds`
- `raw_transcript`
- `status`
- `created_at`
- `updated_at`

This table is the canonical cloud history model for saved lecture notes.

### `processing_jobs`

- `id` UUID
- `user_id` UUID
- `document_id` UUID nullable
- `status`
- `stage`
- `progress`
- `error`
- `failure_kind`
- `failure_stage`
- `attempt_count`
- `can_retry_from_transcript`
- `can_retry_from_source`
- `source_type`
- `source_file_metadata` JSONB
- `created_at`
- `updated_at`

This table provides authenticated job ownership, progress, failure metadata, and retry semantics.

## API Direction

### Protected processing routes

Existing processing routes remain but require a verified bearer token:

- `POST /api/jobs`
- `GET /api/jobs/:id`
- `POST /api/jobs/:id/retry-structure`
- `GET /api/documents/:id/export/docx`

### New authenticated document routes

- `GET /api/documents`
- `GET /api/documents/:id`
- `PATCH /api/documents/:id`
- `DELETE /api/documents/:id`

### Legacy import route

- `POST /api/auth/import-local-notes`

This route accepts legacy local lecture documents, validates them, and imports them into the authenticated user’s cloud library.

## Authorization Rules

Every protected route must derive the Supabase user from the bearer token and enforce ownership by `user_id`.

This applies to:

- listing history
- fetching a single note
- renaming or deleting a note
- creating a processing job
- polling job status
- retrying processing or note generation
- exporting a document
- importing legacy notes

A user must never be able to read or mutate another user’s documents or jobs.

## Processing And Persistence Flow

### Recording or upload

1. User signs in
2. User records or uploads audio
3. Extension submits the authenticated request to the backend
4. Backend creates a user-owned processing job
5. Backend processes the lecture using the existing transcription and note-structuring pipeline
6. On success, backend saves the completed structured note into `lecture_documents`
7. Backend updates the processing job and returns the saved document
8. Extension refreshes cloud-backed History and inline preview from the saved result

### Failure after transcript creation

If transcription succeeds but structuring fails:

- the backend should still persist retry-capable state tied to the authenticated user
- the user should be able to retry from the cloud-backed failure state later

### Failure before transcript creation

If transcription fails before a transcript exists:

- the backend should persist accurate failure metadata
- retry should be available only if source audio still exists
- the UI must not claim a transcript was preserved when it was not

## Extension Data Flow Changes

After sign-in:

- completed note history comes from the backend and Supabase-backed APIs
- the extension should treat cloud history as canonical
- IndexedDB no longer acts as the main completed-note library

The extension may still keep short-lived local data for active recording, upload preparation, and import staging, but the user’s saved notes must come from the cloud library.

## Error Handling

### Auth errors

- Missing or invalid token: protected routes return unauthorized
- Expired session with successful refresh: continue seamlessly
- Expired session with failed refresh: return to auth shell and block protected actions

### Import errors

- Failed legacy-note import must not delete local notes
- Import should be retryable
- Successful import should be marked so it does not repeat

### Authorization errors

- Access to another user’s document or job must fail cleanly without leaking whether the resource exists for someone else

### Processing errors

- Existing retry-mode semantics should remain intact
- Cloud persistence should preserve enough state for owner-only retry and export behavior

## Testing Plan

### Auth

- sign up, sign in, sign out, and reset password work from the side panel
- expired sessions return the user to the auth shell when refresh fails
- protected routes reject missing or invalid tokens

### Import

- legacy local notes import exactly once after first sign-in
- imported notes appear in cloud history
- failed import does not destroy local notes

### Processing

- authenticated recording creates a user-owned job
- authenticated upload creates a user-owned job
- completed jobs persist notes in Postgres before returning them
- retry and export work only for the owning user

### Data access

- history shows only the signed-in user’s notes
- rename and delete operate on the authenticated user’s cloud library
- fetch document detail is ownership-protected

### Regression

- existing note-processing pipeline continues to work after auth is added
- side-panel preview and expand flows continue to work with cloud-backed history

## MVP Boundaries

### In scope

- side-panel auth shell
- email/password auth
- backend JWT verification
- Postgres-backed lecture history and job ownership
- one-time legacy local-note import
- auth-required recording and upload
- backend-owned save-before-return behavior

### Deferred

- Google sign-in unless already configured
- multi-device merge/conflict handling beyond last-write-wins
- shared notes
- billing and plan management
- advanced profile management
- offline-first synchronized editing

## Open Follow-Up Work

After this first auth-backed version lands, the next likely follow-ups are:

- Google sign-in
- richer profile settings
- device-to-cloud draft sync for active work
- better multi-device history UX

