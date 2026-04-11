import { useState } from "react";

import type { AuthProvider } from "@lecturescribe/shared";

const providerLabel: Record<AuthProvider, string> = {
  email: "Email + Password",
  google: "Google",
};

interface AccountSheetProps {
  email: string;
  authProviders: AuthProvider[];
  hasPassword: boolean;
  googleEnabled: boolean;
  loading?: boolean;
  errorMessage?: string | null;
  infoMessage?: string | null;
  onClose: () => void;
  onConnectGoogle: () => void;
  onAddPassword: (password: string) => void;
  onSignOut: () => void;
}

export const AccountSheet = ({
  email,
  authProviders,
  hasPassword,
  googleEnabled,
  loading = false,
  errorMessage,
  infoMessage,
  onClose,
  onConnectGoogle,
  onAddPassword,
  onSignOut,
}: AccountSheetProps) => {
  const [password, setPassword] = useState("");

  return (
    <div className="absolute right-0 top-[calc(100%+0.75rem)] z-20 w-[22rem] rounded-[28px] border border-ink/10 bg-paper p-5 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-ink/45">Account</p>
          <h2 className="mt-2 font-display text-2xl text-ink">{email}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full border border-ink/10 px-3 py-1 text-sm text-ink"
        >
          Close
        </button>
      </div>

      <div className="mt-5">
        <p className="text-xs uppercase tracking-[0.24em] text-ink/45">Connected Methods</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {authProviders.map((provider) => (
            <span
              key={provider}
              className="rounded-full border border-pine/15 bg-pine/5 px-3 py-1 text-sm text-ink"
            >
              {providerLabel[provider]}
            </span>
          ))}
        </div>
      </div>

      {!hasPassword && (
        <form
          className="mt-5 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            onAddPassword(password);
          }}
        >
          <div>
            <p className="text-xs uppercase tracking-[0.24em] text-ink/45">Add Password</p>
            <p className="mt-2 text-sm leading-6 text-ink/65">
              Add email/password sign-in to this LectureScribe account using the same verified
              email address.
            </p>
          </div>
          <input
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            type="password"
            minLength={8}
            required
            autoComplete="new-password"
            className="w-full rounded-2xl border border-ink/10 bg-oat/50 px-4 py-3 text-sm outline-none"
            placeholder="Create a password"
          />
          <button
            type="submit"
            disabled={loading}
            className="rounded-full bg-pine px-4 py-2 text-sm text-paper disabled:cursor-not-allowed disabled:opacity-60"
          >
            Add Password
          </button>
        </form>
      )}

      {!authProviders.includes("google") && (
        <div className="mt-5 space-y-3">
          <div>
            <p className="text-xs uppercase tracking-[0.24em] text-ink/45">Connect Google</p>
            <p className="mt-2 text-sm leading-6 text-ink/65">
              Link Google sign-in to this same LectureScribe account so either method works with
              the same cloud library.
            </p>
          </div>
          <button
            type="button"
            onClick={onConnectGoogle}
            disabled={loading || !googleEnabled}
            className="rounded-full border border-ink/10 px-4 py-2 text-sm text-ink disabled:cursor-not-allowed disabled:opacity-60"
          >
            {googleEnabled ? "Connect Google" : "Google Sign-In Not Configured"}
          </button>
        </div>
      )}

      {infoMessage && (
        <div className="mt-4 rounded-2xl border border-pine/20 bg-pine/10 px-4 py-3 text-sm text-ink/80">
          {infoMessage}
        </div>
      )}

      {errorMessage && (
        <div className="mt-4 rounded-2xl border border-rust/20 bg-rust/10 px-4 py-3 text-sm text-rust">
          {errorMessage}
        </div>
      )}

      <div className="mt-5 border-t border-ink/10 pt-4">
        <button
          type="button"
          onClick={onSignOut}
          disabled={loading}
          className="rounded-full border border-ink/10 px-4 py-2 text-sm text-ink disabled:cursor-not-allowed disabled:opacity-60"
        >
          Sign Out
        </button>
      </div>
    </div>
  );
};
