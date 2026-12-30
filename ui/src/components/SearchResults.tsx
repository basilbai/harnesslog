import { Loader2, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatDate } from "@/lib/format";
import type { SearchHit } from "@/lib/types";

interface SearchResultsProps {
  query: string;
  hits: SearchHit[];
  searching: boolean;
  onSelect: (hit: SearchHit) => void;
}

function Snippet({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]]+\])/g);
  return (
    <span>
      {parts.map((part, index) =>
        part.startsWith("[") && part.endsWith("]") ? (
          <mark key={index}>{part.slice(1, -1)}</mark>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </span>
  );
}

export function SearchResults({ query, hits, searching, onSelect }: SearchResultsProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Search className="h-4 w-4" />
        <span>
          {searching ? "Searching…" : `${hits.length} result${hits.length === 1 ? "" : "s"} for “${query}”`}
        </span>
        {searching && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      </div>

      {!searching && hits.length === 0 && (
        <div className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
          No events matched. Try another word, or at least three characters for CJK queries.
        </div>
      )}

      <div className="space-y-2">
        {hits.map((hit) => (
          <button
            key={`${hit.traceId}-${hit.seq}`}
            type="button"
            onClick={() => onSelect(hit)}
            className="w-full cursor-pointer text-left"
          >
            <Card className="transition-colors hover:bg-accent">
              <CardContent className="space-y-1.5 p-4">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{hit.sessionTitle}</span>
                  <Badge variant="outline">{hit.type}</Badge>
                  <span>seq {hit.seq}</span>
                  <span className="ml-auto">{formatDate(hit.ts)}</span>
                </div>
                <div className="text-sm leading-relaxed break-words">
                  <Snippet text={hit.snippet} />
                </div>
              </CardContent>
            </Card>
          </button>
        ))}
      </div>
    </div>
  );
}
