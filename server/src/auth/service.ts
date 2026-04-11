import { createRemoteJWKSet, jwtVerify } from "jose";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type {
  AuthCredentials,
  AuthSession,
  AuthStatus,
  AuthUser,
  RefreshSessionInput,
  ResetPasswordInput,
  SetPasswordInput,
  SignOutInput,
} from "@lecturescribe/shared";

import type { Env } from "../config/env";

export class AuthServiceError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "AuthServiceError";
    this.status = status;
  }
}

export interface AuthService {
  signUp(input: AuthCredentials): Promise<AuthStatus>;
  signIn(input: AuthCredentials): Promise<AuthSession>;
  resetPassword(input: ResetPasswordInput): Promise<AuthStatus>;
  refresh(input: RefreshSessionInput): Promise<AuthSession>;
  signOut(input: SignOutInput & { accessToken?: string }): Promise<AuthStatus>;
  verifyAccessToken(token: string): Promise<AuthUser>;
  getAccount(userId: string): Promise<AuthUser>;
  setPassword(userId: string, input: SetPasswordInput): Promise<AuthUser>;
}

type SupabaseIdentity = {
  provider?: string | null;
};

type SupabaseAuthUser = {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  identities?: SupabaseIdentity[] | null;
  app_metadata?: {
    provider?: string | null;
    providers?: string[] | null;
  } | null;
};

const normalizeProviders = (providers: Iterable<string | null | undefined>) => {
  const values = new Set<"email" | "google">();

  for (const provider of providers) {
    if (provider === "email" || provider === "google") {
      values.add(provider);
    }
  }

  return [...values];
};

const buildAuthUser = (
  user: SupabaseAuthUser,
  options?: {
    forcePassword?: boolean;
  },
): AuthUser => {
  const providers = normalizeProviders([
    ...(user.app_metadata?.providers ?? []),
    user.app_metadata?.provider,
    ...(user.identities?.map((identity) => identity.provider) ?? []),
  ]);

  if (options?.forcePassword && user.email) {
    providers.unshift("email");
  }

  const dedupedProviders = normalizeProviders(providers);

  return {
    id: user.id,
    email: user.email ?? "",
    emailVerified: Boolean(user.email_confirmed_at),
    authProviders: dedupedProviders,
    hasPassword: options?.forcePassword ? true : dedupedProviders.includes("email"),
  };
};

const buildAuthSession = (session: { access_token: string; refresh_token: string; expires_at?: number | null }, user: SupabaseAuthUser): AuthSession => ({
  accessToken: session.access_token,
  refreshToken: session.refresh_token,
  expiresAt: new Date((session.expires_at ?? 0) * 1000).toISOString(),
  user: buildAuthUser(user),
});

const mapAuthError = (message: string, fallbackStatus = 400) => {
  if (/email not confirmed/i.test(message)) {
    return new AuthServiceError(403, "Verify your email before signing in.");
  }

  if (/invalid login credentials/i.test(message)) {
    return new AuthServiceError(401, "Invalid email or password.");
  }

  if (/user already registered/i.test(message)) {
    return new AuthServiceError(409, "An account already exists for that email.");
  }

  return new AuthServiceError(fallbackStatus, message);
};

const buildAuthRedirectUrl = (env: Env, explicitUrl: string | undefined, mode: "verify" | "reset") =>
  explicitUrl ?? `http://localhost:${env.PORT}/auth/complete?mode=${mode}`;

export class SupabaseAuthService implements AuthService {
  private readonly authClient: SupabaseClient;
  private readonly adminClient: SupabaseClient;
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;

  constructor(private readonly env: Env) {
    this.authClient = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    this.adminClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    this.jwks = createRemoteJWKSet(new URL(`${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`));
  }

  async signUp(input: AuthCredentials): Promise<AuthStatus> {
    const { error } = await this.authClient.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        emailRedirectTo: buildAuthRedirectUrl(this.env, this.env.AUTH_EMAIL_REDIRECT_URL, "verify"),
      },
    });

    if (error) {
      throw mapAuthError(error.message);
    }

    return {
      ok: true,
      message: "Check your email to verify your account before signing in.",
    };
  }

  async signIn(input: AuthCredentials): Promise<AuthSession> {
    const { data, error } = await this.authClient.auth.signInWithPassword({
      email: input.email,
      password: input.password,
    });

    if (error) {
      throw mapAuthError(error.message, 401);
    }

    if (!data.session || !data.user) {
      throw new AuthServiceError(401, "Unable to sign in with those credentials.");
    }

    const user = buildAuthUser(data.user);
    if (!user.emailVerified) {
      throw new AuthServiceError(403, "Verify your email before signing in.");
    }

    return buildAuthSession(data.session, data.user);
  }

  async resetPassword(input: ResetPasswordInput): Promise<AuthStatus> {
    const { error } = await this.authClient.auth.resetPasswordForEmail(input.email, {
      redirectTo: buildAuthRedirectUrl(
        this.env,
        this.env.AUTH_RESET_PASSWORD_REDIRECT_URL ?? this.env.AUTH_EMAIL_REDIRECT_URL,
        "reset",
      ),
    });

    if (error) {
      throw mapAuthError(error.message);
    }

    return {
      ok: true,
      message: "If that email exists, a reset link has been sent.",
    };
  }

  async refresh(input: RefreshSessionInput): Promise<AuthSession> {
    const { data, error } = await this.authClient.auth.refreshSession({
      refresh_token: input.refreshToken,
    });

    if (error) {
      throw mapAuthError(error.message, 401);
    }

    if (!data.session || !data.user) {
      throw new AuthServiceError(401, "Your session could not be refreshed.");
    }

    const user = buildAuthUser(data.user);
    if (!user.emailVerified) {
      throw new AuthServiceError(403, "Verify your email before signing in.");
    }

    return buildAuthSession(data.session, data.user);
  }

  async signOut(input: SignOutInput & { accessToken?: string }): Promise<AuthStatus> {
    if (input.accessToken) {
      const user = await this.verifyAccessToken(input.accessToken);
      const { error } = await this.adminClient.auth.admin.signOut(user.id);
      if (error) {
        throw mapAuthError(error.message, 400);
      }
    }

    return {
      ok: true,
      message: "Signed out.",
    };
  }

  async verifyAccessToken(token: string): Promise<AuthUser> {
    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: `${this.env.SUPABASE_URL}/auth/v1`,
      });

      return {
        id: String(payload.sub),
        email: String(payload.email ?? ""),
        emailVerified: Boolean(payload.email_confirmed_at),
        authProviders: [],
        hasPassword: false,
      };
    } catch {
      throw new AuthServiceError(401, "Your session is not valid anymore. Please sign in again.");
    }
  }

  async getAccount(userId: string): Promise<AuthUser> {
    const { data, error } = await this.adminClient.auth.admin.getUserById(userId);
    if (error) {
      throw mapAuthError(error.message, 400);
    }

    if (!data.user) {
      throw new AuthServiceError(404, "Account not found.");
    }

    return buildAuthUser(data.user);
  }

  async setPassword(userId: string, input: SetPasswordInput): Promise<AuthUser> {
    const { data, error } = await this.adminClient.auth.admin.updateUserById(userId, {
      password: input.password,
    });

    if (error) {
      throw mapAuthError(error.message, 400);
    }

    if (!data.user) {
      throw new AuthServiceError(400, "Unable to update your account password.");
    }

    return buildAuthUser(data.user, { forcePassword: true });
  }
}
