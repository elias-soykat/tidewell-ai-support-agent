export function ConversationListSkeleton() {
  return (
    <div role="status" aria-label="Loading conversations" className="divide-y divide-slate-100">
      <span className="sr-only">Loading conversations…</span>
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="animate-pulse px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="h-4 w-16 rounded-full bg-slate-200/80" />
            <div className="h-3 w-12 rounded bg-slate-100" />
          </div>
          <div className="mt-2 h-3.5 w-4/5 rounded bg-slate-200/75" />
          <div className="mt-1.5 h-3 w-1/2 rounded bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

export function TranscriptSkeleton() {
  return (
    <div role="status" aria-label="Loading transcript" className="flex h-full min-h-0 min-w-0 flex-1 flex-col animate-pulse">
      <span className="sr-only">Loading transcript…</span>

      {/* Header skeleton */}
      <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-slate-200/80 bg-white px-4 py-3.5 sm:px-5">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2">
            <div className="h-4 w-14 rounded-full bg-slate-200/90" />
            <div className="h-3 w-44 rounded bg-slate-100" />
          </div>
          <div className="h-4 w-3/5 max-w-xs rounded bg-slate-200/85" />
          <div className="h-3 w-52 max-w-full rounded bg-slate-100" />
        </div>
        <div className="h-8 w-28 shrink-0 rounded-lg border border-slate-200 bg-slate-50" />
      </div>

      {/* Conversation thread skeleton */}
      <div className="min-h-[320px] flex-1 space-y-5 overflow-hidden bg-[#f6f8f9] px-4 py-5 sm:px-5 lg:min-h-0">
        {/* Customer bubble (right) */}
        <div className="flex items-start justify-end gap-2.5">
          <div className="flex w-[65%] max-w-sm flex-col items-end gap-1.5">
            <div className="h-2.5 w-24 rounded bg-slate-200/70" />
            <div className="h-10 w-full rounded-2xl rounded-tr-sm bg-teal-700/20" />
          </div>
          <div className="mt-4 h-7 w-7 shrink-0 rounded-full bg-teal-100" />
        </div>

        {/* Assistant card (left) */}
        <div className="flex items-start justify-start gap-2.5">
          <div className="mt-4 h-7 w-7 shrink-0 rounded-lg bg-teal-100/80" />
          <div className="flex w-[80%] max-w-xl flex-col items-start gap-1.5">
            <div className="h-2.5 w-36 rounded bg-slate-200/70" />
            <div className="w-full space-y-2.5 rounded-2xl rounded-tl-sm border border-slate-200/80 bg-white p-4 shadow-2xs">
              <div className="h-3 w-2/5 rounded bg-slate-200/80" />
              <div className="h-3 w-full rounded bg-slate-100" />
              <div className="h-3 w-11/12 rounded bg-slate-100" />
              <div className="h-3 w-4/5 rounded bg-slate-100" />
              <div className="flex gap-2 border-t border-slate-100 pt-2.5">
                <div className="h-4 w-28 rounded-full bg-slate-100" />
                <div className="h-4 w-24 rounded-full bg-slate-100" />
              </div>
            </div>
          </div>
        </div>

        {/* Follow-up customer bubble (right) */}
        <div className="flex items-start justify-end gap-2.5">
          <div className="flex w-[45%] max-w-xs flex-col items-end gap-1.5">
            <div className="h-2.5 w-20 rounded bg-slate-200/70" />
            <div className="h-9 w-full rounded-2xl rounded-tr-sm bg-teal-700/15" />
          </div>
          <div className="mt-4 h-7 w-7 shrink-0 rounded-full bg-teal-100" />
        </div>
      </div>

      {/* Bottom tool trace bar skeleton */}
      <div className="shrink-0 border-t border-slate-200/80 bg-white px-4 py-3 sm:px-5">
        <div className="h-4 w-40 rounded bg-slate-200/75" />
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 5, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div role="status" aria-label="Loading records" className="animate-pulse p-4">
      <span className="sr-only">Loading records…</span>
      <div className="space-y-3">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {Array.from({ length: cols }).map((__, c) => (
              <div
                key={c}
                className={`h-4 rounded ${c === 0 ? "bg-slate-200/85" : "bg-slate-100"}`}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
