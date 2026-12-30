import type { EventPage, SearchHit, SessionRecord, StoreStats } from "./types";

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      // keep the status message
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export async function fetchSessions(): Promise<SessionRecord[]> {
  const body = await getJson<{ sessions: SessionRecord[] }>("/api/sessions");
  return body.sessions;
}

export async function fetchEvents(traceId: string, limit: number, offset: number): Promise<EventPage> {
  return getJson<EventPage>(
    `/api/sessions/${encodeURIComponent(traceId)}/events?limit=${limit}&offset=${offset}`,
  );
}

export async function searchEvents(query: string, limit = 50): Promise<SearchHit[]> {
  const body = await getJson<{ query: string; hits: SearchHit[] }>(
    `/api/search?q=${encodeURIComponent(query)}&limit=${limit}`,
  );
  return body.hits;
}

export async function fetchStats(): Promise<StoreStats> {
  const body = await getJson<{ stats: StoreStats }>("/api/stats");
  return body.stats;
}
