import { Badge } from "@/components/ui/badge";
import { formatDate, formatDuration, formatTokens } from "@/lib/format";
import type { SessionRecord } from "@/lib/types";
import { cn } from "@/lib/utils";

interface SessionListProps {
  sessions: SessionRecord[];
  selectedTraceId?: string;
  onSelect: (traceId: string) => void;
}

export function SessionList({ sessions, selectedTraceId, onSelect }: SessionListProps) {
  if (sessions.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
        No sessions indexed yet. Run <code className="font-mono">hlog scan</code> first.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="px-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Sessions · {sessions.length}
      </div>
      <div className="flex max-h-64 flex-col gap-1.5 overflow-y-auto pr-1 lg:max-h-[calc(100vh-7rem)]">
        {sessions.map((session) => {
          const active = session.traceId === selectedTraceId;
          return (
            <button
              key={session.traceId}
              type="button"
              onClick={() => onSelect(session.traceId)}
              className={cn(
                "w-full cursor-pointer rounded-lg border p-3 text-left transition-colors hover:bg-accent",
                active ? "border-primary bg-accent" : "bg-card",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="line-clamp-2 text-sm font-medium leading-snug">{session.title}</span>
                <Badge variant={session.harness === "capy" ? "secondary" : "outline"}>{session.harness}</Badge>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span>{formatDate(session.startedAt)}</span>
                <span>{formatDuration(session.durationMs)}</span>
                <span>
                  {session.toolCalls} tools{session.toolErrors > 0 ? ` · ${session.toolErrors} err` : ""}
                </span>
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                in {formatTokens(session.inputTokens)} · out {formatTokens(session.outputTokens)} · cache{" "}
                {formatTokens(session.cacheReadTokens)}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
