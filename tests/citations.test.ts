import { describe, expect, it } from "vitest";
import {
  extractCitedDocNames,
  stripInlineDocCitations,
} from "@/lib/citations";

describe("citation helpers", () => {
  it("strips inline parenthetical doc citations while keeping clean prose", () => {
    expect(stripInlineDocCitations("Refund Policy (`refund-policy.md`)")).toBe(
      "Refund Policy"
    );
    expect(
      stripInlineDocCitations(
        "Yes, we do! Pinecrest is in our service area as part of **Zone B** (`service-areas.md`)."
      )
    ).toBe(
      "Yes, we do! Pinecrest is in our service area as part of **Zone B**."
    );
    expect(
      stripInlineDocCitations(
        "We can arrange a free warranty visit if eligible (`refund-policy.md`, `warranty-policy.md`)."
      )
    ).toBe("We can arrange a free warranty visit if eligible.");
    expect(
      stripInlineDocCitations(
        "Warranty Policy (see `warranty-policy.md`) Every completed repair comes with a warranty."
      )
    ).toBe("Warranty Policy Every completed repair comes with a warranty.");
  });

  it("strips prepositional inline citations without affecting normal sentences", () => {
    expect(
      stripInlineDocCitations(
        "Diagnostic fee is $79 per `price-list-march-2026.md`."
      )
    ).toBe("Diagnostic fee is $79.");
    expect(
      stripInlineDocCitations(
        "Our fee is $79 (not the old $59 from `price-list.md`)."
      )
    ).toBe("Our fee is $79 (not the old $59 from `price-list.md`).");
    expect(
      stripInlineDocCitations("Please check order TW-1024 with your email.")
    ).toBe("Please check order TW-1024 with your email.");
  });

  it("still extracts allowlisted cited doc filenames for bottom pills", () => {
    const raw =
      "Warranty Policy (`warranty-policy.md`) and Refund Policy (`refund-policy.md`, `unknown.md`).";
    expect(extractCitedDocNames(raw)).toEqual([
      "warranty-policy.md",
      "refund-policy.md",
    ]);
  });
});
