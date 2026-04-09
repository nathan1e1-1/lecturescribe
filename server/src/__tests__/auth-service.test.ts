import { beforeEach, describe, expect, it, vi } from "vitest";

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
});
