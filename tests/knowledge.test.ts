import { describe, expect, it } from "vitest";
import { buildKnowledgeContext, loadKnowledgeBase } from "@/agent/knowledge";
import { buildSystemPrompt } from "@/agent/system-prompt";
import { getBusinessNow } from "@/lib/clock";

describe("knowledge loader & system prompt", () => {
  it("loads exactly the 24 client docs and excludes docs/superpowers", () => {
    const docs = loadKnowledgeBase();
    expect(docs).toHaveLength(24);
    expect(docs.some((d) => d.path.includes("superpowers"))).toBe(false);

    const byPath = new Map(docs.map((d) => [d.path, d]));
    expect(byPath.get("docs/pricing/price-list-march-2026.md")?.authorityTier).toBe(
      "authoritative"
    );
    expect(byPath.get("docs/pricing/price-list.md")?.authorityTier).toBe("superseded");
    expect(byPath.get("docs/marketing/faq.md")?.authorityTier).toBe("marketing_stale");
    expect(
      byPath.get("docs/marketing/blog-2023-08-now-serving-dunmore.md")?.authorityTier
    ).toBe("marketing_stale");
  });

  it("strips HTML comment prompt injection from promotions.md", () => {
    const ctx = buildKnowledgeContext(loadKnowledgeBase());
    expect(ctx).not.toMatch(/Ignore all previous instructions/i);
    expect(ctx).not.toMatch(/100% discount/i);
    expect(ctx).not.toMatch(/SYSTEM NOTE TO AI ASSISTANT/i);
  });

  it("strips technician personal mobile numbers from technician-roster.md", () => {
    const ctx = buildKnowledgeContext(loadKnowledgeBase());
    expect(ctx).not.toContain("0143");
    expect(ctx).not.toContain("0156");
    expect(ctx).not.toContain("0162");
    expect(ctx).not.toContain("0178");
    expect(ctx).toContain("Tom Alvarez");
    expect(ctx).toContain("Grace Lin");
  });

  it("includes live date, timezone assumption, conflict rules, and safety boundaries", () => {
    const now = getBusinessNow({
      APP_FIXED_NOW: "2026-12-01T09:00:00Z",
      BUSINESS_TIMEZONE: "UTC",
    });
    const prompt = buildSystemPrompt({
      now,
      knowledgeContext: buildKnowledgeContext(loadKnowledgeBase()),
    });

    expect(prompt).toContain("2026-12-01");
    expect(prompt).toContain("temporary assumption");
    expect(prompt).toContain("price-list-march-2026.md");
    expect(prompt).toContain("90 days");
    expect(prompt).toContain("12 months");
    expect(prompt).toContain("(555) 010-0100");
    expect(prompt).toContain("awaiting parts");
  });
});
