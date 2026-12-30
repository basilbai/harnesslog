import { useEffect, useState } from "react";
import { Folder, GitBranch, Loader2, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Charts } from "@/components/Charts";
import { Timeline } from "@/components/Timeline";
import { formatDate, formatDuration, formatTokens } from "@/lib/format";
import type { AtfEvent, SessionRecord } from "@/lib/types";
import { cn } from "@/lib/utils";

interface SessionDetailProps {
  session: SessionRecord;
  events: AtfEvent[];
  total: number;
  loading: boolean;
  onLoadMore: () => void;
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "danger" }) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={cn("font-mono text-sm", tone === "danger" && "text-destructive")}>{value}</div>
    </div>
  );
}

export function SessionDetail({ session, events, total, loading, onLoadMore }: SessionDetailProps) {
  const [tab, setTab] = useState<"timeline" | "charts">("timeline");

  useEffect(() => {
    setTab("timeline");
  }, [session.traceId]);

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-start gap-2">
            <h1 className="min-w-0 flex-1 text-lg font-semibold leading-snug break-words">{session.title}</h1>
            <Badge variant={session.harness === "capy" ? "secondary" : "outline"}>{session.harness}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>{formatDate(session.startedAt)}</span>
            {session.model && <span className="font-mono">{session.model}</span>}
            {session.gitBranch && (
              <span className="inline-flex items-center gap-1">
                <GitBranch className="h-3 w-3" />
                {session.gitBranch}
              </span>
            )}
            {session.cwd && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <Folder className="h-3 w-3 shrink-0" />
                <span className="truncate">{session.cwd}</span>
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Messages" value={String(session.messages)} />
            <Stat label="Tool calls" value={String(session.toolCalls)} />
            <Stat label="Tool errors" value={String(session.toolErrors)} tone={session.toolErrors > 0 ? "danger" : undefined} />
            <Stat label="Duration" value={formatDuration(session.durationMs)} />
            <Stat label="Input tokens" value={formatTokens(session.inputTokens)} />
            <Stat label="Output tokens" value={formatTokens(session.outputTokens)} />
            <Stat label="Cache read" value={formatTokens(session.cacheReadTokens)} />
            <Stat label="Peak context" value={formatTokens(session.peakContextTokens)} />
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center gap-1 rounded-lg border bg-card p-1">
        {(["timeline", "charts"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={cn(
              "cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              tab === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent",
            )}
          >
            {value === "timeline" ? "Timeline" : "Context & cost"}
          </button>
        ))}
        <span className="ml-auto pr-2 text-xs text-muted-foreground">
          {events.length} of {total} events loaded
        </span>
      </div>

      {loading && events.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading events…
        </div>
      ) : tab === "timeline" ? (
        <Timeline events={events} />
      ) : (
        <Charts events={events} session={session} />
      )}

      {events.length < total && (
        <div className="flex justify-center pb-6">
          <Button variant="outline" onClick={onLoadMore} disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            Load more ({total - events.length} remaining)
          </Button>
        </div>
      )}
    </div>
  );
}
