import { describe, expect, it } from "vitest";

import type { LectureDocument } from "@lecturescribe/shared";

import { DocxExporter } from "../documents/docx-exporter";

describe("DocxExporter", () => {
  it("produces a non-empty docx buffer", async () => {
    const exporter = new DocxExporter();
    const document: LectureDocument = {
      id: "doc-1",
      title: "Cell Division",
      topic: "Cell Division",
      subtopics: [
        {
          title: "Mitosis",
          explanation: "Mitosis produces identical daughter cells.",
          keyPoints: ["Occurs in somatic cells"],
        },
      ],
      keyTerms: [{ term: "Mitosis", definition: "Cell division for growth and repair." }],
      summary: "The lecture explains cell division.",
      learningObjectives: ["Explain mitosis"],
      sourceType: "microphone",
      durationSeconds: 42,
      createdAt: new Date().toISOString(),
      rawTranscript: "Cells divide through mitosis.",
      status: "completed",
      remoteDocumentId: "doc-1",
    };

    const buffer = await exporter.export(document);
    expect(buffer.byteLength).toBeGreaterThan(0);
  });
});
