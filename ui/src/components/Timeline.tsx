import { AlertTriangle, Bot, Coins, User, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatTokens, toolInputSummary, truncateText } from "@/lib/format";
import { buildTimeline, type TimelineItem, type TimelineTool } from "@/lib/timeline";
import type { AtfEvent, MessageEvent, UsageEvent } from "@/lib/types";
import { cn } from "@/lib/utils";

interface TimelineProps {
  events: AtfEvent[];
}

function MessageItem({ event }: { event: MessageEvent }) {
  const blocks = event.content.filter((block) => block.kind === "text" || block.kind === "thinking");
  const isUser = event.role === "user";
  return (
    <div className="flex gap-3">
      <div
        className={cn(
          "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border",
          isUser ? "bg-secondary text-secondary-foreground" : "bg-primary text-primary-foreground",
        )}
      >
        {isUser ? <User className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
      </div>
      <Card className={cn("min-w-0 flex-1", isUser && "bg-secondary/50")}>
        <CardContent className="space-y-2 p-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{isUser ? "User" : "Assistant"}</span>
            <span>seq {event.seq}</span>
            {event.turn !== undefined && <span>turn {event.turn}</span>}
          </div>
          {blocks.length === 0 && <div className="text-sm italic text-muted-foreground">(no text)</div>}
          {blocks.map((block, index) =>
            block.kind === "thinking" ? (
              <details key={index} className="text-xs text-muted-foreground">
                <summary className="cursor-pointer select-none">Thinking</summary>
                <pre className="mt-1 whitespace-pre-wrap font-mono text-xs">{truncateText(block.text ?? "", 4000)}</pre>
              </details>
            ) : (
              <div key={index} className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                {truncateText(block.text ?? "", 4000)}
              </div>
            ),
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ToolItem({ item }: { item: TimelineTool }) {
  const tool = item.call?.tool ?? item.result?.call_id ?? "tool";
  const status = item.result?.status ?? (item.call ? "pending" : "unknown");
  const summary = item.call ? toolInputSummary(item.call.tool, item.call.input) : "";
  const output = item.result?.output?.text ?? "";
  return (
    <Card className={cn("min-w-0", item.result?.status === "error" && "border-destructive/40")}>
      <CardContent className="space-y-2 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Wrench className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="font-mono text-xs font-semibold">{tool}</span>
          {item.call?.tool_kind && <Badge variant="outline">{item.call.tool_kind}</Badge>}
          <Badge
            variant={
              item.result?.status === "error" ? "destructive" : item.result?.status === "ok" ? "success" : "secondary"
            }
          >
            {status}
          </Badge>
          {item.result?.duration_ms !== undefined && (
            <span className="text-xs text-muted-foreground">{item.result.duration_ms} ms</span>
          )}
          <span className="ml-auto font-mono text-[11px] text-muted-foreground">seq {item.call?.seq ?? item.result?.seq}</span>
        </div>

        {summary && (
          <div className="truncate rounded-md bg-muted px-2 py-1 font-mono text-xs" title={summary}>
            {truncateText(summary, 400)}
          </div>
        )}

        {item.result && (
          <div>
            {output ? (
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-background p-2 font-mono text-xs">
                {truncateText(output, 4000)}
              </pre>
            ) : (
              <div className="text-xs text-muted-foreground">(no output captured)</div>
            )}
          </div>
        )}

        {item.error && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="break-words">
              {item.error.kind}: {item.error.message}
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function UsageItem({ event }: { event: UsageEvent }) {
  const parts: string[] = [];
  if (event.input_tokens) parts.push(`in ${formatTokens(event.input_tokens)}`);
  if (event.output_tokens) parts.push(`out ${formatTokens(event.output_tokens)}`);
  if (event.cache_read_tokens) parts.push(`cache read ${formatTokens(event.cache_read_tokens)}`);
  if (event.cache_write_tokens) parts.push(`cache write ${formatTokens(event.cache_write_tokens)}`);
  if (event.context_tokens) parts.push(`ctx ${formatTokens(event.context_tokens)}`);
  return (
    <div className="flex items-center gap-2 pl-10 text-[11px] text-muted-foreground">
      <Coins className="h-3 w-3" />
      <span>
        {event.scope} usage · {parts.length > 0 ? parts.join(" · ") : "no tokens"}
      </span>
    </div>
  );
}

function renderItem(item: TimelineItem, index: number) {
  if (item.kind === "message") return <MessageItem key={index} event={item.event} />;
  if (item.kind === "tool") return <ToolItem key={index} item={item} />;
  if (item.kind === "usage") return <UsageItem key={index} event={item.event} />;
  if (item.kind === "error") {
    return (
      <div
        key={index}
        className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
      >
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span className="break-words">
          {item.event.kind}: {item.event.message}
        </span>
      </div>
    );
  }
  return (
    <div key={index} className="text-xs text-muted-foreground">
      {item.event.type} · seq {item.event.seq}
    </div>
  );
}

export function Timeline({ events }: TimelineProps) {
  const items = buildTimeline(events);
  if (items.length === 0) {
    return <div className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">No events in this window.</div>;
  }
  return <div className="space-y-3">{items.map(renderItem)}</div>;
}
