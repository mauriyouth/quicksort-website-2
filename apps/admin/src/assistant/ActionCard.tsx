/**
 * One proposed write, shown exactly as it will be sent. Nothing runs until
 * the primary button is clicked; the card's state lives in AssistantProvider.
 */
import { useId, useState } from "react";
import { Check } from "lucide-react";
import { Badge, Button, Card, CardContent, CardFooter, NativeSelect, NativeSelectOption, Textarea } from "@quicksort-sas/ui";
import { t } from "@quicksort/i18n";
import type { Proposal } from "./proposal.ts";
import { VERB_LABELS, fieldLabel, fieldValue, localise } from "./display.ts";
import type { CardState } from "./AssistantProvider.tsx";

export function ActionCard({
  proposal,
  step,
  first,
  state,
  onApprove,
  onSkip,
  onEdit,
}: {
  proposal: Proposal;
  step: number;
  /** First pending card of the view: the one lime action. */
  first: boolean;
  state: CardState;
  onApprove(): void;
  onSkip(): void;
  onEdit(key: string, value: string): void;
}) {
  const headId = useId();
  const [editing, setEditing] = useState(false);
  const badge = `${step} · ${(VERB_LABELS[proposal.verb] ?? proposal.verb).toUpperCase()}`;
  const object = localise(proposal.object);
  const running = state.status === "running";
  const note = proposal.fields.find((f) => f.editable === "note");
  // A project with several pricing lines needs one picked before anything is sent.
  const needsLine = proposal.fields.some((f) => f.editable === "pricing_line" && f.options?.length) && !state.edits.pricing_line;

  if (state.status === "skipped") {
    return (
      <section aria-labelledby={headId}>
        <p className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
          <span id={headId} className="label-mono">{badge}</span>
          <span>{t("Skipped · {object}", { object })}</span>
        </p>
      </section>
    );
  }

  return (
    <section aria-labelledby={headId}>
      <Card size="sm" className={running ? "opacity-90" : undefined}>
        <div id={headId} className="flex items-center gap-2 px-4">
          <Badge variant={first ? "pivot" : "outline"} className="label-mono">{badge}</Badge>
          <span className="min-w-0 truncate text-sm font-medium">{object}</span>
        </div>
        <CardContent className="flex flex-col gap-3">
          <dl className="grid grid-cols-[88px_1fr] gap-x-3 gap-y-1.5 text-sm">
            {proposal.fields.map((field) => (
              <div key={field.label} className="contents">
                <dt className="text-muted-foreground">{fieldLabel(field.label)}</dt>
                <dd className="min-w-0 break-words">
                  {field.editable === "pricing_line" && field.options?.length ? (
                    <NativeSelect
                      size="sm"
                      aria-label={fieldLabel(field.label)}
                      value={state.edits.pricing_line ?? ""}
                      disabled={running || state.status === "done"}
                      onChange={(e) => onEdit("pricing_line", e.target.value)}
                    >
                      <NativeSelectOption value="">{t("Pick a line")}</NativeSelectOption>
                      {field.options.map((o) => <NativeSelectOption key={o} value={o}>{o}</NativeSelectOption>)}
                    </NativeSelect>
                  ) : field.editable === "note" && editing ? (
                    <Textarea
                      aria-label={fieldLabel(field.label)}
                      className="min-h-16 text-sm"
                      value={state.edits.note ?? field.value}
                      disabled={running}
                      onChange={(e) => onEdit("note", e.target.value)}
                    />
                  ) : field.editable === "note" ? (
                    state.edits.note ?? field.value
                  ) : (
                    fieldValue(field.label, field.value)
                  )}
                </dd>
              </div>
            ))}
            {proposal.then && (
              <>
                <dt className="text-muted-foreground">{t("Then")}</dt>
                <dd>{localise(proposal.then)}</dd>
              </>
            )}
          </dl>
          {proposal.warnings.length > 0 && (
            <ul className="flex flex-col gap-0.5 text-xs text-warning">
              {proposal.warnings.map((w) => <li key={w}>{localise(w)}</li>)}
            </ul>
          )}
          {state.status === "failed" && (
            <p className="text-sm text-destructive">{state.detail} {t("Ask again for a fresh card if it keeps failing.")}</p>
          )}
        </CardContent>
        {state.status === "done" ? (
          <CardFooter className="gap-1.5 bg-transparent px-4 py-3 text-sm text-success">
            <Check className="size-4" aria-hidden />
            {state.detail}
          </CardFooter>
        ) : (
          <CardFooter className="gap-2 px-4 py-3">
            <Button size="sm" variant={first ? "pivot" : "default"} disabled={running || needsLine} title={needsLine ? t("Pick the pricing line first.") : undefined} onClick={onApprove}>
              {running ? t("Approving…") : t("Approve")}
            </Button>
            {note && (
              <Button size="sm" variant="outline" disabled={running} aria-pressed={editing} onClick={() => setEditing((v) => !v)}>
                {t("Edit…")}
              </Button>
            )}
            <span className="flex-1" />
            <Button size="sm" variant="ghost" disabled={running} onClick={onSkip}>{t("Skip")}</Button>
          </CardFooter>
        )}
      </Card>
    </section>
  );
}
