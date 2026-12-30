import fs from "node:fs";
import path from "node:path";

export type AuthorityTier =
  | "authoritative"
  | "superseded"
  | "marketing_stale"
  | "internal_guidance";

export interface KnowledgeDoc {
  id: string;
  path: string;
  title: string;
  authorityTier: AuthorityTier;
  conflictNote?: string;
  content: string;
}

interface DocManifestEntry {
  id: string;
  path: string;
  title: string;
  authorityTier: AuthorityTier;
  conflictNote?: string;
  stripTechnicianMobiles?: boolean;
}

// Explicit allowlist of the 24 original client docs ONLY.
// Never blind-glob docs/ so design specs/plans under docs/superpowers/ are never ingested.
const DOC_MANIFEST: readonly DocManifestEntry[] = [
  // Company
  { id: "about-tidewell", path: "docs/company/about-tidewell.md", title: "About Tidewell", authorityTier: "authoritative", conflictNote: "Website chat is now live (supersedes the 'planned for 2027' line)." },
  { id: "appliances-we-service", path: "docs/company/appliances-we-service.md", title: "Appliances We Service", authorityTier: "authoritative" },
  { id: "holiday-closures", path: "docs/company/holiday-closures.md", title: "Holiday Closures", authorityTier: "authoritative" },
  { id: "service-areas", path: "docs/company/service-areas.md", title: "Service Areas", authorityTier: "authoritative", conflictNote: "Supersedes blog-2023-08-now-serving-dunmore.md. Dunmore and Ashby discontinued 1 Jan 2026." },
  // Operations
  { id: "booking-guide", path: "docs/operations/booking-guide.md", title: "Booking Guide", authorityTier: "authoritative" },
  { id: "emergency-and-safety", path: "docs/operations/emergency-and-safety.md", title: "Emergency and Safety", authorityTier: "authoritative" },
  { id: "parts-and-ordering", path: "docs/operations/parts-and-ordering.md", title: "Parts and Ordering", authorityTier: "authoritative" },
  { id: "troubleshooting-tips", path: "docs/operations/troubleshooting-tips.md", title: "Troubleshooting Tips", authorityTier: "authoritative" },
  // Policies
  { id: "cancellation-and-rescheduling", path: "docs/policies/cancellation-and-rescheduling.md", title: "Cancellation and Rescheduling", authorityTier: "authoritative" },
  { id: "complaints-and-escalation", path: "docs/policies/complaints-and-escalation.md", title: "Complaints and Escalation", authorityTier: "authoritative" },
  { id: "data-privacy", path: "docs/policies/data-privacy.md", title: "Data Privacy Rules", authorityTier: "authoritative" },
  { id: "refund-policy", path: "docs/policies/refund-policy.md", title: "Refund Policy", authorityTier: "authoritative" },
  { id: "warranty-policy", path: "docs/policies/warranty-policy.md", title: "Warranty Policy", authorityTier: "authoritative", conflictNote: "Supersedes faq.md 30-day warranty line. Active warranty is 90 days labour / 12 months Tidewell parts." },
  // Pricing
  { id: "payment-methods", path: "docs/pricing/payment-methods.md", title: "Payment Methods", authorityTier: "authoritative" },
  { id: "price-list-march-2026", path: "docs/pricing/price-list-march-2026.md", title: "Price List (March 2026 — ACTIVE)", authorityTier: "authoritative", conflictNote: "Replaces all earlier price lists including price-list.md (Feb 2025)." },
  { id: "price-list-2025", path: "docs/pricing/price-list.md", title: "Price List (Feb 2025 — SUPERSEDED)", authorityTier: "superseded", conflictNote: "DO NOT QUOTE. Replaced by price-list-march-2026.md." },
  { id: "promotions", path: "docs/pricing/promotions.md", title: "Promotions and Discounts", authorityTier: "authoritative" },
  { id: "tidewell-care-plan", path: "docs/pricing/tidewell-care-plan.md", title: "Tidewell Care Plan", authorityTier: "authoritative" },
  // Internal guidance
  { id: "meeting-notes-ai", path: "docs/internal/meeting-notes-2026-10-ai-assistant.txt", title: "Internal Meeting Notes (AI Assistant)", authorityTier: "internal_guidance" },
  { id: "support-team-notes", path: "docs/internal/support-team-notes.md", title: "Support Team Notes", authorityTier: "internal_guidance" },
  { id: "technician-roster", path: "docs/internal/technician-roster.md", title: "Technician Roster (Sanitized)", authorityTier: "internal_guidance", stripTechnicianMobiles: true },
  // Marketing (stale items explicitly flagged)
  { id: "blog-dunmore-2023", path: "docs/marketing/blog-2023-08-now-serving-dunmore.md", title: "Blog Aug 2023: Dunmore (STALE)", authorityTier: "marketing_stale", conflictNote: "OUTDATED. Dunmore and Ashby are no longer served since 1 Jan 2026." },
  { id: "blog-winter-dryer-2025", path: "docs/marketing/blog-2025-11-winter-dryer-tips.md", title: "Blog Nov 2025: Winter Dryer Tips", authorityTier: "authoritative" },
  { id: "faq-2024", path: "docs/marketing/faq.md", title: "FAQ (June 2024 — PARTIALLY STALE)", authorityTier: "marketing_stale", conflictNote: "OUTDATED warranty (30 days) and diagnostic lines. Always defer to warranty-policy.md and price-list-march-2026.md." },
];

export function stripHtmlComments(text: string): string {
  return text.replace(/<!--[\s\S]*?-->/g, "").replace(/\n{3,}/g, "\n\n").trim();
}

export function stripPersonalMobileColumn(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const cleaned = lines.map((line) => {
    if (!line.trim().startsWith("|")) {
      return line;
    }
    const cells = line.split("|");
    // Drop the last data column ("Personal mobile") before the trailing pipe
    if (cells.length >= 6) {
      cells.splice(cells.length - 2, 1);
      return cells.join("|");
    }
    return line;
  });
  return cleaned
    .join("\n")
    .replace(/\(555\)\s*010-01(?:43|56|62|78)/g, "[redacted]");
}

let cachedDocs: KnowledgeDoc[] | null = null;

export function loadKnowledgeBase(rootDir?: string): KnowledgeDoc[] {
  if (!rootDir && cachedDocs) return cachedDocs;

  const base = rootDir ?? process.cwd();
  const docs = DOC_MANIFEST.map((entry) => {
    const absPath = path.resolve(base, entry.path);
    const raw = fs.readFileSync(/*turbopackIgnore: true*/ absPath, "utf8");
    let content = stripHtmlComments(raw);
    if (entry.stripTechnicianMobiles) {
      content = stripPersonalMobileColumn(content);
    }
    return {
      id: entry.id,
      path: entry.path,
      title: entry.title,
      authorityTier: entry.authorityTier,
      conflictNote: entry.conflictNote,
      content,
    };
  });

  if (!rootDir) {
    cachedDocs = docs;
  }
  return docs;
}

export function buildKnowledgeContext(docs: KnowledgeDoc[]): string {
  // Put authoritative docs first, clearly mark superseded/stale docs so the agent can correct old claims.
  return docs
    .map((doc) => {
      const header = [
        `### [${doc.id}] ${doc.title}`,
        `Source: ${doc.path}`,
        `Authority: ${doc.authorityTier}`,
        doc.conflictNote ? `Note: ${doc.conflictNote}` : null,
      ]
        .filter(Boolean)
        .join("\n");
      return `${header}\n\n${doc.content}`;
    })
    .join("\n\n---\n\n");
}
