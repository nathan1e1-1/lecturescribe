import { useState } from "react";

type AuthMode = "sign-in" | "sign-up" | "reset";

interface AuthPageProps {
  errorMessage?: string | null;
  infoMessage?: string | null;
  loading?: boolean;
  googleEnabled?: boolean;
  onSignIn: (input: { email: string; password: string }) => void;
  onSignUp: (input: { email: string; password: string }) => void;
  onResetPassword: (input: { email: string }) => void;
  onGoogleSignIn: () => void;
}

export const AuthPage = ({
  errorMessage,
  infoMessage,
  loading = false,
  googleEnabled = false,
  onSignIn,
  onSignUp,
  onResetPassword,
  onGoogleSignIn,
}: AuthPageProps) => {
  const [mode, setMode] = useState<AuthMode>("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const submitLabel =
    mode === "sign-in" ? "Sign In" : mode === "sign-up" ? "Create Account" : "Send Reset Link";

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <section className="rounded-[28px] border border-ink/10 bg-paper p-6 shadow-card">
        <p className="text-xs uppercase tracking-[0.3em] text-ink/45">Account Required</p>
        <h1 className="mt-2 font-display text-4xl text-ink">Sign in to use LectureScribe</h1>
        <p className="mt-3 text-sm leading-6 text-ink/70">
          Cloud save is now required before recording or uploading audio. Sign in with
          email/password or continue with Google to unlock your synced lecture library.
        </p>

        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setMode("sign-in")}
            className={`rounded-full px-4 py-2 text-sm ${
              mode === "sign-in" ? "bg-pine text-paper" : "border border-ink/10 text-ink"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode("sign-up")}
            className={`rounded-full px-4 py-2 text-sm ${
              mode === "sign-up" ? "bg-pine text-paper" : "border border-ink/10 text-ink"
            }`}
          >
            Sign Up
          </button>
          <button
            type="button"
            onClick={() => setMode("reset")}
            className={`rounded-full px-4 py-2 text-sm ${
              mode === "reset" ? "bg-pine text-paper" : "border border-ink/10 text-ink"
            }`}
          >
            Reset Password
          </button>
        </div>

        <form
          className="mt-6 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (mode === "sign-in") {
              onSignIn({ email, password });
              return;
            }

            if (mode === "sign-up") {
              onSignUp({ email, password });
              return;
            }

            onResetPassword({ email });
          }}
        >
          <label className="block">
            <span className="text-xs uppercase tracking-[0.24em] text-ink/45">Email</span>
            <input
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              type="email"
              autoComplete="email"
              required
              className="mt-2 w-full rounded-2xl border border-ink/10 bg-oat/50 px-4 py-3 text-sm outline-none"
            />
          </label>

          {mode !== "reset" && (
            <label className="block">
              <span className="text-xs uppercase tracking-[0.24em] text-ink/45">Password</span>
              <input
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                type="password"
                autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
                required
                minLength={8}
                className="mt-2 w-full rounded-2xl border border-ink/10 bg-oat/50 px-4 py-3 text-sm outline-none"
              />
            </label>
          )}

          {infoMessage && (
            <div className="rounded-2xl border border-pine/20 bg-pine/10 px-4 py-3 text-sm text-ink/80">
              {infoMessage}
            </div>
          )}

          {errorMessage && (
            <div className="rounded-2xl border border-rust/20 bg-rust/10 px-4 py-3 text-sm text-rust">
              {errorMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="rounded-full bg-pine px-5 py-3 text-sm text-paper disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "Working..." : submitLabel}
          </button>
        </form>

        <div className="mt-4 border-t border-ink/10 pt-4">
          <button
            type="button"
            onClick={onGoogleSignIn}
            disabled={loading || !googleEnabled}
            className="rounded-full border border-ink/10 bg-paper px-5 py-3 text-sm text-ink disabled:cursor-not-allowed disabled:opacity-60"
          >
            {googleEnabled ? "Continue with Google" : "Google Sign-In Not Configured"}
          </button>
        </div>
      </section>
    </div>
  );
};
