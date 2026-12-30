import { describe, expect, it, vi } from "vitest";
import {
  ensureMandatorySafetyHandoff,
  extractLatestUserText,
  isElectricShockReport,
} from "@/agent/safety-handoff";
import type { AppDb } from "@/db/index";

describe("electric shock safety handoff detector", () => {
  it("matches explicit electric shock incidents", () => {
    expect(
      isElectricShockReport("My washing machine just gave me an electric shock when I touched it.")
    ).toBe(true);
    expect(isElectricShockReport("My dishwasher shocked me!")).toBe(true);
    expect(isElectricShockReport("I got a mild shock from the fridge door.")).toBe(true);
    expect(isElectricShockReport("This oven could electrocute someone.")).toBe(true);
  });

  it("avoids false positives on non-hazard wording", () => {
    expect(isElectricShockReport("I was shocked by the price on the invoice.")).toBe(false);
    expect(isElectricShockReport("The washing machine shock absorber seems loose.")).toBe(false);
    expect(isElectricShockReport("How much is a diagnostic visit?")).toBe(false);
  });

  it("extracts latest user message text cleanly", () => {
    expect(
      extractLatestUserText([
        { role: "user", content: "hi" },
        { role: "assistant", content: "hello" },
        { role: "user", content: "it gave me an electric shock" },
      ])
    ).toBe("it gave me an electric shock");
  });

  it("deduplicates repeat open electric_shock handoffs inside a transaction", async () => {
    const insertMock = vi.fn();
    const fakeTx = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              { id: "handoff-shock-1", reason: "Customer reported an electric shock" },
            ],
          }),
        }),
      }),
      insert: insertMock,
      update: vi.fn(),
    };
    const fakeDb = {
      transaction: async (fn: (tx: typeof fakeTx) => Promise<unknown>) =>
        fn(fakeTx),
    } as unknown as AppDb;

    const traces: Array<{
      toolName: string;
      inputJson: unknown;
      outputJson: unknown;
      durationMs: number;
      status: "ok" | "error" | "blocked";
    }> = [];

    const trace = await ensureMandatorySafetyHandoff({
      db: fakeDb,
      conversationId: "conv-shock-1",
      evalRunId: null,
      messages: [{ role: "user", content: "It gave me an electric shock again!" }],
      traces,
    });

    expect(trace).not.toBeNull();
    expect(trace?.outputJson).toMatchObject({
      handoffCreated: true,
      deduplicated: true,
      handoffId: "handoff-shock-1",
    });
    expect(insertMock).not.toHaveBeenCalled();
  });
});
