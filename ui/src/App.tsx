import { useEffect, useMemo, useState } from "react";
import { Radar, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { SearchResults } from "@/components/SearchResults";
import { SessionDetail } from "@/components/SessionDetail";
import { SessionList } from "@/components/SessionList";
import { fetchEvents, fetchSessions, fetchStats, searchEvents } from "@/lib/api";
import { formatTokens } from "@/lib/format";
import type { AtfEvent, SearchHit, SessionRecord, StoreStats } from "@/lib/types";

const PAGE_SIZE = 200;

export default function App() {
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [stats, setStats] = useState<StoreStats | null>(null);
  const [selectedTraceId, setSelectedTraceId] = useState<string | undefined>();
  const [events, setEvents] = useState<AtfEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [loadedSessions, loadedStats] = await Promise.all([fetchSessions(), fetchStats()]);
        if (cancelled) return;
        setSessions(loadedSessions);
        setStats(loadedStats);
        if (loadedSessions.length > 0) setSelectedTraceId(loadedSessions[0].traceId);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedTraceId) {
      setEvents([]);
      setTotal(0);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchEvents(selectedTraceId, PAGE_SIZE, 0)
      .then((page) => {
        if (cancelled) return;
        setEvents(page.events);
        setTotal(page.total);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedTraceId]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setHits([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const results = await searchEvents(trimmed, 50);
        setHits(results);
      } catch {
        setHits([]);
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const selectedSession = useMemo(
    () => sessions.find((session) => session.traceId === selectedTraceId),
    [sessions, selectedTraceId],
  );

  async function loadMore() {
    if (!selectedTraceId || loading) return;
    setLoading(true);
    try {
      const page = await fetchEvents(selectedTraceId, PAGE_SIZE, events.length);
      setEvents((previous) => [...previous, ...page.events]);
      setTotal(page.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  function selectSession(traceId: string) {
    setQuery("");
    setSelectedTraceId(traceId);
  }

  const searchingActive = query.trim().length > 0;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 border-b bg-card/85 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-7xl items-center gap-3 px-4">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Radar className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold tracking-tight">HarnessLog</span>
          </div>
          {stats && (
            <div className="hidden items-center gap-3 text-xs text-muted-foreground md:flex">
              <span>{stats.sessions} sessions</span>
              <span>{stats.toolCalls} tool calls</span>
              <span>
                in {formatTokens(stats.inputTokens)} · out {formatTokens(stats.outputTokens)} · cache{" "}
                {formatTokens(stats.cacheReadTokens)}
              </span>
            </div>
          )}
          <div className="relative ml-auto w-full max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search all sessions…"
              className="h-8 pl-8"
              aria-label="Search all sessions"
            />
          </div>
        </div>
      </header>

      {error && (
        <div className="mx-auto mt-3 w-full max-w-7xl px-4">
          <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        </div>
      )}

      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 p-4 lg:flex-row">
        <aside className="w-full shrink-0 lg:w-80">
          <SessionList sessions={sessions} selectedTraceId={selectedTraceId} onSelect={selectSession} />
        </aside>
        <main className="min-w-0 flex-1">
          {searchingActive ? (
            <SearchResults
              query={query.trim()}
              hits={hits}
              searching={searching}
              onSelect={(hit) => selectSession(hit.traceId)}
            />
          ) : selectedSession ? (
            <SessionDetail
              session={selectedSession}
              events={events}
              total={total}
              loading={loading}
              onLoadMore={loadMore}
            />
          ) : (
            <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
              No sessions indexed yet. Run <code className="font-mono">hlog scan</code>, then reload this page.
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
