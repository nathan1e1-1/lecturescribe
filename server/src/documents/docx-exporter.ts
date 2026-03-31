import { Packer, Paragraph, TextRun, Document, HeadingLevel } from "docx";

import type { LectureDocument } from "@lecturescribe/shared";

export interface Exporter {
  export(document: LectureDocument): Promise<Buffer>;
}

const heading = (
  text: string,
  level: (typeof HeadingLevel)[keyof typeof HeadingLevel],
) =>
  new Paragraph({
    heading: level,
    children: [new TextRun(text)],
    spacing: { after: 120 },
  });

export class DocxExporter implements Exporter {
  async export(document: LectureDocument) {
    const doc = new Document({
      sections: [
        {
          children: [
            heading(document.title, HeadingLevel.TITLE),
            heading("Topic", HeadingLevel.HEADING_1),
            new Paragraph(document.topic),
            heading("Subtopics", HeadingLevel.HEADING_1),
            ...document.subtopics.flatMap((subtopic) => [
              heading(subtopic.title, HeadingLevel.HEADING_2),
              new Paragraph(subtopic.explanation),
              ...subtopic.keyPoints.map(
                (point) =>
                  new Paragraph({
                    bullet: { level: 0 },
                    children: [new TextRun(point)],
                  }),
              ),
            ]),
            heading("Key Terms", HeadingLevel.HEADING_1),
            ...document.keyTerms.map(
              (term) =>
                new Paragraph({
                  children: [
                    new TextRun({ text: `${term.term}: `, bold: true }),
                    new TextRun(term.definition),
                  ],
                }),
            ),
            heading("Summary", HeadingLevel.HEADING_1),
            new Paragraph(document.summary),
            heading("Learning Objectives", HeadingLevel.HEADING_1),
            ...document.learningObjectives.map(
              (objective) =>
                new Paragraph({
                  bullet: { level: 0 },
                  children: [new TextRun(objective)],
                }),
            ),
          ],
        },
      ],
    });

    return Packer.toBuffer(doc);
  }
}
