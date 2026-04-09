import { defineManifest } from "@crxjs/vite-plugin";

export default defineManifest({
  manifest_version: 3,
  name: "LectureScribe",
  description: "Capture lectures, structure them into study notes, and keep them locally.",
  version: "0.1.0",
  permissions: ["storage", "sidePanel", "identity"],
  host_permissions: ["http://localhost:3001/*", "https://*.supabase.co/*"],
  action: {
    default_title: "LectureScribe",
    default_popup: "src/popup/index.html",
  },
  side_panel: {
    default_path: "src/sidepanel/index.html",
  },
});
