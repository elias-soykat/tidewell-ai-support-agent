"use client";

import { CalendarCheck2, CheckCircle2, Clock, FileText, Phone, ShieldAlert } from "lucide-react";

interface BookingCardData {
  created: true;
  orderId: string;
  technician: string;
  scheduledDate: string;
  scheduledWeekday?: string | null;
  timeWindow: string;
  zone: string;
  neighbourhood: string;
  isWarranty?: boolean;
  isSameDay?: boolean;
  deduplicated?: boolean;
  fees?: {
    diagnosticFee: string;
    travelFee: string;
    sameDaySurcharge: string;
  };
}

interface RefundCardData {
  verified: true;
  orderId: string;
  decision: string;
  eligibleRefundFormatted?: string | null;
  nonRefundableDeductionFormatted?: string | null;
  offerWarrantyVisit?: boolean;
  handoffCreated?: boolean;
  policyExplanation: string;
}

interface HandoffCardData {
  handoffCreated: true;
  category: string;
  reason: string;
  sla: string;
  urgentPhone: string;
}

export function ToolResultCard({
  toolName,
  output,
}: {
  toolName: string;
  output: unknown;
}) {
  if (!output || typeof output !== "object") return null;
  const data = output as Record<string, unknown>;

  if (toolName === "create_booking" && data.created === true) {
    const b = data as unknown as BookingCardData;
    return (
      <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 text-xs text-slate-800">
        <div className="flex items-center gap-2 font-semibold text-teal-900">
          <CalendarCheck2 className="h-4 w-4 text-teal-700" />
          <span>
            {b.deduplicated ? "Booking Already Confirmed" : "Repair Visit Confirmed"} — {b.orderId}
          </span>
          {b.isWarranty && (
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
              Warranty
            </span>
          )}
        </div>
        <div className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-slate-700 sm:grid-cols-2">
          <div>
            <span className="font-medium text-slate-900">Date:</span>{" "}
            {b.scheduledWeekday ? `${b.scheduledWeekday}, ` : ""}
            {b.scheduledDate}
          </div>
          <div>
            <span className="font-medium text-slate-900">Window:</span> {b.timeWindow}
          </div>
          <div>
            <span className="font-medium text-slate-900">Technician:</span> {b.technician}
          </div>
          <div>
            <span className="font-medium text-slate-900">Area:</span> {b.neighbourhood} (Zone {b.zone})
          </div>
        </div>
        {b.fees && (
          <div className="mt-2 border-t border-teal-200/70 pt-2 text-[11px] text-slate-600">
            Diagnostic: {b.fees.diagnosticFee} · Travel: {b.fees.travelFee}
            {b.isSameDay ? ` · Same-day: ${b.fees.sameDaySurcharge}` : ""}
          </div>
        )}
      </div>
    );
  }

  if (toolName === "evaluate_and_process_refund" && data.verified === true) {
    const r = data as unknown as RefundCardData;
    const isApproved = r.decision === "approved";
    const isEscalated = r.decision.startsWith("escalated_");
    return (
      <div
        className={`mt-3 rounded-xl border p-3.5 text-xs ${
          isApproved
            ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
            : isEscalated
              ? "border-amber-200 bg-amber-50/80 text-amber-950"
              : "border-slate-200 bg-slate-50 text-slate-800"
        }`}
      >
        <div className="flex items-center gap-2 font-semibold">
          {isApproved ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          ) : isEscalated ? (
            <Clock className="h-4 w-4 text-amber-700" />
          ) : (
            <ShieldAlert className="h-4 w-4 text-slate-600" />
          )}
          <span>
            Refund {isApproved ? "Approved" : isEscalated ? "Escalated for Review" : "Not Eligible"} — {r.orderId}
          </span>
        </div>
        {r.eligibleRefundFormatted && (
          <div className="mt-1.5 font-medium">
            Refund amount: {r.eligibleRefundFormatted}
            {r.nonRefundableDeductionFormatted
              ? ` (deducted ${r.nonRefundableDeductionFormatted} non-refundable fees)`
              : ""}
          </div>
        )}
        <p className="mt-1 leading-relaxed opacity-90">{r.policyExplanation}</p>
      </div>
    );
  }

  if (toolName === "handoff_to_human" && data.handoffCreated === true) {
    const h = data as unknown as HandoffCardData;
    return (
      <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50/80 p-3.5 text-xs text-sky-950">
        <div className="flex items-center gap-2 font-semibold">
          <Phone className="h-4 w-4 text-sky-700" />
          <span>Passed to the Tidewell Office</span>
        </div>
        <p className="mt-1 text-sky-900">
          <span className="font-medium">Reason:</span> {h.reason}
        </p>
        <p className="mt-1 text-sky-800">
          {h.sla} For urgent matters, call <strong>{h.urgentPhone}</strong>.
        </p>
      </div>
    );
  }

  return null;
}

const KNOWN_CLIENT_DOC_FILENAMES = new Set([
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

export function CitationPills({ text }: { text: string }) {
  const matches = Array.from(
    new Set(
      (text.match(/[a-z0-9-]+\.(?:md|txt)/gi) ?? [])
        .map((m) => m.toLowerCase())
        .filter((m) => KNOWN_CLIENT_DOC_FILENAMES.has(m))
    )
  ).slice(0, 4);

  if (matches.length === 0) return null;

  return (
    <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2">
      {matches.map((doc) => (
        <span
          key={doc}
          className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600"
        >
          <FileText className="h-2.5 w-2.5 shrink-0" />
          {doc}
        </span>
      ))}
    </div>
  );
}
