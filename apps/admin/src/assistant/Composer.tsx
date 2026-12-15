/**
 * The assistant's input: suggestion chips, a growing textarea (↵ sends,
 * ⇧↵ new line), `@` mentions over employees and projects, the context chip
 * and Send / Stop. A mention reads as "@Name" in the box and is sent as its
 * structured token (mentionToken), so the model works on an id.
 */
import { useMemo, useState, type KeyboardEvent, type RefObject } from "react";
import { ArrowUp, Briefcase, Square, Table2, User, X } from "lucide-react";
import {
  Badge,
  Button,
  Command,
  CommandItem,
  CommandList,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Textarea,
} from "@quicksort-sas/ui";
import { t } from "@quicksort/i18n";
import type { SpotlightEmployee, SpotlightProject } from "../SpotlightSearch.tsx";
import { filterMentions, findMentionToken, serialiseMentions, type Mention } from "./mentions.ts";

const keyOf = (m: Mention) => `${m.type}:${m.id}`;

export function Composer({
  textareaRef,
  employees,
  projects,
  suggestions,
  context,
  onRemoveRecord,
  busy,
  pivot,
  onSend,
  onStop,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  employees: SpotlightEmployee[];
  projects: SpotlightProject[];
  /** Shown above the box; pass [] once the thread has messages. */
  suggestions: string[];
  /** Context chip text ("People · Amadou DIALLO"). */
  context: string;
  /** Set when a record is in context: × removes it. */
  onRemoveRecord?: () => void;
  busy: boolean;
  /** Send carries the view's lime when no card is pending. */
  pivot: boolean;
  onSend(text: string): void;
  onStop(): void;
}) {
  const [text, setText] = useState("");
  const [mentions, setMentions] = useState<Mention[]>([]);
  const [query, setQuery] = useState<{ start: number; end: number; text: string } | null>(null);
  const [active, setActive] = useState("");

  const results = useMemo(() => (query ? filterMentions(query.text, employees, projects) : []), [query, employees, projects]);
  const listOpen = !!query && results.length > 0;
  const activeKey = results.some((m) => keyOf(m) === active) ? active : results[0] ? keyOf(results[0]) : "";
  // Mentions whose whole "@Label" is still in the box; deleted ones are dropped.
  const serialised = useMemo(() => serialiseMentions(text, mentions), [text, mentions]);
  const present = serialised.used;

  function track(value: string, caret: number) {
    const match = /(^|\s)@([^\s@]{0,40})$/.exec(value.slice(0, caret));
    setQuery(match ? { start: caret - match[2].length - 1, end: caret, text: match[2] } : null);
  }
  function pick(m: Mention) {
    if (!query) return;
    const insert = `@${m.label} `;
    const next = text.slice(0, query.start) + insert + text.slice(query.end);
    const caret = query.start + insert.length;
    setText(next);
    setMentions((all) => (all.some((x) => keyOf(x) === keyOf(m)) ? all : [...all, m]));
    setQuery(null);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(caret, caret);
    });
  }
  function removeMention(m: Mention) {
    setText((current) => {
      const at = findMentionToken(current, m.label);
      if (at < 0) return current;
      const end = at + m.label.length + 1;
      return current.slice(0, at) + current.slice(current[end] === " " ? end + 1 : end);
    });
    setMentions((all) => all.filter((x) => keyOf(x) !== keyOf(m)));
  }
  function submit() {
    const body = serialised.text;
    if (!body || busy) return;
    onSend(body);
    setText("");
    setMentions([]);
    setQuery(null);
  }
  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (listOpen) {
      const i = results.findIndex((m) => keyOf(m) === activeKey);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const next = (i + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
        setActive(keyOf(results[next]));
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(results[Math.max(i, 0)]);
        return;
      }
      if (e.key === "Escape") {
        // Closes the list only, not the panel.
        e.preventDefault();
        e.stopPropagation();
        setQuery(null);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <div className="flex flex-col gap-2 border-t border-border p-3">
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {suggestions.map((s) => (
            <Button key={s} variant="outline" size="xs" className="rounded-full" onClick={() => onSend(s)}>
              {s}
            </Button>
          ))}
        </div>
      )}
      <div className="relative flex flex-col gap-2 rounded-xl border border-input bg-background p-2.5">
        <Popover open={listOpen} onOpenChange={(next) => { if (!next) setQuery(null); }}>
          <PopoverTrigger
            nativeButton={false}
            tabIndex={-1}
            aria-hidden
            render={<span className="pointer-events-none absolute top-0 left-2.5 size-0" />}
          />
          <PopoverContent side="top" align="start" sideOffset={6} initialFocus={false} finalFocus={false} className="w-72 gap-0 p-1">
            <Command shouldFilter={false} value={activeKey} onValueChange={setActive} label={t("Mention")}>
              <CommandList>
                {results.map((m) => (
                  <CommandItem
                    key={keyOf(m)}
                    value={keyOf(m)}
                    onMouseDown={(e) => e.preventDefault()}
                    onSelect={() => pick(m)}
                  >
                    {m.type === "employee" ? <User /> : <Briefcase />}
                    <span className="min-w-0 flex-1 truncate">{m.label}</span>
                    {m.sub && <span className="max-w-[40%] truncate text-xs text-muted-foreground">{m.sub}</span>}
                  </CommandItem>
                ))}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
        {present.length > 0 && (
          <ul aria-label={t("Mentions")} className="flex flex-wrap gap-1">
            {present.map((m) => (
              <li key={keyOf(m)}>
                <Badge variant="outline" className="gap-1">
                  {m.type === "employee" ? <User aria-hidden /> : <Briefcase aria-hidden />}
                  {m.label}
                  <button type="button" aria-label={t("Remove {name}", { name: m.label })} onClick={() => removeMention(m)} className="text-muted-foreground hover:text-foreground">
                    <X className="size-3" aria-hidden />
                  </button>
                </Badge>
              </li>
            ))}
          </ul>
        )}
        <Textarea
          ref={textareaRef}
          aria-label={t("Message")}
          rows={2}
          placeholder={t("Ask, or tell Quicksort what to do…")}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            track(e.target.value, e.target.selectionStart);
          }}
          onKeyDown={onKeyDown}
          className="max-h-[9.5rem] min-h-11 resize-none border-0 p-0 text-sm shadow-none hover:border-0 focus-visible:ring-0 md:text-sm"
        />
        <div className="flex items-center gap-2">
          <Badge variant="secondary" className="max-w-[80%] gap-1">
            <Table2 aria-hidden />
            <span className="truncate">{context}</span>
            {onRemoveRecord && (
              <button type="button" aria-label={t("Remove the record from context")} onClick={onRemoveRecord} className="text-muted-foreground hover:text-foreground">
                <X className="size-3" aria-hidden />
              </button>
            )}
          </Badge>
          <span className="flex-1" />
          {busy ? (
            <Button size="icon-sm" variant="outline" aria-label={t("Stop")} onClick={onStop}>
              <Square />
            </Button>
          ) : (
            <Button size="icon-sm" variant={pivot ? "pivot" : "default"} aria-label={t("Send")} disabled={!text.trim()} onClick={submit}>
              <ArrowUp />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
