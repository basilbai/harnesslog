import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDuration, formatTokens } from "@/lib/format";
import { usageSeries } from "@/lib/timeline";
import type { AtfEvent, SessionRecord } from "@/lib/types";
import { cn } from "@/lib/utils";

interface ChartsProps {
  events: AtfEvent[];
  session: SessionRecord;
}

function TokenBar({ label, value, max, barClass }: { label: string; value: number; max: number; barClass: string }) {
  const width = max > 0 ? Math.max(value > 0 ? 2 : 0, Math.round((value / max) * 100)) : 0;
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono">{formatTokens(value)}</span>
      </div>
      <div className="h-2 rounded-full bg-muted">
        <div className={cn("h-2 rounded-full", barClass)} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

export function Charts({ events, session }: ChartsProps) {
  const series = usageSeries(events);
  const maxContext = Math.max(0, ...series.map((point) => point.contextTokens));
  const maxToken = Math.max(session.inputTokens, session.outputTokens, session.cacheReadTokens, session.cacheWriteTokens, 1);

  const W = 640;
  const H = 180;
  const PAD = 10;
  const points = series.map((point, index) => {
    const x = series.length === 1 ? W / 2 : PAD + (index / (series.length - 1)) * (W - PAD * 2);
    const y = H - PAD - (maxContext > 0 ? (point.contextTokens / maxContext) * (H - PAD * 2) : 0);
    return { x, y, point };
  });
  const line = points.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ");
  const area =
    points.length > 1
      ? `${points[0].x.toFixed(1)},${H - PAD} ${line} ${points[points.length - 1].x.toFixed(1)},${H - PAD}`
      : "";

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Token breakdown</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <TokenBar label="Input (uncached)" value={session.inputTokens} max={maxToken} barClass="bg-sky-500" />
          <TokenBar label="Output" value={session.outputTokens} max={maxToken} barClass="bg-violet-500" />
          <TokenBar label="Cache read" value={session.cacheReadTokens} max={maxToken} barClass="bg-emerald-500" />
          <TokenBar label="Cache write" value={session.cacheWriteTokens} max={maxToken} barClass="bg-amber-500" />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Session totals</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <div className="text-xs text-muted-foreground">Messages</div>
            <div className="font-mono">{session.messages}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Tool calls</div>
            <div className="font-mono">
              {session.toolCalls}
              {session.toolErrors > 0 ? ` (${session.toolErrors} errors)` : ""}
            </div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Peak context</div>
            <div className="font-mono">{formatTokens(session.peakContextTokens)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Duration</div>
            <div className="font-mono">{formatDuration(session.durationMs)}</div>
          </div>
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Context growth</CardTitle>
        </CardHeader>
        <CardContent>
          {series.length === 0 ? (
            <div className="text-sm text-muted-foreground">No usage events in the loaded window.</div>
          ) : (
            <div className="space-y-2">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>{series.length} usage steps</span>
                <span>peak {formatTokens(maxContext)} tokens</span>
              </div>
              <svg viewBox={`0 0 ${W} ${H}`} className="h-48 w-full" role="img" aria-label="Context token growth">
                {area && <polygon points={area} className="fill-primary/10" />}
                {points.length > 1 && <polyline points={line} className="fill-none stroke-primary" strokeWidth={2} />}
                {points.map(({ x, y, point }) => (
                  <circle key={point.seq} cx={x} cy={y} r={3} className="fill-primary">
                    <title>
                      step {point.seq}: {formatTokens(point.contextTokens)} ctx
                    </title>
                  </circle>
                ))}
                <text x={PAD} y={14} className="fill-muted-foreground text-[10px]">
                  {formatTokens(maxContext)}
                </text>
                <text x={PAD} y={H - 2} className="fill-muted-foreground text-[10px]">
                  0
                </text>
              </svg>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
