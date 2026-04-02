import { describe, expect, it } from "vitest";

import { getLocalEnvCandidates } from "../config/local-env";

describe("local env loading", () => {
  it("checks both the workspace directory and parent repo root for env files", () => {
    const candidates = getLocalEnvCandidates(
      "/Users/nthnp/Documents/testcodex/.worktrees/security-supabase-auth/server",
    );

    expect(candidates).toEqual([
      "/Users/nthnp/Documents/testcodex/.worktrees/security-supabase-auth/server/.env.local",
      "/Users/nthnp/Documents/testcodex/.worktrees/security-supabase-auth/server/.env",
      "/Users/nthnp/Documents/testcodex/.worktrees/security-supabase-auth/.env.local",
      "/Users/nthnp/Documents/testcodex/.worktrees/security-supabase-auth/.env",
    ]);
  });
});
