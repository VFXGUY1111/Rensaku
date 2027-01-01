const CODE_FENCE = "`".repeat(3);

const BOILERPLATE_SECTION_RX =
  /^(?:downloads?|system\s+requirements?|important\s+security\s+notice|security\s+notice(?:\s*(?:&|and)\s*checksums?)?|verification|sha-?256|checksums?|current\s+limitations?|known\s+limitations?|license)$/i;

const SECURITY_DISCLOSURE_RX =
  /\b(?:not\s+authenticode(?:\s+code)?-?signed|unsigned|unknown\s+publisher|smartscreen)\b/i;

const FULL_CHANGELOG_LINE_RX = /^\*\*Full Changelog:\*\*/i;

function normalizeLineEndings(value) {
  return String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .trim();
}

function safeHttpsUrl(raw) {
  try {
    const parsed = new URL(String(raw ?? "").trim());
    return parsed.protocol === "https:" ? parsed.toString() : "";
  } catch {
    return "";
  }
}

export function extractInAppReleaseNotes(markdown) {
  const full = normalizeLineEndings(markdown);
  if (!full) {
    return {
      summary: "",
      full: "",
      hasMoreDetails: false,
      hasSecurityNotice: false,
    };
  }

  const hasSecurityNotice = SECURITY_DISCLOSURE_RX.test(full);
  const lines = full.split("\n");
  const sections = [];
  let current = { heading: null, lines: [] };
  let inFence = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith(CODE_FENCE)) {
      inFence = !inFence;
      current.lines.push(line);
      continue;
    }
    if (!inFence) {
      const h2 = /^##\s+(.+?)\s*$/.exec(line);
      if (h2) {
        sections.push(current);
        current = { heading: h2[1].trim(), lines: [] };
        continue;
      }
    }
    current.lines.push(line);
  }
  sections.push(current);

  const keptParts = [];
  let droppedAny = false;

  for (const section of sections) {
    const bodyLines = [...section.lines];
    if (section.heading === null) {
      const filteredIntro = [];
      for (const line of bodyLines) {
        if (FULL_CHANGELOG_LINE_RX.test(line.trim())) {
          droppedAny = true;
          continue;
        }
        filteredIntro.push(line);
      }
      const introText = filteredIntro.join("\n").trim();
      if (introText) keptParts.push(introText);
      continue;
    }

    if (BOILERPLATE_SECTION_RX.test(section.heading)) {
      droppedAny = true;
      continue;
    }

    const filteredBody = [];
    for (const line of bodyLines) {
      if (FULL_CHANGELOG_LINE_RX.test(line.trim())) {
        droppedAny = true;
        continue;
      }
      filteredBody.push(line);
    }
    const sectionBody = filteredBody.join("\n").trim();
    keptParts.push(
      sectionBody
        ? `## ${section.heading}\n\n${sectionBody}`
        : `## ${section.heading}`,
    );
  }

  const summary = keptParts.join("\n\n").trim();
  if (!summary) {
    return {
      summary: full,
      full,
      hasMoreDetails: false,
      hasSecurityNotice,
    };
  }

  return {
    summary,
    full,
    hasMoreDetails: droppedAny && summary !== full,
    hasSecurityNotice,
  };
}

export function parseReleaseNoteBlocks(markdown) {
  const normalized = normalizeLineEndings(markdown);
  if (!normalized) return [];

  const lines = normalized.split("\n");
  const blocks = [];
  let paragraphLines = [];
  let listItems = [];
  let inFence = false;
  let fenceLang = "";
  let fenceLines = [];

  const flushParagraph = () => {
    if (!paragraphLines.length) return;
    blocks.push({ type: "paragraph", text: paragraphLines.join(" ").trim() });
    paragraphLines = [];
  };

  const flushList = () => {
    if (!listItems.length) return;
    blocks.push({ type: "list", items: [...listItems] });
    listItems = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith(CODE_FENCE)) {
      if (inFence) {
        blocks.push({
          type: "code",
          language: fenceLang,
          content: fenceLines.join("\n"),
        });
        inFence = false;
        fenceLang = "";
        fenceLines = [];
      } else {
        flushParagraph();
        flushList();
        inFence = true;
        fenceLang = trimmed.slice(CODE_FENCE.length).trim();
        fenceLines = [];
      }
      continue;
    }

    if (inFence) {
      fenceLines.push(rawLine);
      continue;
    }

    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+?)\s*$/.exec(rawLine);
    if (headingMatch) {
      flushParagraph();
      flushList();
      blocks.push({
        type: "heading",
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      continue;
    }

    const bulletMatch = /^[-*]\s+(.+?)\s*$/.exec(rawLine);
    if (bulletMatch) {
      flushParagraph();
      listItems.push(bulletMatch[1].trim());
      continue;
    }

    flushList();
    paragraphLines.push(trimmed);
  }

  if (inFence) {
    blocks.push({
      type: "code",
      language: fenceLang,
      content: fenceLines.join("\n"),
    });
  }
  flushParagraph();
  flushList();

  return blocks;
}

export function parseReleaseNoteInline(text) {
  const input = String(text ?? "");
  const tokens = [];
  let buffer = "";
  let i = 0;

  const flushText = () => {
    if (!buffer) return;
    tokens.push({ type: "text", value: buffer });
    buffer = "";
  };

  while (i < input.length) {
    if (input[i] === "`") {
      const end = input.indexOf("`", i + 1);
      if (end > i + 1) {
        flushText();
        tokens.push({ type: "code", value: input.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    if (input[i] === "*" && input[i + 1] === "*") {
      const end = input.indexOf("**", i + 2);
      if (end > i + 2) {
        flushText();
        tokens.push({ type: "bold", value: input.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    }

    if (input[i] === "[") {
      const mid = input.indexOf("](", i + 1);
      if (mid > i + 1) {
        const end = input.indexOf(")", mid + 2);
        if (end > mid + 2) {
          const label = input.slice(i + 1, mid);
          const rawUrl = input.slice(mid + 2, end);
          const safeUrl = safeHttpsUrl(rawUrl);
          if (safeUrl) {
            flushText();
            tokens.push({ type: "link", label, url: safeUrl });
            i = end + 1;
            continue;
          }
        }
      }
    }

    buffer += input[i];
    i += 1;
  }

  flushText();
  return tokens;
}
