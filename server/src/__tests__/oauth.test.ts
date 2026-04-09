import { describe, expect, it } from "vitest";

import { parseOAuthCallbackUrl } from "@lecturescribe/shared";

describe("parseOAuthCallbackUrl", () => {
  it("extracts an authorization code from the callback URL", () => {
    const result = parseOAuthCallbackUrl(
      "https://example.chromiumapp.org/supabase-auth?code=test-auth-code",
    );

    expect(result).toEqual({
      ok: true,
      code: "test-auth-code",
    });
  });

  it("returns a readable error when the callback includes an OAuth failure", () => {
    const result = parseOAuthCallbackUrl(
      "https://example.chromiumapp.org/supabase-auth#error=access_denied&error_description=User%20closed%20the%20popup",
    );

    expect(result).toEqual({
      ok: false,
      error: "access_denied",
      description: "User closed the popup",
    });
  });

  it("returns a fallback error when no code is present", () => {
    const result = parseOAuthCallbackUrl(
      "https://example.chromiumapp.org/supabase-auth?state=missing-code",
    );

    expect(result).toEqual({
      ok: false,
      error: "oauth_failed",
      description: "Google sign-in did not return an authorization code.",
    });
  });
});
