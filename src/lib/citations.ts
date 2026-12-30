export const KNOWN_CLIENT_DOC_FILENAMES = new Set([
  "about-tidewell.md",
  "appliances-we-service.md",
  "holiday-closures.md",
  "service-areas.md",
  "booking-guide.md",
  "emergency-and-safety.md",
  "parts-and-ordering.md",
  "troubleshooting-tips.md",
  "cancellation-and-rescheduling.md",
  "complaints-and-escalation.md",
  "data-privacy.md",
  "refund-policy.md",
  "warranty-policy.md",
  "payment-methods.md",
  "price-list-march-2026.md",
  "price-list.md",
  "promotions.md",
  "tidewell-care-plan.md",
  "meeting-notes-2026-10-ai-assistant.txt",
  "support-team-notes.md",
  "technician-roster.md",
  "blog-2023-08-now-serving-dunmore.md",
  "blog-2025-11-winter-dryer-tips.md",
  "faq.md",
]);

const FILENAME_PATTERN_SRC = Array.from(KNOWN_CLIENT_DOC_FILENAMES)
  .sort((a, b) => b.length - a.length)
  .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|");

const DOC_REF_SRC = `(?:docs\\/[a-z0-9-]+\\/)?(?:${FILENAME_PATTERN_SRC})`;

// Matches parenthetical citations that contain ONLY known client doc filenames
// plus optional connectors/prefixes like "see", "per", "from", "source:", "and", ",", "&".
const PAREN_CITATION_RE = new RegExp(
  `\\s*\\(\\s*(?:(?:see|per|from|source|sources)\\s*:?\\s*)?\`?${DOC_REF_SRC}\`?(?:\\s*(?:,|&|/|\\band\\b)\\s*\`?${DOC_REF_SRC}\`?)*\\s*\\)`,
  "gi"
);

// Matches standalone "per `file.md`" / "from `file.md`" / "according to `file.md`"
// when the sentence explicitly points at a filename instead of describing it.
const INLINE_PREP_CITATION_RE = new RegExp(
  `\\s*\\b(?:per|according to)\\s+\`?${DOC_REF_SRC}\`?`,
  "gi"
);

export function extractCitedDocNames(text: string): string[] {
  return Array.from(
    new Set(
      (text.match(/[a-z0-9-]+\.(?:md|txt)/gi) ?? [])
        .map((m) => m.toLowerCase())
        .filter((m) => KNOWN_CLIENT_DOC_FILENAMES.has(m))
    )
  ).slice(0, 4);
}

/**
 * Removes inline parenthetical/prepositional `.md`/`.txt` doc citations from
 * customer-facing prose while keeping the raw text intact for backend tracking
 * and bottom citation pills.
 */
export function stripInlineDocCitations(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .replace(PAREN_CITATION_RE, "")
        .replace(INLINE_PREP_CITATION_RE, "")
        .replace(/\s+([.,:;!?])/g, "$1")
        .replace(/[ \t]{2,}/g, " ")
        .trimEnd()
    )
    .join("\n");
}
