import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseStoredAuthSession } from "@lecturescribe/shared";

import { loadEnv } from "../config/env";
import { SupabaseAuthService } from "../auth/service";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  createRemoteJWKSet: vi.fn(() => Symbol("jwks")),
  jwtVerify: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: mocks.createClient,
}));

vi.mock("jose", () => ({
  createRemoteJWKSet: mocks.createRemoteJWKSet,
  jwtVerify: mocks.jwtVerify,
}));

describe("SupabaseAuthService", () => {
  beforeEach(() => {
    mocks.createClient.mockReset();
    mocks.createRemoteJWKSet.mockClear();
    mocks.jwtVerify.mockReset();
  });

  it("passes a verification redirect URL to Supabase sign up", async () => {
    const signUp = vi.fn().mockResolvedValue({ error: null });
    const resetPasswordForEmail = vi.fn().mockResolvedValue({ error: null });
    mocks.createClient
      .mockReturnValueOnce({
        auth: {
          signUp,
          resetPasswordForEmail,
        },
      })
      .mockReturnValueOnce({
        auth: {
          admin: {
            signOut: vi.fn(),
          },
        },
      });

    const service = new SupabaseAuthService(
      loadEnv({
        NODE_ENV: "test",
        PORT: "3001",
        SUPABASE_URL: "https://example.supabase.co",
        SUPABASE_ANON_KEY: "anon-key",
        SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
        GROQ_API_KEY: "groq-key",
        TRANSCRIPTION_PROVIDER: "groq",
        STRUCTURING_PROVIDER: "groq",
        CORS_ORIGIN: "http://localhost:3001,chrome-extension://abc123",
      }),
    );

    await service.signUp({
      email: "student@example.com",
      password: "Password123!",
    });

    expect(signUp).toHaveBeenCalledWith({
      email: "student@example.com",
      password: "Password123!",
      options: {
        emailRedirectTo: "http://localhost:3001/auth/complete?mode=verify",
      },
    });
  });

  it("passes a reset redirect URL to Supabase password reset", async () => {
    const signUp = vi.fn().mockResolvedValue({ error: null });
    const resetPasswordForEmail = vi.fn().mockResolvedValue({ error: null });
    mocks.createClient
      .mockReturnValueOnce({
        auth: {
          signUp,
          resetPasswordForEmail,
        },
      })
      .mockReturnValueOnce({
        auth: {
          admin: {
            signOut: vi.fn(),
          },
        },
      });

    const service = new SupabaseAuthService(
      loadEnv({
        NODE_ENV: "test",
        PORT: "3001",
        SUPABASE_URL: "https://example.supabase.co",
        SUPABASE_ANON_KEY: "anon-key",
        SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
        GROQ_API_KEY: "groq-key",
        TRANSCRIPTION_PROVIDER: "groq",
        STRUCTURING_PROVIDER: "groq",
        AUTH_EMAIL_REDIRECT_URL: "http://localhost:3001/auth/complete?mode=verify",
        CORS_ORIGIN: "http://localhost:3001,chrome-extension://abc123",
      }),
    );

    await service.resetPassword({
      email: "student@example.com",
    });

    expect(resetPasswordForEmail).toHaveBeenCalledWith("student@example.com", {
      redirectTo: "http://localhost:3001/auth/complete?mode=verify",
    });
  });

  it("derives linked auth providers from the Supabase user payload", async () => {
    const signInWithPassword = vi.fn().mockResolvedValue({
      data: {
        session: {
          access_token: "access-token",
          refresh_token: "refresh-token",
          expires_at: 1_700_000_000,
        },
        user: {
          id: "11111111-1111-4111-8111-111111111111",
          email: "student@example.com",
          email_confirmed_at: "2026-04-09T00:00:00.000Z",
          app_metadata: {
            provider: "google",
            providers: ["google", "email"],
          },
          identities: [{ provider: "email" }, { provider: "google" }],
        },
      },
      error: null,
    });

    mocks.createClient
      .mockReturnValueOnce({
        auth: {
          signInWithPassword,
        },
      })
      .mockReturnValueOnce({
        auth: {
          admin: {
            signOut: vi.fn(),
          },
        },
      });

    const service = new SupabaseAuthService(
      loadEnv({
        NODE_ENV: "test",
        PORT: "3001",
        SUPABASE_URL: "https://example.supabase.co",
        SUPABASE_ANON_KEY: "anon-key",
        SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
        GROQ_API_KEY: "groq-key",
        TRANSCRIPTION_PROVIDER: "groq",
        STRUCTURING_PROVIDER: "groq",
        CORS_ORIGIN: "http://localhost:3001,chrome-extension://abc123",
      }),
    );

    const session = await service.signIn({
      email: "student@example.com",
      password: "Password123!",
    });

    expect(session.user.hasPassword).toBe(true);
    expect(session.user.authProviders).toEqual(expect.arrayContaining(["google", "email"]));
  });

  it("marks password auth available after setting a password on a Google-first account", async () => {
    const updateUserById = vi.fn().mockResolvedValue({
      data: {
        user: {
          id: "11111111-1111-4111-8111-111111111111",
          email: "student@example.com",
          email_confirmed_at: "2026-04-09T00:00:00.000Z",
          app_metadata: {
            provider: "google",
            providers: ["google"],
          },
          identities: [{ provider: "google" }],
        },
      },
      error: null,
    });

    mocks.createClient
      .mockReturnValueOnce({
        auth: {
          signUp: vi.fn(),
          resetPasswordForEmail: vi.fn(),
        },
      })
      .mockReturnValueOnce({
        auth: {
          admin: {
            signOut: vi.fn(),
            updateUserById,
          },
        },
      });

    const service = new SupabaseAuthService(
      loadEnv({
        NODE_ENV: "test",
        PORT: "3001",
        SUPABASE_URL: "https://example.supabase.co",
        SUPABASE_ANON_KEY: "anon-key",
        SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
        GROQ_API_KEY: "groq-key",
        TRANSCRIPTION_PROVIDER: "groq",
        STRUCTURING_PROVIDER: "groq",
        CORS_ORIGIN: "http://localhost:3001,chrome-extension://abc123",
      }),
    );

    const user = await service.setPassword("11111111-1111-4111-8111-111111111111", {
      password: "Password123!",
    });

    expect(updateUserById).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", {
      password: "Password123!",
    });
    expect(user.hasPassword).toBe(true);
    expect(user.authProviders).toEqual(expect.arrayContaining(["email", "google"]));
  });

  it("rejects malformed stored auth sessions instead of trusting them", () => {
    expect(
      parseStoredAuthSession({
        accessToken: "not-a-jwt",
        refreshToken: "",
        expiresAt: "2026-04-09T00:00:00.000Z",
        user: { id: "11111111-1111-4111-8111-111111111111", email: "student@example.com" },
      }),
    ).toBeNull();
  });

  it("migrates legacy stored auth sessions instead of clearing them", () => {
    expect(
      parseStoredAuthSession({
        accessToken: "header.payload.signature",
        refreshToken: "refresh-token",
        expiresAt: "2026-04-09T00:00:00.000Z",
        user: {
          id: "11111111-1111-4111-8111-111111111111",
          email: "student@example.com",
          emailVerified: true,
        },
      }),
    ).toEqual({
      accessToken: "header.payload.signature",
      refreshToken: "refresh-token",
      expiresAt: "2026-04-09T00:00:00.000Z",
      user: {
        id: "11111111-1111-4111-8111-111111111111",
        email: "student@example.com",
        emailVerified: true,
        authProviders: ["email"],
        hasPassword: true,
      },
    });
  });
});
