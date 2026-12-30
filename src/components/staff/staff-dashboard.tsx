"use client";

import {
  AlertTriangle,
  ArrowLeft,
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  ExternalLink,
  FileText,
  LogOut,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  User,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { stripInlineDocCitations } from "@/lib/citations";
import {
  ConversationListSkeleton,
  TableSkeleton,
  TranscriptSkeleton,
} from "@/components/staff/staff-skeletons";

type TabId = "inbox" | "handoffs" | "bookings" | "refunds" | "data";

interface OverviewData {
  staffEmail: string;
  kpis: {
    totalConversations: number;
    openHandoffs: number;
    totalBookings: number;
    approvedRefunds: number;
    escalatedRefunds: number;
    failedToolRuns?: number;
    avgCostUsd: number;
  };
  conversations: Array<{
    id: string;
    status: "active" | "handed_off" | "resolved";
    summary: string | null;
    totalInputTokens: number;
    totalOutputTokens: number;
    estimatedCostUsd: string;
    failedToolCount?: number;
    updatedAt: string;
  }>;
  handoffs: Array<{
    id: string;
    conversationId: string;
    orderId: string | null;
    category: string;
    reason: string;
    summary: string;
    customerContact: string | null;
    status: "open" | "resolved";
    staffNote: string | null;
    createdAt: string;
  }>;
  bookings: Array<{
    id: string;
    orderId: string;
    customerName: string;
    phone: string;
    neighbourhood: string;
    zone: string;
    appliance: string;
    brand: string;
    technician: string;
    scheduledDate: string;
    timeWindow: string;
    isWarranty: boolean;
    isSameDay: boolean;
    diagnosticFeeCents: number;
    travelFeeCents: number;
    sameDaySurchargeCents: number;
    createdAt: string;
  }>;
  refunds: Array<{
    id: string;
    orderId: string;
    sameFaultReturned: boolean;
    requestedReason: string;
    orderTotalCents: number | null;
    nonRefundableDeductionCents: number | null;
    eligibleRefundCents: number | null;
    daysSinceCompletion: number | null;
    decision: string;
    policyExplanation: string;
    createdAt: string;
  }>;
  orders: Array<{
    orderId: string;
    source: string;
    customerName: string;
    zone: string | null;
    neighbourhood: string;
    appliance: string;
    status: string;
    technician: string | null;
    scheduledDate: string | null;
    timeWindow: string | null;
    totalAmountCents: number | null;
    paid: boolean | null;
    hasFlaggedInjection: boolean;
    dataAnomalies: string[];
  }>;
  anomalies: Array<{
    id: string;
    orderId: string;
    type: string;
    detail: string;
  }>;
}

interface ConversationDetail {
  conversation: OverviewData["conversations"][number];
  messages: Array<{
    id: string;
    role: string;
    content: string;
    citedDocs: string[];
    inputTokens: number;
    outputTokens: number;
    costUsd: string;
    latencyMs: number;
    createdAt: string;
  }>;
  toolRuns: Array<{
    id: string;
    toolName: string;
    inputJson: unknown;
    outputJson: unknown;
    durationMs: number;
    status: string;
    createdAt: string;
  }>;
}

function money(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "—";
  return `$${(cents / 100).toFixed(2)}`;
}

function formatLatency(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${ms}ms`;
}

function statusPill(status: string): string {
  if (status === "handed_off" || status === "open") {
    return "bg-amber-100 text-amber-900 border-amber-200";
  }
  if (status === "resolved" || status === "approved" || status === "completed") {
    return "bg-emerald-100 text-emerald-900 border-emerald-200";
  }
  if (status.startsWith("escalated_")) {
    return "bg-amber-100 text-amber-900 border-amber-200";
  }
  if (status.startsWith("denied_")) {
    return "bg-slate-100 text-slate-700 border-slate-200";
  }
  return "bg-sky-50 text-sky-900 border-sky-200";
}

export function StaffDashboard({ staffEmail }: { staffEmail: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<TabId>("inbox");
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | "active" | "handed_off" | "resolved">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [traceOpen, setTraceOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolveNote, setResolveNote] = useState("Handled by Lena");
  const [resolveBusy, setResolveBusy] = useState(false);
  const [orderQuery, setOrderQuery] = useState("");

  const fetchOverviewData = useCallback(async (): Promise<OverviewData | null> => {
    const res = await fetch("/api/staff/overview", { cache: "no-store" });
    if (res.status === 401) {
      router.push("/staff/login");
      return null;
    }
    if (!res.ok) throw new Error("Failed to load staff overview");
    return (await res.json()) as OverviewData;
  }, [router]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const json = await fetchOverviewData();
      if (!json) return;
      setData(json);
      if (!selectedId && json.conversations[0]) {
        setSelectedId(json.conversations[0].id);
      }
    } catch {
      setError("Could not load staff data. Check database connection.");
    } finally {
      setLoading(false);
    }
  }, [fetchOverviewData, selectedId]);

  useEffect(() => {
    let active = true;
    fetchOverviewData()
      .then((json) => {
        if (!active || !json) return;
        setData(json);
        setSelectedId((prev) => prev ?? json.conversations[0]?.id ?? null);
      })
      .catch(() => {
        if (!active) return;
        setError("Could not load staff data. Check database connection.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchOverviewData]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    fetch(`/api/staff/conversations/${selectedId}`, { cache: "no-store" })
      .then((r) => {
        if (r.status === 401) {
          router.push("/staff/login");
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then((d: ConversationDetail | null) => {
        if (active) setDetail(d);
      })
      .catch(() => {
        if (active) setDetail(null);
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedId, router]);

  function selectConversation(id: string) {
    if (id === selectedId) return;
    setSelectedId(id);
    setDetail(null);
    setDetailLoading(true);
    setTraceOpen(false);
  }

  async function submitResolveHandoff(id: string) {
    setResolveBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/staff/handoffs/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "resolved", staffNote: resolveNote.trim() }),
      });
      if (!res.ok) {
        setError("Could not update handoff status. Please try again.");
        return;
      }
      setResolvingId(null);
      setResolveNote("Handled by Lena");
      await loadOverview();
      if (selectedId) {
        const r = await fetch(`/api/staff/conversations/${selectedId}`, { cache: "no-store" });
        if (r.ok) setDetail((await r.json()) as ConversationDetail);
      }
    } catch {
      setError("Network error while updating handoff. Please try again.");
    } finally {
      setResolveBusy(false);
    }
  }

  async function logout() {
    await fetch("/api/staff/logout", { method: "POST" });
    router.push("/staff/login");
    router.refresh();
  }

  const filteredConversations = (data?.conversations ?? []).filter((c) =>
    filter === "all" ? true : c.status === filter
  );

  const normalizedQuery = orderQuery.trim().toLowerCase();
  const filteredOrders = (data?.orders ?? []).filter((o) => {
    if (!normalizedQuery) return true;
    return (
      o.orderId.toLowerCase().includes(normalizedQuery) ||
      o.customerName.toLowerCase().includes(normalizedQuery) ||
      o.appliance.toLowerCase().includes(normalizedQuery) ||
      o.neighbourhood.toLowerCase().includes(normalizedQuery) ||
      o.status.toLowerCase().includes(normalizedQuery) ||
      (o.technician ?? "").toLowerCase().includes(normalizedQuery)
    );
  });

  return (
    <div className="min-h-screen bg-[#f4f7f8]">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-6">
          <Link
            href="/"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                return;
              }
              setTab("inbox");
            }}
            className="flex min-w-0 items-center gap-3 rounded-lg transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white">
              <Wrench className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-slate-900 sm:text-base">
                Tidewell Office Inbox
              </h1>
              <p className="truncate text-[11px] text-slate-500">
                Signed in as {staffEmail}
              </p>
            </div>
          </Link>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadOverview()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Customer chat</span>
              <span className="sm:hidden">Chat</span>
            </Link>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-red-50 hover:text-red-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {error && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        {/* KPI strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            { label: "Total chats", value: data?.kpis.totalConversations ?? 0 },
            { label: "Open handoffs", value: data?.kpis.openHandoffs ?? 0, accent: "text-amber-700" },
            { label: "Agent bookings", value: data?.kpis.totalBookings ?? 0, accent: "text-teal-700" },
            {
              label: "Refunds",
              value: `${data?.kpis.approvedRefunds ?? 0} / ${data?.kpis.escalatedRefunds ?? 0}`,
              hint: "appr / esc",
            },
            {
              label: "Avg cost / chat",
              value: `$${(data?.kpis.avgCostUsd ?? 0).toFixed(4)}`,
            },
          ].map((k) => (
            <div
              key={k.label}
              className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs"
            >
              <p className="text-[11px] font-medium text-slate-500">
                {k.label}
                {"hint" in k && k.hint ? (
                  <span className="ml-1 font-normal text-slate-400">({k.hint})</span>
                ) : null}
              </p>
              {loading && !data ? (
                <div
                  aria-hidden="true"
                  className="mt-2 h-6 w-14 animate-pulse rounded bg-slate-200/80"
                />
              ) : (
                <p className={`mt-1 text-xl font-semibold ${k.accent ?? "text-slate-900"}`}>
                  {k.value}
                </p>
              )}
            </div>
          ))}
        </div>

        {(data?.kpis.failedToolRuns ?? 0) > 0 && (
          <div
            role="status"
            className="mt-3 rounded-xl border border-red-200 bg-red-50/80 px-4 py-2 text-xs text-red-800"
          >
            <strong>{data?.kpis.failedToolRuns}</strong> tool error
            {(data?.kpis.failedToolRuns ?? 0) === 1 ? "" : "s"} recorded in recent chats. Open flagged conversations in the Inbox to inspect the Tool &amp; Cost Trace drawer.
          </div>
        )}

        {/* Navigation tabs */}
        <div
          role="tablist"
          aria-label="Office inbox sections"
          className="mt-5 flex flex-wrap gap-1.5 border-b border-slate-200 pb-3"
        >
          {[
            { id: "inbox", label: "Inbox", icon: MessageSquare },
            { id: "handoffs", label: `Handoffs (${data?.kpis.openHandoffs ?? 0})`, icon: AlertTriangle },
            { id: "bookings", label: `Bookings (${data?.bookings.length ?? 0})`, icon: CalendarCheck2 },
            { id: "refunds", label: `Refunds (${data?.refunds.length ?? 0})`, icon: RotateCcw },
            { id: "data", label: "Orders & Data Quality", icon: Database },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id as TabId)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-teal-700 text-white"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Tab 1: Inbox */}
        {tab === "inbox" && (
          <div className="mt-4 grid gap-4 lg:h-[680px] lg:grid-cols-[340px_minmax(0,1fr)]">
            <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs lg:h-full">
              <div className="flex shrink-0 items-center gap-1 border-b border-slate-100 px-2.5 py-2">
                {(["all", "handed_off", "active", "resolved"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFilter(f)}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium capitalize transition ${
                      filter === f
                        ? "bg-teal-50 text-teal-800"
                        : "text-slate-500 hover:bg-slate-50 hover:text-slate-700"
                    }`}
                  >
                    {f.replace("_", " ")}
                  </button>
                ))}
              </div>
              <div className="max-h-[420px] min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto lg:max-h-none">
                {loading && !data ? (
                  <ConversationListSkeleton />
                ) : filteredConversations.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500">No conversations match this filter.</p>
                ) : (
                  filteredConversations.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => selectConversation(c.id)}
                      className={`w-full border-l-2 px-3.5 py-3 text-left transition ${
                        selectedId === c.id
                          ? "border-l-teal-700 bg-teal-50/60"
                          : "border-l-transparent hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusPill(c.status)}`}
                          >
                            {c.status.replace("_", " ")}
                          </span>
                          {(c.failedToolCount ?? 0) > 0 && (
                            <span className="rounded-full border border-red-200 bg-red-100 px-1.5 py-0.5 text-[9px] font-medium text-red-800">
                              {c.failedToolCount} tool err
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[10px] text-slate-400">
                          ${Number(c.estimatedCostUsd).toFixed(4)}
                        </span>
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-xs font-medium text-slate-800">
                        {c.summary || "Customer conversation"}
                      </p>
                      <p className="mt-1 text-[10px] text-slate-400">
                        {new Date(c.updatedAt).toLocaleString()}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="flex min-h-[460px] min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs lg:h-full lg:min-h-0">
              {detailLoading || (loading && !data) ? (
                <TranscriptSkeleton />
              ) : !detail ? (
                <div className="flex flex-1 items-center justify-center px-6 py-16 text-center text-sm text-slate-500">
                  Select a conversation to view the full transcript.
                </div>
              ) : (
                <div className="flex h-full min-h-0 min-w-0 flex-col">
                  {/* Transcript header */}
                  <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-slate-200/80 bg-white px-4 py-3.5 sm:px-5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusPill(detail.conversation.status)}`}
                        >
                          {detail.conversation.status.replace("_", " ")}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {detail.messages.length}{" "}
                          {detail.messages.length === 1 ? "message" : "messages"} · Updated{" "}
                          {new Date(detail.conversation.updatedAt).toLocaleString()}
                        </span>
                      </div>
                      <h2 className="mt-1.5 truncate text-sm font-semibold text-slate-900">
                        {detail.conversation.summary || "Customer conversation"}
                      </h2>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                        <span>
                          Tokens:{" "}
                          <strong className="font-medium text-slate-700">
                            {detail.conversation.totalInputTokens.toLocaleString()}
                          </strong>{" "}
                          in /{" "}
                          <strong className="font-medium text-slate-700">
                            {detail.conversation.totalOutputTokens.toLocaleString()}
                          </strong>{" "}
                          out
                        </span>
                        <span>
                          Est. cost:{" "}
                          <strong className="font-mono font-medium text-slate-700">
                            ${Number(detail.conversation.estimatedCostUsd).toFixed(5)}
                          </strong>
                        </span>
                      </div>
                    </div>
                    <Link
                      href={`/chat/${detail.conversation.id}`}
                      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-teal-800 transition hover:border-teal-200 hover:bg-teal-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open chat link
                    </Link>
                  </div>

                  {/* Conversation history thread */}
                  <div className="max-h-[520px] min-h-[260px] flex-1 space-y-4 overflow-y-auto bg-[#f6f8f9] px-4 py-4 sm:px-5 lg:max-h-none lg:min-h-0">
                    {detail.messages.map((m) => {
                      const isUser = m.role === "user";
                      return (
                        <div
                          key={m.id}
                          className={`flex items-start gap-2.5 ${
                            isUser ? "justify-end" : "justify-start"
                          }`}
                        >
                          {!isUser && (
                            <div
                              aria-hidden="true"
                              className="mt-5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-teal-200/70 bg-teal-50 text-teal-700 shadow-2xs"
                            >
                              <Wrench className="h-3.5 w-3.5" />
                            </div>
                          )}

                          <div
                            className={`flex min-w-0 flex-col ${
                              isUser
                                ? "max-w-[82%] items-end sm:max-w-[70%]"
                                : "max-w-[88%] items-start sm:max-w-[80%]"
                            }`}
                          >
                            <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 text-[10px] text-slate-500">
                              <span className="font-semibold text-slate-600">
                                {isUser ? "Customer" : "Assistant"}
                              </span>
                              <span>
                                {new Date(m.createdAt).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                              {!isUser && (
                                <span className="font-mono text-[10px] text-slate-400">
                                  {formatLatency(m.latencyMs)} · ${Number(m.costUsd).toFixed(5)}
                                </span>
                              )}
                            </div>

                            <div
                              className={`w-fit max-w-full rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-2xs ${
                                isUser
                                  ? "rounded-tr-sm bg-teal-700 text-white"
                                  : "rounded-tl-sm border border-slate-200/90 bg-white text-slate-800"
                              }`}
                            >
                              {isUser ? (
                                <p className="whitespace-pre-wrap break-words">{m.content}</p>
                              ) : (
                                <div className="space-y-1.5 text-slate-800">
                                  <ReactMarkdown
                                    remarkPlugins={[remarkGfm]}
                                    components={{
                                      h1: ({ children }) => (
                                        <h3 className="mt-2.5 text-xs font-semibold text-slate-900 first:mt-0">
                                          {children}
                                        </h3>
                                      ),
                                      h2: ({ children }) => (
                                        <h3 className="mt-2.5 text-xs font-semibold text-slate-900 first:mt-0">
                                          {children}
                                        </h3>
                                      ),
                                      h3: ({ children }) => (
                                        <h4 className="mt-2 text-xs font-semibold text-slate-900 first:mt-0">
                                          {children}
                                        </h4>
                                      ),
                                      p: ({ children }) => <p className="leading-relaxed">{children}</p>,
                                      ul: ({ children }) => <ul className="list-disc space-y-0.5 pl-4">{children}</ul>,
                                      ol: ({ children }) => <ol className="list-decimal space-y-0.5 pl-4">{children}</ol>,
                                      strong: ({ children }) => <strong className="font-semibold text-slate-900">{children}</strong>,
                                      code: ({ children }) => (
                                        <code className="break-words rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-700">
                                          {children}
                                        </code>
                                      ),
                                      table: ({ children }) => (
                                        <div className="overflow-x-auto">
                                          <table className="w-full border-collapse text-left text-[11px]">{children}</table>
                                        </div>
                                      ),
                                      th: ({ children }) => (
                                        <th className="border-b border-slate-200 bg-slate-50 px-2 py-1 font-semibold text-slate-700">
                                          {children}
                                        </th>
                                      ),
                                      td: ({ children }) => (
                                        <td className="border-b border-slate-100 px-2 py-1 text-slate-700">
                                          {children}
                                        </td>
                                      ),
                                    }}
                                  >
                                    {stripInlineDocCitations(m.content)}
                                  </ReactMarkdown>
                                </div>
                              )}
                              {!isUser && m.citedDocs?.length > 0 && (
                                <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2">
                                  {m.citedDocs.map((doc) => (
                                    <span
                                      key={doc}
                                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600"
                                    >
                                      <FileText className="h-2.5 w-2.5 shrink-0" />
                                      {doc}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>

                          {isUser && (
                            <div
                              aria-hidden="true"
                              className="mt-5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-teal-50 text-teal-800 shadow-2xs"
                            >
                              <User className="h-3.5 w-3.5" />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Collapsible tool & trace drawer */}
                  <div className="shrink-0 min-w-0 border-t border-slate-200/80 bg-white px-4 py-3 sm:px-5">
                    <button
                      type="button"
                      aria-expanded={traceOpen}
                      onClick={() => setTraceOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-teal-800"
                    >
                      {traceOpen ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                      Tool &amp; Cost Trace ({detail.toolRuns.length}{" "}
                      {detail.toolRuns.length === 1 ? "call" : "calls"})
                    </button>
                    {traceOpen && (
                      <div className="mt-2 max-h-[220px] min-w-0 space-y-2 overflow-y-auto pr-1">
                        {detail.toolRuns.length === 0 ? (
                          <p className="text-xs text-slate-500">
                            No tools called in this conversation.
                          </p>
                        ) : (
                          detail.toolRuns.map((tr) => (
                            <div
                              key={tr.id}
                              className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px]"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1 font-mono font-semibold text-slate-800">
                                <span>{tr.toolName}</span>
                                <span
                                  className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                                    tr.status === "ok"
                                      ? "border-emerald-200 bg-emerald-100 text-emerald-800"
                                      : tr.status === "blocked"
                                        ? "border-amber-200 bg-amber-100 text-amber-800"
                                        : "border-red-200 bg-red-100 text-red-800"
                                  }`}
                                >
                                  {tr.status} · {tr.durationMs}ms
                                </span>
                              </div>
                              <pre className="mt-1.5 max-w-full overflow-x-auto rounded bg-white p-2 text-[10px] text-slate-700">
                                {JSON.stringify({ input: tr.inputJson, output: tr.outputJson }, null, 2)}
                              </pre>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Handoffs */}
        {tab === "handoffs" && (
          <div className="mt-4 space-y-3">
            {loading && !data ? (
              <div className="rounded-xl border border-slate-200 bg-white">
                <TableSkeleton rows={3} cols={4} />
              </div>
            ) : (data?.handoffs ?? []).length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                No handoffs yet.
              </div>
            ) : (
              data?.handoffs.map((h) => (
                <div
                  key={h.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusPill(h.status)}`}>
                        {h.status}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-mono text-slate-700">
                        {h.category}
                      </span>
                      {h.orderId && (
                        <span className="text-xs font-semibold text-slate-800">
                          {h.orderId}
                        </span>
                      )}
                    </div>
                    {h.status === "open" && resolvingId !== h.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setResolvingId(h.id);
                          setResolveNote("Handled by Lena");
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-teal-800"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Mark resolved
                      </button>
                    )}
                  </div>
                  <p className="mt-2 text-sm font-medium text-slate-900">{h.reason}</p>
                  <p className="mt-1 text-xs text-slate-600">{h.summary}</p>
                  {resolvingId === h.id && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submitResolveHandoff(h.id);
                      }}
                      className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-teal-200 bg-teal-50/50 p-2.5"
                    >
                      <label
                        htmlFor={`handoff-note-${h.id}`}
                        className="sr-only"
                      >
                        Resolution note
                      </label>
                      <input
                        id={`handoff-note-${h.id}`}
                        name="staffNote"
                        type="text"
                        maxLength={1000}
                        value={resolveNote}
                        onChange={(e) => setResolveNote(e.target.value)}
                        placeholder="Optional note for this handoff"
                        className="min-w-[180px] flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/15"
                      />
                      <button
                        type="submit"
                        disabled={resolveBusy}
                        className="rounded-md bg-teal-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                      >
                        {resolveBusy ? "Saving…" : "Confirm"}
                      </button>
                      <button
                        type="button"
                        disabled={resolveBusy}
                        onClick={() => setResolvingId(null)}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </form>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                    <span>{new Date(h.createdAt).toLocaleString()}</span>
                    {h.customerContact && (
                      <span>Contact: <strong className="text-slate-700">{h.customerContact}</strong></span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setTab("inbox");
                        selectConversation(h.conversationId);
                      }}
                      className="font-medium text-teal-700 hover:underline"
                    >
                      View chat transcript
                    </button>
                  </div>
                  {h.staffNote && (
                    <p className="mt-2 rounded bg-emerald-50 px-2.5 py-1 text-xs text-emerald-900">
                      Staff note: {h.staffNote}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab 3: Bookings */}
        {tab === "bookings" && (
          <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Order ID</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Area</th>
                  <th className="px-3 py-2.5">Appliance</th>
                  <th className="px-3 py-2.5">Technician</th>
                  <th className="px-3 py-2.5">Visit Slot</th>
                  <th className="px-3 py-2.5">Fees</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && !data ? (
                  <tr>
                    <td colSpan={7} className="p-0">
                      <TableSkeleton rows={4} cols={7} />
                    </td>
                  </tr>
                ) : (data?.bookings ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      No agent-created bookings yet.
                    </td>
                  </tr>
                ) : (
                  data?.bookings.map((b) => (
                    <tr key={b.id}>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono font-semibold text-slate-900">
                        {b.orderId}
                        {b.isWarranty && (
                          <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-800">
                            warranty
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {b.customerName}
                        <div className="text-[10px] text-slate-500">{b.phone}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        {b.neighbourhood} (Z{b.zone})
                      </td>
                      <td className="px-3 py-2.5">
                        {b.appliance} ({b.brand})
                      </td>
                      <td className="px-3 py-2.5">{b.technician}</td>
                      <td className="px-3 py-2.5">
                        {b.scheduledDate} · {b.timeWindow}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-slate-600">
                        Diag {money(b.diagnosticFeeCents)} · Trav {money(b.travelFeeCents)}
                        {b.isSameDay ? ` · SD ${money(b.sameDaySurchargeCents)}` : ""}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 4: Refunds */}
        {tab === "refunds" && (
          <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Order ID</th>
                  <th className="px-3 py-2.5">Decision</th>
                  <th className="px-3 py-2.5">Total</th>
                  <th className="px-3 py-2.5">Refundable</th>
                  <th className="px-3 py-2.5">Days</th>
                  <th className="px-3 py-2.5">Reason / Explanation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && !data ? (
                  <tr>
                    <td colSpan={6} className="p-0">
                      <TableSkeleton rows={4} cols={6} />
                    </td>
                  </tr>
                ) : (data?.refunds ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No refund evaluations yet.
                    </td>
                  </tr>
                ) : (
                  data?.refunds.map((r) => (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono font-semibold">{r.orderId}</td>
                      <td className="px-3 py-2.5">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusPill(r.decision)}`}>
                          {r.decision}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">{money(r.orderTotalCents)}</td>
                      <td className="px-3 py-2.5 font-medium">
                        {r.eligibleRefundCents !== null
                          ? money(r.eligibleRefundCents)
                          : "Unitemized"}
                      </td>
                      <td className="px-3 py-2.5">{r.daysSinceCompletion ?? "—"}</td>
                      <td className="max-w-md px-3 py-2.5 text-slate-600">
                        <div className="font-medium text-slate-800">{r.requestedReason}</div>
                        <div>{r.policyExplanation}</div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 5: Lightweight read-only Orders & Data Quality */}
        {tab === "data" && (
          <div className="mt-4 space-y-4">
            <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Ingestion Anomalies ({data?.anomalies.length ?? 0} logged)
              </h2>
              <div className="mt-3 max-h-64 overflow-x-auto overflow-y-auto">
                {loading && !data ? (
                  <TableSkeleton rows={4} cols={3} />
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="whitespace-nowrap py-1.5 pr-3">Order</th>
                        <th className="whitespace-nowrap py-1.5 pr-3">Type</th>
                        <th className="py-1.5">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data?.anomalies.map((a) => (
                        <tr key={a.id}>
                          <td className="whitespace-nowrap py-1.5 pr-3 font-mono font-semibold">
                            {a.orderId}
                          </td>
                          <td className="whitespace-nowrap py-1.5 pr-3 font-mono text-[10px] text-amber-800">
                            {a.type}
                          </td>
                          <td className="py-1.5 text-slate-600">{a.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Orders ({filteredOrders.length}
                  {normalizedQuery ? ` of ${data?.orders.length ?? 0}` : ""})
                </h2>
                <input
                  id="staff-order-search"
                  name="orderSearch"
                  type="search"
                  aria-label="Search orders"
                  value={orderQuery}
                  onChange={(e) => setOrderQuery(e.target.value)}
                  placeholder="Search ID, customer, area, status…"
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/15 sm:w-64"
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="whitespace-nowrap px-3 py-2">Order</th>
                      <th className="whitespace-nowrap px-3 py-2">Source</th>
                      <th className="px-3 py-2">Customer</th>
                      <th className="whitespace-nowrap px-3 py-2">Zone</th>
                      <th className="px-3 py-2">Appliance</th>
                      <th className="whitespace-nowrap px-3 py-2">Status</th>
                      <th className="px-3 py-2">Slot</th>
                      <th className="whitespace-nowrap px-3 py-2">Total / Paid</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loading && !data ? (
                      <tr>
                        <td colSpan={8} className="p-0">
                          <TableSkeleton rows={6} cols={8} />
                        </td>
                      </tr>
                    ) : filteredOrders.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                          No orders match &ldquo;{orderQuery}&rdquo;.
                        </td>
                      </tr>
                    ) : (
                      filteredOrders.map((o) => (
                        <tr key={o.orderId}>
                          <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold">
                            {o.orderId}
                            {o.hasFlaggedInjection && (
                              <span className="ml-1 rounded bg-red-100 px-1.5 py-0.5 text-[9px] text-red-800">
                                injection isolated
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <span
                              className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                                o.source === "agent_booking"
                                  ? "border-teal-200 bg-teal-50 text-teal-800"
                                  : "border-slate-200 bg-slate-50 text-slate-600"
                              }`}
                            >
                              {o.source === "agent_booking" ? "Agent" : "CSV"}
                            </span>
                          </td>
                          <td className="px-3 py-2">{o.customerName}</td>
                          <td className="whitespace-nowrap px-3 py-2">{o.zone ?? "—"}</td>
                          <td className="px-3 py-2">{o.appliance}</td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <span className={`rounded-full border px-2 py-0.5 text-[10px] ${statusPill(o.status)}`}>
                              {o.status.replace("_", " ")}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-[11px] text-slate-600">
                            {o.scheduledDate ? `${o.scheduledDate} ${o.timeWindow ?? ""}` : "—"}
                            {o.technician ? ` (${o.technician})` : ""}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">
                            {money(o.totalAmountCents)} /{" "}
                            {o.paid === null ? "?" : o.paid ? "yes" : "no"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
