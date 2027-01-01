export type ReleaseNoteInlineToken =
  | { type: "text"; value: string }
  | { type: "bold"; value: string }
  | { type: "code"; value: string }
  | { type: "link"; label: string; url: string };

export type ReleaseNoteBlock =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; items: string[] }
  | { type: "code"; language: string; content: string };

export type ExtractedReleaseNotes = {
  summary: string;
  full: string;
  hasMoreDetails: boolean;
  hasSecurityNotice: boolean;
};

export function extractInAppReleaseNotes(
  markdown: string | null | undefined,
): ExtractedReleaseNotes;
export function parseReleaseNoteBlocks(
  markdown: string | null | undefined,
): ReleaseNoteBlock[];
export function parseReleaseNoteInline(
  text: string | null | undefined,
): ReleaseNoteInlineToken[];
