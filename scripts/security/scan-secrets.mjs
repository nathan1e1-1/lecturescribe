import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(new URL("../../", import.meta.url).pathname);

const trackedFiles = execFileSync("git", ["ls-files", "-z"], {
  cwd: root,
  encoding: "utf8",
})
  .split("\0")
  .filter(Boolean)
  .filter((file) => !file.startsWith("extension/dist/"));

const secretPatterns = [
  { name: "OpenAI key", regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g },
  { name: "GitHub personal access token", regex: /\b(?:ghp|github_pat)_[A-Za-z0-9_]{20,}\b/g },
  { name: "AWS access key", regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "Google API key", regex: /\bAIza[0-9A-Za-z\-_]{35}\b/g },
  {
    name: "JWT-like token",
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9._-]{10,}\.[A-Za-z0-9._-]{10,}\b/g,
  },
];

const findings = [];

for (const relativePath of trackedFiles) {
  const absolutePath = resolve(root, relativePath);
  const buffer = readFileSync(absolutePath);
  if (buffer.includes(0)) {
    continue;
  }

  const content = buffer.toString("utf8");
  for (const pattern of secretPatterns) {
    const match = pattern.regex.exec(content);
    if (!match) {
      pattern.regex.lastIndex = 0;
      continue;
    }

    findings.push({
      file: relativePath,
      type: pattern.name,
      sample: match[0].slice(0, 12),
    });
    pattern.regex.lastIndex = 0;
  }
}

if (findings.length > 0) {
  console.error("Potential committed secrets detected:");
  for (const finding of findings) {
    console.error(`- ${finding.type} in ${finding.file} (${finding.sample}...)`);
  }
  process.exit(1);
}

console.log("No hardcoded secrets detected in tracked source files.");
