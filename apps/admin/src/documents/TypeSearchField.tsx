import type { DocumentTypeRecord } from "@quicksort/hr-db";
import { Input } from "@quicksort-sas/ui";
import { t } from "@quicksort/i18n";
import { SearchCombobox } from "../SearchCombobox";

type TypeOption = Pick<DocumentTypeRecord, "code" | "label">;
const typeCode = (type: TypeOption) => type.code;
const typeLabel = (type: TypeOption) => type.label;

/** Searchable type picker: typing “carte vitale” surfaces “Carte Vitale”.
 * The picked code travels through the parent state; closing the list reverts
 * stray text to the picked label. Disabled (renewals) renders the locked
 * type as read-only text. The `doc-search-anchor` class stays as a sizing
 * hook for hosts (the portal's add-a-document controls). */
export function TypeSearchField({
  types,
  value,
  disabled,
  onChange,
}: {
  types: TypeOption[];
  value: string;
  disabled?: boolean;
  onChange: (code: string) => void;
}) {
  const label = types.find((type) => type.code === value)?.label ?? "";
  if (disabled) return <Input value={label} readOnly disabled aria-label={t("Type")} />;
  return (
    <div className="doc-search-anchor min-w-0">
      <SearchCombobox
        items={types}
        getId={typeCode}
        getLabel={typeLabel}
        matches={(type, q) => type.label.toLowerCase().includes(q) || type.code.toLowerCase().includes(q)}
        value={value}
        onPick={onChange}
        placeholder={t("Search a document type…")}
        emptyText={(query) => t("No match for \"{query}\".", { query })}
        selectOnFocus
        aria-label={t("Type")}
      />
    </div>
  );
}
