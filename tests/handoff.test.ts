import { describe, expect, it, vi } from "vitest";
import { createHandoffTool } from "@/agent/tools/handoff";
import type { ToolContext } from "@/agent/tools/types";
import { getBusinessNow } from "@/lib/clock";

describe("createHandoffTool deduplication", () => {
  it("returns existing open handoff without inserting a duplicate row", async () => {
    const insertMock = vi.fn();
    const fakeTx = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              { id: "handoff-existing-1", reason: "Customer asked for human" },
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
    } as unknown as ToolContext["db"];

    const traces: unknown[] = [];
    const handoffTool = createHandoffTool({
      db: fakeDb,
      conversationId: "conv-123",
      evalRunId: null,
      now: getBusinessNow({ APP_FIXED_NOW: "2026-12-01T09:00:00Z" }),
      onToolTrace: (t) => traces.push(t),
    });

    const res = await handoffTool.execute!(
      {
        category: "human_requested",
        reason: "Customer asked for human again",
        summary: "Second escalation request in same conversation.",
      },
      { toolCallId: "tc-dup", messages: [], context: {} as never }
    );

    expect(res).toMatchObject({
      handoffCreated: true,
      deduplicated: true,
      handoffId: "handoff-existing-1",
    });
    expect(insertMock).not.toHaveBeenCalled();
    expect(traces).toHaveLength(1);
  });
});
