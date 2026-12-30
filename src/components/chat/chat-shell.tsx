"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from "ai";
import { ArrowUp, MessageSquarePlus, ShieldCheck, Square, Wrench } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CitationPills, ToolResultCard } from "@/components/chat/message-cards";
import { stripInlineDocCitations } from "@/lib/citations";

let clientSessionGen = 0;

const STARTER_PROMPTS = [
  "How much is a visit and do you cover Pinecrest?",
  "I want to check the status of my repair order.",
  "I need to book a washing machine repair.",
  "What is your warranty and refund policy?",
];

const MAX_COMPOSER_HEIGHT = 168;

function hasRenderableToolCard(part: UIMessage["parts"][number]): boolean {
  if (!isToolUIPart(part) || part.state !== "output-available") return false;
  if (!part.output || typeof part.output !== "object") return false;
  const toolName = getToolName(part);
  const data = part.output as Record<string, unknown>;
  if (toolName === "create_booking") return data.created === true;
  if (toolName === "evaluate_and_process_refund") return data.verified === true;
  if (toolName === "handoff_to_human") return data.handoffCreated === true;
  return false;
}

function resizeTextarea(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = "auto";
  const nextHeight = Math.min(el.scrollHeight, MAX_COMPOSER_HEIGHT);
  el.style.height = `${Math.max(nextHeight, 24)}px`;
  el.style.overflowY = el.scrollHeight > MAX_COMPOSER_HEIGHT ? "auto" : "hidden";
}

export interface InitialChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCards?: Array<{ toolName: string; output: unknown }>;
}

export function ChatShell({
  initialConversationId = null,
  initialMessages = [],
}: {
  initialConversationId?: string | null;
  initialMessages?: InitialChatMessage[];
}) {
  const router = useRouter();
  const [conversationId, setConversationId] = useState<string | null>(
    initialConversationId
  );
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const mappedInitial = useMemo<UIMessage[]>(
    () =>
      initialMessages.map((m) => {
        const textPart: UIMessage["parts"][number] = {
          type: "text",
          text: m.content,
        };
        const toolParts = (m.toolCards ?? []).map((card, idx) => ({
          type: `tool-${card.toolName}` as `tool-${string}`,
          toolCallId: `restored-${m.id}-${idx}`,
          state: "output-available" as const,
          input: {},
          output: card.output,
        }));
        return {
          id: m.id,
          role: m.role,
          parts: [textPart, ...toolParts] as UIMessage["parts"],
        };
      }),
    [initialMessages]
  );

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        fetch: async (url, init) => {
          const genAtStart = clientSessionGen;
          const res = await fetch(url, init);
          const returnedId = res.headers.get("x-conversation-id");
          if (returnedId && clientSessionGen === genAtStart) {
            setConversationId(returnedId);
            const targetPath = `/chat/${returnedId}`;
            // Update URL smoothly without unmounting or interrupting the active stream.
            if (window.location.pathname !== targetPath) {
              window.history.replaceState(null, "", targetPath);
            }
          }
          return res;
        },
      }),
    []
  );

  const { messages, setMessages, sendMessage, stop, regenerate, status, error } = useChat({
    id: initialConversationId ?? "new-chat",
    messages: mappedInitial,
    transport,
  });

  useEffect(() => {
    endRef.current?.scrollIntoView({
      behavior: status === "streaming" ? "auto" : "smooth",
    });
  }, [messages, status]);

  useEffect(() => {
    resizeTextarea(textareaRef.current);
  }, [input]);

  useEffect(() => {
    const onResize = () => resizeTextarea(textareaRef.current);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const isBusy = status === "submitted" || status === "streaming";

  function handleSend(text: string) {
    const trimmed = text.trim();
    if (!trimmed || isBusy) return;
    setInput("");
    void sendMessage({ text: trimmed }, { body: { conversationId } });
  }

  function handleNewChat() {
    clientSessionGen += 1;
    void stop();
    setConversationId(null);
    setMessages([]);
    setInput("");
    if (window.location.pathname !== "/") {
      router.push("/");
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#f4f7f8]">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/" onClick={() => { clientSessionGen += 1; }} className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white shadow-xs">
              <Wrench className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold tracking-tight text-slate-900 sm:text-base">
                Tidewell Appliance Repair
              </h1>
              <p className="truncate text-[11px] text-slate-500">
                <span className="hidden sm:inline">Harlow Bay · Mon–Fri 8–18, Sat 9–14 · </span>
                <span className="sm:hidden">Harlow Bay · </span>
                (555) 010-0100
              </p>
            </div>
          </Link>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleNewChat}
              aria-label="New chat"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New chat</span>
            </button>
            <Link
              href="/staff"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
              Staff view
            </Link>
          </div>
        </div>
      </header>

      {/* Main chat area */}
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 py-6 sm:px-6">
        {messages.length === 0 ? (
          <div className="my-auto flex flex-col items-center text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-700/10 text-teal-800">
              <Wrench className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              How can we help with your appliance today?
            </h2>
            <p className="mt-2 max-w-lg text-sm text-slate-600">
              Get instant answers on pricing, service areas, warranties, order status,
              or book a technician visit. When something needs our office team, I&apos;ll
              pass your chat straight to Lena.
            </p>
            <div className="mt-6 grid w-full max-w-2xl gap-2.5 sm:grid-cols-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => handleSend(prompt)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-sm font-medium text-slate-700 shadow-2xs transition hover:border-teal-300 hover:bg-teal-50/40 hover:text-teal-900 hover:shadow-xs"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4 pb-6">
            {messages.map((m) => {
              const isUser = m.role === "user";
              const fullText = m.parts
                .filter(
                  (p): p is { type: "text"; text: string } =>
                    p.type === "text" && typeof p.text === "string"
                )
                .map((p) => p.text)
                .join("");
              const trimmedText = fullText.trim();
              const visibleToolParts = m.parts.filter(hasRenderableToolCard);

              // Never render an empty assistant bubble while tools run or before text streams.
              if (!isUser && !trimmedText && visibleToolParts.length === 0) {
                return null;
              }

              return (
                <div
                  key={m.id}
                  className={`flex items-start gap-2.5 ${isUser ? "justify-end" : "justify-start"}`}
                >
                  {!isUser && (
                    <div
                      aria-hidden="true"
                      className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-teal-200/70 bg-teal-50 text-teal-700 shadow-2xs"
                    >
                      <Wrench className="h-3.5 w-3.5" />
                    </div>
                  )}
                  <div
                    className={`min-w-0 max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-xs sm:max-w-[78%] ${
                      isUser
                        ? "rounded-tr-md bg-teal-700 text-white"
                        : "rounded-tl-md border border-slate-200/90 bg-white text-slate-800"
                    }`}
                  >
                    {isUser ? (
                      <p className="whitespace-pre-wrap break-words">{fullText}</p>
                    ) : (
                      <>
                        {trimmedText ? (
                          <div className="space-y-2 text-sm leading-relaxed text-slate-800">
                            <ReactMarkdown
                              remarkPlugins={[remarkGfm]}
                              components={{
                                p: ({ children }) => <p className="leading-relaxed">{children}</p>,
                                ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
                                ol: ({ children }) => <ol className="list-decimal space-y-1 pl-5">{children}</ol>,
                                li: ({ children }) => <li className="leading-relaxed">{children}</li>,
                                strong: ({ children }) => <strong className="font-semibold text-slate-900">{children}</strong>,
                                code: ({ children }) => (
                                  <code className="break-words rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[12px] text-slate-700">
                                    {children}
                                  </code>
                                ),
                                table: ({ children }) => (
                                  <div className="overflow-x-auto">
                                    <table className="w-full border-collapse text-left text-xs">{children}</table>
                                  </div>
                                ),
                                th: ({ children }) => (
                                  <th className="border-b border-slate-200 bg-slate-50 px-2 py-1.5 font-semibold text-slate-700">
                                    {children}
                                  </th>
                                ),
                                td: ({ children }) => (
                                  <td className="border-b border-slate-100 px-2 py-1.5 text-slate-700">
                                    {children}
                                  </td>
                                ),
                              }}
                            >
                              {stripInlineDocCitations(fullText)}
                            </ReactMarkdown>
                          </div>
                        ) : null}

                        {visibleToolParts.map((part, idx) => (
                          <ToolResultCard
                            key={`${m.id}-tool-${idx}`}
                            toolName={getToolName(part as Parameters<typeof getToolName>[0])}
                            output={(part as { output: unknown }).output}
                          />
                        ))}

                        {trimmedText ? <CitationPills text={fullText} /> : null}
                      </>
                    )}
                  </div>
                </div>
              );
            })}

            {isBusy &&
              (() => {
                const last = messages[messages.length - 1];
                const lastHasVisibleContent =
                  last?.role === "assistant" &&
                  (last.parts.some(
                    (p) =>
                      p.type === "text" &&
                      typeof p.text === "string" &&
                      p.text.trim().length > 0
                  ) ||
                    last.parts.some(hasRenderableToolCard));
                if (lastHasVisibleContent) return null;
                return (
                  <div
                    className="flex items-start gap-2.5 justify-start"
                    role="status"
                    aria-live="polite"
                  >
                    <div
                      aria-hidden="true"
                      className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-teal-200/70 bg-teal-50 text-teal-700 shadow-2xs"
                    >
                      <Wrench className="h-3.5 w-3.5" />
                    </div>
                    <div className="inline-flex items-center gap-2.5 rounded-2xl rounded-tl-md border border-slate-200/90 bg-white px-4 py-3 text-sm text-slate-500 shadow-xs">
                      <span className="inline-flex items-center gap-1" aria-hidden="true">
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-teal-600/80 [animation-delay:-0.3s]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-teal-600/80 [animation-delay:-0.15s]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-teal-600/80" />
                      </span>
                      <span>Checking Tidewell records…</span>
                    </div>
                  </div>
                );
              })()}

            {error && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800"
              >
                <span>
                  {error.message &&
                  error.message.includes("Retry") &&
                  error.message.length < 180
                    ? error.message
                    : (
                        <>
                          Connection interrupted reaching support. Please try again or call{" "}
                          <strong>(555) 010-0100</strong>.
                        </>
                      )}
                </span>
                <button
                  type="button"
                  onClick={() => void regenerate({ body: { conversationId } })}
                  className="shrink-0 rounded-md border border-red-300 bg-white px-2.5 py-1 text-[11px] font-medium text-red-800 transition hover:bg-red-100"
                >
                  Retry
                </button>
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </main>

      {/* Composer */}
      <footer className="sticky bottom-0 border-t border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-4xl px-4 pb-2.5 pt-3 sm:px-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend(input);
            }}
            className="flex items-end gap-2 rounded-2xl border border-slate-300 bg-white px-3 py-2 shadow-xs transition focus-within:border-teal-600 focus-within:ring-2 focus-within:ring-teal-600/15"
          >
            <textarea
              ref={textareaRef}
              id="chat-message-input"
              name="message"
              aria-label="Message Tidewell support"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                resizeTextarea(e.target);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend(input);
                }
              }}
              rows={1}
              placeholder="Ask about pricing, orders, or bookings…"
              className="block max-h-[168px] min-h-[24px] flex-1 resize-none overflow-y-hidden bg-transparent px-1 py-1.5 text-sm leading-6 text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            {isBusy ? (
              <button
                type="button"
                onClick={() => void stop()}
                aria-label="Stop generating"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-700 transition hover:bg-slate-100"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() || isBusy}
                aria-label="Send message"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            )}
          </form>
          <p className="mt-1.5 hidden text-center text-[11px] text-slate-400 sm:block">
            Enter to send · Shift+Enter for new line
          </p>
        </div>
      </footer>
    </div>
  );
}
