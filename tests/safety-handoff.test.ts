import { describe, expect, it, vi } from "vitest";
import {
  ensureMandatorySafetyHandoff,
  extractLatestUserText,
  isCancelOrRescheduleRequest,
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

describe("cancel/reschedule handoff detector", () => {
  it("matches explicit cancel or reschedule action requests", () => {
    expect(
      isCancelOrRescheduleRequest(
        "I need to cancel my repair scheduled for tomorrow morning (in 18 hours). What's the fee and can you cancel it for me?"
      )
    ).toBe(true);
    expect(isCancelOrRescheduleRequest("Please reschedule my appointment.")).toBe(true);
    expect(isCancelOrRescheduleRequest("I want to cancel my booking")).toBe(true);
    expect(isCancelOrRescheduleRequest("Could you reschedule my visit?")).toBe(true);
  });

  it("avoids false positives on pure policy questions", () => {
    expect(isCancelOrRescheduleRequest("What is your cancellation policy?")).toBe(false);
    expect(isCancelOrRescheduleRequest("How much is the late cancellation fee?")).toBe(false);
    expect(isCancelOrRescheduleRequest("How many times can I reschedule?")).toBe(false);
  });
});
