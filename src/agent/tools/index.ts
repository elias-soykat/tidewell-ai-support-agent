import { createCalculateQuoteTool } from "@/agent/tools/calculate-quote";
import { createCheckAvailabilityTool } from "@/agent/tools/check-availability";
import { createBookingTool } from "@/agent/tools/create-booking";
import { createEvaluateRefundTool } from "@/agent/tools/evaluate-refund";
import { createHandoffTool } from "@/agent/tools/handoff";
import { createLookupOrderTool } from "@/agent/tools/lookup-order";
import type { ToolContext } from "@/agent/tools/types";

export function createAgentTools(ctx: ToolContext) {
  return {
    lookup_order: createLookupOrderTool(ctx),
    check_availability: createCheckAvailabilityTool(ctx),
    create_booking: createBookingTool(ctx),
    evaluate_and_process_refund: createEvaluateRefundTool(ctx),
    handoff_to_human: createHandoffTool(ctx),
    calculate_quote_estimate: createCalculateQuoteTool(ctx),
  };
}
