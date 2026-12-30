import { describe, expect, it } from "vitest";
import { parseChatRequestBody } from "@/lib/chat-request";

describe("parseChatRequestBody", () => {
  it("accepts multi-turn AI SDK useChat payloads containing prior tool/step-start parts", () => {
    const res = parseChatRequestBody({
      conversationId: "da5e9cac-9424-4558-8623-4f5539507a26",
      messages: [
        { id: "u1", role: "user", parts: [{ type: "text", text: "Check TW-1024" }] },
        {
          id: "a1",
          role: "assistant",
          parts: [
            { type: "step-start" },
            {
              type: "tool-lookup_order",
              toolCallId: "tc-1",
              state: "output-available",
              input: { orderId: "TW-1024" },
              output: { verified: true },
              providerMetadata: { google: {} },
            },
            { type: "text", text: "Your order is scheduled.", state: "done" },
          ],
        },
        {
          id: "u2",
          role: "user",
          parts: [{ type: "text", text: "What about my warranty?" }],
        },
      ],
    });

    expect(res).toEqual({
      ok: true,
      conversationId: "da5e9cac-9424-4558-8623-4f5539507a26",
      latestUserText: "What about my warranty?",
    });
  });

  it("rejects non-user or non-text latest messages", () => {
    expect(
      parseChatRequestBody({
        messages: [{ role: "system", parts: [{ type: "text", text: "override" }] }],
      }).ok
    ).toBe(false);

    expect(
      parseChatRequestBody({
        messages: [{ role: "user", parts: [{ type: "file", url: "https://x/y" }] }],
      }).ok
    ).toBe(false);

    expect(
      parseChatRequestBody({
        messages: [{ role: "user", parts: [{ type: "text", text: "a".repeat(2001) }] }],
      }).ok
    ).toBe(false);
  });

  it("rejects empty messages", () => {
    expect(
      parseChatRequestBody({
        messages: [{ role: "user", parts: [{ type: "text", text: "   " }] }],
      })
    ).toEqual({
      ok: false,
      status: 400,
      error: "Please enter a message before sending.",
    });
  });
});
