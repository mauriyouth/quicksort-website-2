import { formatNumber, t } from "@quicksort/i18n";
import { SearchCombobox } from "../../SearchCombobox";
import type { ProviderProduct } from "./types";

const vatLabel = (p: ProviderProduct) =>
  p.vatRate === null ? t("VAT {code}", { code: p.vatCode ?? "?" }) : t("VAT {rate} %", { rate: formatNumber(Math.round(Number(p.vatRate) * 1000) / 10) });
const productId = (p: ProviderProduct) => p.id;
const productTitle = (p: ProviderProduct) => p.title;

/**
 * Searchable provider service picker for the Settings → Services mapping —
 * filter-as-you-type over title and description (the shared SearchCombobox
 * on the package Combobox), replacing a long <select>. Picking (or clearing)
 * calls onChange straight away; there is no form.
 */
export function ServicePicker({
  products,
  value,
  missingLabel,
  providerName,
  disabled,
  onChange,
}: {
  products: ProviderProduct[];
  value: string;
  /** Label for a linked service that no longer exists at the provider. */
  missingLabel?: string;
  /** Provider the services come from ("Qonto" or "Pennylane"). */
  providerName: string;
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  const known = products.some((p) => p.id === value);
  return (
    <SearchCombobox
      items={products}
      getId={productId}
      getLabel={productTitle}
      selectedLabel={value && !known ? t("{service} (not found in {provider})", { service: missingLabel || value, provider: providerName }) : undefined}
      matches={(p, q) => p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)}
      renderItem={(p) => `${p.title} · ${vatLabel(p)}`}
      value={value}
      onPick={(id) => {
        if (id !== value) onChange(id);
      }}
      onClear={() => {
        if (value) onChange("");
      }}
      clearLabel={t("Remove service link")}
      placeholder={value ? t("Change service…") : t("Search a {provider} service…", { provider: providerName })}
      emptyText={() => t("No service matches")}
      disabled={disabled}
    />
  );
}
