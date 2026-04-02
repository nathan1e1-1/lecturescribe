import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { config as loadDotenv } from "dotenv";

export const getLocalEnvCandidates = (cwd: string) => {
  const directories = [cwd, dirname(cwd)];
  const seen = new Set<string>();
  const candidates: string[] = [];

  for (const directory of directories) {
    for (const file of [".env.local", ".env"]) {
      const candidate = resolve(directory, file);
      if (seen.has(candidate)) {
        continue;
      }

      seen.add(candidate);
      candidates.push(candidate);
    }
  }

  return candidates;
};

export const loadLocalEnvFiles = (cwd = process.cwd()) => {
  for (const candidate of getLocalEnvCandidates(cwd)) {
    if (!existsSync(candidate)) {
      continue;
    }

    loadDotenv({
      path: candidate,
      override: false,
    });
  }
};
