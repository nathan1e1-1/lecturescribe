import { readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(new URL("../../", import.meta.url).pathname);
const distDir = resolve(root, "extension/dist");
const skipMissing = process.argv.includes("--skip-missing");

const forbiddenMarkers = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "OPENAI_API_KEY",
  "GROQ_API_KEY",
  "AUTH_RATE_LIMIT_MAX_ATTEMPTS",
  "SUPABASE_SERVICE_ROLE",
];

const listFiles = (directory) =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = resolve(directory, entry.name);
    return entry.isDirectory() ? listFiles(fullPath) : [fullPath];
  });

try {
  statSync(distDir);
} catch {
  if (skipMissing) {
    console.log("Skipping extension bundle scan because extension/dist is missing.");
    process.exit(0);
  }

  console.error("extension/dist is missing. Run the extension build before scanning the bundle.");
  process.exit(1);
}

const findings = [];

for (const file of listFiles(distDir)) {
  const buffer = readFileSync(file);
  if (buffer.includes(0)) {
    continue;
  }

  const content = buffer.toString("utf8");
  for (const marker of forbiddenMarkers) {
    if (content.includes(marker)) {
      findings.push({ file, marker });
    }
  }
}

if (findings.length > 0) {
  console.error("Forbidden server-only markers were found in the built extension bundle:");
  for (const finding of findings) {
    console.error(`- ${finding.marker} in ${finding.file.replace(`${root}/`, "")}`);
  }
  process.exit(1);
}

console.log("Extension bundle scan passed. No server-only secrets leaked into extension/dist.");
