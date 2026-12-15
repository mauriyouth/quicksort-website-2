import { useCallback, useEffect, useMemo, useState } from "react";
import { db, errorMessage } from "@quicksort/hr-db";
import { cn } from "cn";
import { t } from "@quicksort/i18n";
import { Alert, AlertDescription, Field, FieldLabel, Input, NativeSelect, NativeSelectOption, Switch } from "@quicksort-sas/ui";
import { PageAlerts, SaveBar } from "../../ui";
import { ConnectionBadge, Hint, SettingsCard, SettingsRow } from "../../settings-ui";
import { storedPricingLines } from "../pricing-lines";
import { errorText, type InvoicingApi } from "./api";
import { previousMonth, providerName } from "./format";
import { ServicePicker } from "./ServicePicker";
import "../sales.css"; // ServicePicker (client-picker styles)
import type { ClientLink, InvoicingSettings as Settings, PaymentAccount, ProductLink, ProviderClient, ProviderId, ProviderProduct } from "./types";

type RegieProject = { id: string; title: string; client_id: string; intermediary_client_id: string | null; status: string; lines: string[] };

// invoicing_product_links is not in the generated Database types yet; read it untyped.
const untyped = () => db() as unknown as { from: (table: string) => { select: (c: string) => PromiseLike<{ data: unknown; error: unknown }> } };
const OTHER: Record<ProviderId, ProviderId> = { qonto: "pennylane", pennylane: "qonto" };

/**
 * Invoicing → Settings: which provider issues new invoices, the Qonto and
 * Pennylane connections (secrets are write-only), then the two mapping
 * tables drafts depend on — which client of the issuing provider each billed
 * client is, and which of its services each régie pricing line bills as.
 * A link to the other provider stays visible, read-only.
 */
export function InvoicingSettings({ api, focus, onSaved }: { api: InvoicingApi; focus?: string | null; onSaved: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [login, setLogin] = useState("");
  const [secret, setSecret] = useState("");
  const [stagingToken, setStagingToken] = useState("");
  const [staging, setStaging] = useState(false);
  const [pennylaneToken, setPennylaneToken] = useState("");
  const [issueWith, setIssueWith] = useState<ProviderId>("qonto");
  const [iban, setIban] = useState("");
  const [dueDays, setDueDays] = useState("30");
  const [startMonth, setStartMonth] = useState(previousMonth());
  const [accounts, setAccounts] = useState<PaymentAccount[] | null>(null);
  const [accountsError, setAccountsError] = useState("");

  const [providerClients, setProviderClients] = useState<ProviderClient[] | null>(null);
  const [clientLinks, setClientLinks] = useState<ClientLink[]>([]);
  const [products, setProducts] = useState<ProviderProduct[] | null>(null);
  const [productLinks, setProductLinks] = useState<ProductLink[]>([]);
  const [clients, setClients] = useState<{ id: string; name: string }[]>([]);
  const [projects, setProjects] = useState<RegieProject[]>([]);
  const [linksError, setLinksError] = useState("");

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  // The Qonto form confirms in its own save bar, like the person profile.
  const [saveError, setSaveError] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [formKey, setFormKey] = useState(0);
  useEffect(() => {
    if (!saveMessage) return;
    const timer = window.setTimeout(() => setSaveMessage(""), 3000);
    return () => window.clearTimeout(timer);
  }, [saveMessage]);

  const applySettings = useCallback((s: Settings) => {
    setLogin(s.qonto.login);
    setSecret("");
    setStagingToken("");
    setPennylaneToken("");
    setStaging(s.qonto.staging);
    setIban(s.qonto.iban);
    setIssueWith(s.issueWith);
    setDueDays(String(s.dueDays));
    setStartMonth(s.startMonth ?? previousMonth());
  }, []);

  const loadSettings = useCallback(async () => {
    const s = await api.get<Settings>({ resource: "settings" });
    setSettings(s);
    applySettings(s);
    return s;
  }, [api, applySettings]);

  const loadRemote = useCallback(async (s: Settings) => {
    setAccountsError("");
    setLinksError("");
    const issuing = s.issueWith;
    if (!s.qonto.configured) setAccounts(null);
    if (!s[issuing].configured) { setProviderClients(null); setProducts(null); }
    const [acc, cl, pr] = await Promise.allSettled([
      s.qonto.configured ? api.get<{ accounts: PaymentAccount[] }>({ resource: "payment-accounts" }) : Promise.resolve(null),
      s[issuing].configured ? api.get<{ clients: ProviderClient[] }>({ resource: "provider-clients", provider: issuing }) : Promise.resolve(null),
      s[issuing].configured ? api.get<{ products: ProviderProduct[] }>({ resource: "provider-products", provider: issuing }) : Promise.resolve(null),
    ]);
    if (acc.status === "fulfilled") { if (acc.value) setAccounts(acc.value.accounts); } else { setAccounts(null); setAccountsError(errorText(acc.reason)); }
    if (cl.status === "fulfilled") { if (cl.value) setProviderClients(cl.value.clients); }
    else { setProviderClients(null); setLinksError(errorText(cl.reason)); }
    if (pr.status === "fulfilled") { if (pr.value) setProducts(pr.value.products); }
    else { setProducts(null); setLinksError(errorText(pr.reason)); }
  }, [api]);

  const loadLocal = useCallback(async () => {
    const [cl, pj, ext, links, cLinks] = await Promise.all([
      db().from("sales_clients").select("id,name").order("name"),
      db().from("sales_projects").select("id,title,client_id,intermediary_client_id,status,tjm_profiles").eq("pricing_model", "regie").order("title"),
      db().from("sales_project_extensions").select("project_id,tjm_profiles"),
      untyped().from("invoicing_product_links").select("*"),
      untyped().from("invoicing_client_links").select("*"),
    ]);
    const failed = [cl.error, pj.error, ext.error, links.error, cLinks.error].find(Boolean);
    if (failed) throw new Error(errorMessage(failed));
    setClients(cl.data ?? []);
    setProductLinks((links.data as ProductLink[] | null) ?? []);
    setClientLinks((cLinks.data as ClientLink[] | null) ?? []);
    setProjects((pj.data ?? []).map((p) => {
      const names = new Set(storedPricingLines(p.tjm_profiles).map((l) => l.name));
      for (const x of ext.data ?? []) if (x.project_id === p.id) for (const l of storedPricingLines(x.tjm_profiles)) names.add(l.name);
      return { id: p.id, title: p.title, client_id: p.client_id, intermediary_client_id: p.intermediary_client_id, status: p.status, lines: [...names] };
    }));
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const s = await loadSettings();
        await Promise.all([loadRemote(s), loadLocal()]);
        // Baseline the save bar on the loaded values, not the empty first render.
        setFormKey((k) => k + 1);
      } catch (e) { setError(errorText(e, t("Could not load invoicing settings."))); }
    })();
  }, [loadSettings, loadRemote, loadLocal]);

  useEffect(() => {
    if (!focus) return;
    const timer = window.setTimeout(() => document.getElementById(focus)?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
    return () => window.clearTimeout(timer);
  }, [focus, projects.length, clients.length]);

  const due = Number(dueDays);
  // A login is needed once Qonto is (being) connected; a Pennylane-only setup has none.
  const qontoInUse = !!settings?.qonto.configured || !!secret.trim();
  const formValid = Number.isInteger(due) && due >= 1 && due <= 120 && /^\d{4}-(0[1-9]|1[0-2])$/.test(startMonth) && (!qontoInUse || login.trim().length > 0);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !formValid) return;
    setBusy("settings"); setSaveError(""); setSaveMessage("");
    try {
      // The first provider to be connected becomes the one new invoices use.
      const can = (id: ProviderId) => id === "qonto" ? qontoInUse : !!settings?.pennylane.configured || !!pennylaneToken.trim();
      const issuing = can(issueWith) ? issueWith : can(OTHER[issueWith]) ? OTHER[issueWith] : issueWith;
      await api.post("save_settings", {
        login: login.trim(), iban: iban.trim(), staging, dueDays: due, startMonth, issueWith: issuing,
        ...(secret.trim() ? { secret: secret.trim() } : {}),
        ...(stagingToken.trim() ? { stagingToken: stagingToken.trim() } : {}),
        ...(pennylaneToken.trim() ? { pennylaneToken: pennylaneToken.trim() } : {}),
      });
      const connecting = [secret.trim() && "Qonto", pennylaneToken.trim() && "Pennylane"].filter(Boolean).join(t(" and "));
      const s = await loadSettings();
      await loadRemote(s);
      setFormKey((k) => k + 1);
      setSaveMessage(connecting ? t("{providers} connected and settings saved.", { providers: connecting }) : t("Invoicing settings saved."));
      onSaved();
    } catch (err) { setSaveError(errorText(err, t("Could not save invoicing settings."))); }
    finally { setBusy(null); }
  }

  // Typing a first Pennylane token makes Pennylane the issuer (the user can still pick Qonto before saving).
  function onPennylaneToken(value: string) {
    if (!settings?.pennylane.configured && !pennylaneToken.trim() && value.trim()) setIssueWith("pennylane");
    setPennylaneToken(value);
  }

  async function linkClient(clientId: string, providerClientId: string) {
    if (busy) return;
    setBusy(`client:${clientId}`); setError(""); setMessage("");
    try {
      const qc = providerClients?.find((c) => c.id === providerClientId);
      await api.post("link_client", { provider: issuing, clientId, providerClientId: providerClientId || null, providerClientName: qc?.name ?? "" });
      const links = await untyped().from("invoicing_client_links").select("*");
      if (links.error) throw new Error(errorMessage(links.error));
      setClientLinks((links.data as ClientLink[] | null) ?? []);
      setMessage(providerClientId ? t("Client linked to {provider}.", { provider: issuingName }) : t("Client link removed."));
      onSaved();
    } catch (err) { setError(errorText(err, t("Could not save the client link."))); }
    finally { setBusy(null); }
  }

  async function linkProduct(projectId: string, pricingLine: string, productId: string) {
    if (busy) return;
    setBusy(`product:${projectId}:${pricingLine}`); setError(""); setMessage("");
    try {
      const p = products?.find((x) => x.id === productId) ?? null;
      await api.post("link_product", { provider: issuing, projectId, pricingLine, product: p });
      const links = await untyped().from("invoicing_product_links").select("*");
      if (links.error) throw new Error(errorMessage(links.error));
      setProductLinks((links.data as ProductLink[] | null) ?? []);
      setMessage(p ? t("Pricing line linked to a {provider} service.", { provider: issuingName }) : t("Service link removed."));
      onSaved();
    } catch (err) { setError(errorText(err, t("Could not save the service link."))); }
    finally { setBusy(null); }
  }

  // Clients billed on régie projects (directly or as the intermediary), plus any already linked.
  const billedClients = useMemo(() => {
    const ids = new Set<string>(clientLinks.map((l) => l.client_id));
    for (const p of projects) ids.add(p.intermediary_client_id ?? p.client_id);
    return clients.filter((c) => ids.has(c.id));
  }, [clients, projects, clientLinks]);
  const issuing: ProviderId = settings?.issueWith ?? "qonto";
  const issuingName = providerName(issuing);
  const otherName = providerName(OTHER[issuing]);
  const issuingConnected = !!settings?.[issuing].configured;
  const connected = !!settings?.qonto.configured;
  const pennylaneConnected = !!settings?.pennylane.configured;
  const locked = busy !== null;
  const currentClientLinks = clientLinks.filter((l) => l.provider === issuing);
  const currentProductLinks = productLinks.filter((l) => l.provider === issuing);

  const row = "grid scroll-mt-24 gap-2 py-3 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] md:items-center md:gap-8";
  const focused = "-mx-3 rounded-md bg-muted px-3 first:pt-3 last:pb-3";

  return (
    <div className="flex flex-col gap-4">
      <PageAlerts error={error} message={message} />

      <form onSubmit={save} aria-label={t("Invoicing settings")} className="flex flex-col gap-4">
        <SettingsCard
          title={t("Invoicing")}
          description={t("Which provider issues new invoices, and the defaults every draft starts from.")}
        >
          <SettingsRow label={t("Issue new invoices with")} hint={settings && !connected && !pennylaneConnected ? t("Connect Qonto or Pennylane below first.") : t("Invoices already issued stay with the provider that issued them.")}>
            <NativeSelect name="issue_with" aria-label={t("Issue new invoices with")} className="w-full md:w-64" value={issueWith} onChange={(e) => setIssueWith(e.target.value as ProviderId)} disabled={locked}>
              <NativeSelectOption value="qonto" disabled={!connected}>Qonto{connected ? "" : ` ${t("(not connected)")}`}</NativeSelectOption>
              <NativeSelectOption value="pennylane" disabled={!pennylaneConnected && !pennylaneToken.trim()}>Pennylane{pennylaneConnected ? "" : ` ${t("(not connected)")}`}</NativeSelectOption>
            </NativeSelect>
          </SettingsRow>
          <SettingsRow label={t("Payment terms (days)")}>
            <Input name="due_days" aria-label={t("Payment terms (days)")} className="num w-28" type="number" min={1} max={120} value={dueDays} onChange={(e) => setDueDays(e.target.value)} disabled={locked} />
          </SettingsRow>
          <SettingsRow label={t("Invoice CRA from")} hint={t("Months before this one never show up in To invoice.")}>
            <Input name="start_month" aria-label={t("Invoice CRA from")} className="w-48" type="month" value={startMonth} onChange={(e) => setStartMonth(e.target.value)} disabled={locked} />
          </SettingsRow>
        </SettingsCard>

        <SettingsCard
          title="Qonto"
          description={t("API credentials from Qonto → Settings → Integrations. The secret key is stored encrypted and never shown again.")}
          action={<ConnectionBadge tone={connected ? "ok" : "neutral"}>{settings ? (connected ? t("Connected") : t("Not connected")) : t("Checking…")}</ConnectionBadge>}
        >
          <SettingsRow label={t("Login")}>
            <Input name="login" aria-label={t("Login")} value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="off" placeholder="organisation-slug-1234" disabled={locked} />
          </SettingsRow>
          <SettingsRow label={t("Secret key")} hint={t("Saving with a new secret key checks it with Qonto first.")}>
            <Input name="secret" aria-label={t("Secret key")} type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="new-password"
              placeholder={connected ? t("Saved. Type a new key to replace it") : t("Paste the secret key")} disabled={locked} />
          </SettingsRow>
          <SettingsRow label={t("Main account (IBAN)")} hint={<span className={accountsError ? "text-destructive" : undefined}>{accountsError || (connected ? t("Payments are expected on this account.") : t("Accounts are listed once Qonto is connected."))}</span>}>
            {accounts && accounts.length > 0 ? (
              <NativeSelect name="iban" aria-label={t("Main account (IBAN)")} className="w-full" value={iban} onChange={(e) => setIban(e.target.value)} disabled={locked}>
                <NativeSelectOption value="">{t("Choose an account")}</NativeSelectOption>
                {!accounts.some((a) => a.iban === iban) && iban && <NativeSelectOption value={iban}>{iban}</NativeSelectOption>}
                {accounts.map((a) => <NativeSelectOption key={a.iban} value={a.iban}>{a.name} · {a.iban}</NativeSelectOption>)}
              </NativeSelect>
            ) : (
              <Input name="iban" aria-label={t("Main account (IBAN)")} className="num" value={iban} onChange={(e) => setIban(e.target.value)} placeholder="FR76…" disabled={locked} />
            )}
          </SettingsRow>
          <SettingsRow label={t("Environment")}>
            <label className="flex w-fit items-center gap-2.5 text-sm">
              <Switch name="staging" checked={staging} onCheckedChange={(v) => setStaging(v === true)} disabled={locked} />
              {t("Use the Qonto sandbox")}
            </label>
            {staging && (
              <Field className="gap-1.5">
                <FieldLabel htmlFor="inv-staging-token">{t("Sandbox staging token")}</FieldLabel>
                <Input id="inv-staging-token" name="staging_token" type="password" value={stagingToken} onChange={(e) => setStagingToken(e.target.value)} autoComplete="new-password"
                  placeholder={connected ? t("Saved. Type a new token to replace it") : t("Paste the staging token")} disabled={locked} />
              </Field>
            )}
          </SettingsRow>
        </SettingsCard>

        <SettingsCard
          title="Pennylane"
          description={t("Company API token from Pennylane → Settings → Connectivity → Developers, with the customers, products and customer invoices scopes. It is stored encrypted and never shown again.")}
          action={<ConnectionBadge tone={pennylaneConnected ? "ok" : "neutral"}>{settings ? (pennylaneConnected ? t("Connected") : t("Not connected")) : t("Checking…")}</ConnectionBadge>}
        >
          <SettingsRow label={t("API token")} hint={t("Saving with a new token checks it with Pennylane first.")}>
            <Input name="pennylane_token" aria-label={t("Pennylane API token")} type="password" value={pennylaneToken} onChange={(e) => onPennylaneToken(e.target.value)} autoComplete="new-password"
              placeholder={pennylaneConnected ? t("•••• connected. Type a new token to replace it") : t("Paste the API token")} disabled={locked} />
          </SettingsRow>
        </SettingsCard>
        {saveError && <Alert variant="destructive" role="alert"><AlertDescription>{saveError}</AlertDescription></Alert>}
        <SaveBar
          status={busy === "settings" && (secret.trim() || pennylaneToken.trim())
            ? t("Checking the {what}…", { what: [secret.trim() && t("Qonto secret key"), pennylaneToken.trim() && t("Pennylane token")].filter(Boolean).join(t(" and ")) })
            : saveMessage}
          idleStatus={formValid ? t("Unsaved changes") : t("Fill in the payment terms (1–120 days), a start month and, for Qonto, the login to save.")}
          saveLabel={t("Save settings")}
          resetKey={formKey}
          saving={busy === "settings"}
          disabled={locked || !formValid}
          onCancel={() => {
            if (settings) applySettings(settings);
            setFormKey((k) => k + 1);
            setSaveError("");
            setSaveMessage("");
          }}
        />
      </form>

      <div id="inv-client-links">
        <SettingsCard title={t("Clients")} description={t("Each billed client (or intermediary) must match a client in {provider}. Its invoice emails come from {provider}.", { provider: issuingName })}>
          {!issuingConnected ? (
            <Hint>{t("Connect {provider} to link clients.", { provider: issuingName })}</Hint>
          ) : !providerClients ? (
            <Hint>{linksError || t("Loading {provider} clients…", { provider: issuingName })}</Hint>
          ) : billedClients.length === 0 ? (
            <Hint>{t("No client is billed on a régie project yet.")}</Hint>
          ) : (
            billedClients.map((c) => {
              const link = currentClientLinks.find((l) => l.client_id === c.id);
              const otherLink = clientLinks.find((l) => l.client_id === c.id && l.provider === OTHER[issuing]);
              const missing = link && !providerClients.some((q) => q.id === link.provider_client_id);
              return (
                <div className={cn(row, focus === `client-${c.id}` && focused)} key={c.id} id={`client-${c.id}`}>
                  <label htmlFor={`inv-client-${c.id}`} className="text-sm font-medium">{c.name}</label>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <NativeSelect id={`inv-client-${c.id}`} className="w-full" value={link?.provider_client_id ?? ""} disabled={locked} onChange={(e) => void linkClient(c.id, e.target.value)}>
                      <NativeSelectOption value="">{t("Not linked")}</NativeSelectOption>
                      {missing && <NativeSelectOption value={link.provider_client_id}>{t("{service} (not found in {provider})", { service: link.provider_client_name || link.provider_client_id, provider: issuingName })}</NativeSelectOption>}
                      {providerClients.map((q) => (
                        <NativeSelectOption key={q.id} value={q.id}>{q.name}{q.emails.length ? ` · ${q.emails[0]}` : ` · ${t("no invoice email")}`}</NativeSelectOption>
                      ))}
                    </NativeSelect>
                    {otherLink && <Hint>{t("Also linked in {provider}: {name}", { provider: otherName, name: otherLink.provider_client_name || otherLink.provider_client_id })}</Hint>}
                  </div>
                </div>
              );
            })
          )}
        </SettingsCard>
      </div>

      <div id="inv-product-links">
        <SettingsCard title={t("Services")} description={t("Each pricing line of a régie project bills as a {provider} service (title, description and VAT come from it).", { provider: issuingName })}>
          {!issuingConnected ? (
            <Hint>{t("Connect {provider} to link services.", { provider: issuingName })}</Hint>
          ) : !products ? (
            <Hint>{linksError || t("Loading {provider} services…", { provider: issuingName })}</Hint>
          ) : projects.length === 0 ? (
            <Hint>{t("No régie project yet.")}</Hint>
          ) : (
            projects.map((p) => (
              <div className={cn("flex scroll-mt-24 flex-col gap-2 py-4 first:pt-0 last:pb-0", focus === `project-${p.id}` && focused)} key={p.id} id={`project-${p.id}`}>
                <span className="text-sm font-medium">{p.title}</span>
                {p.lines.length === 0 && <Hint>{t("No pricing line on this project.")}</Hint>}
                {p.lines.map((name) => {
                  const link = currentProductLinks.find((l) => l.project_id === p.id && l.pricing_line === name);
                  const otherLink = productLinks.find((l) => l.project_id === p.id && l.pricing_line === name && l.provider === OTHER[issuing]);
                  return (
                    <div className="grid gap-2 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] md:items-center md:gap-8" key={name || "unnamed"}>
                      <span className="text-sm text-muted-foreground">{name || t("Unnamed line")}</span>
                      {name ? (
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <ServicePicker
                            products={products}
                            providerName={issuingName}
                            value={link?.provider_product_id ?? ""}
                            missingLabel={link?.title}
                            disabled={locked}
                            onChange={(id) => void linkProduct(p.id, name, id)}
                          />
                          {otherLink && <Hint>{t("Also linked in {provider}: {name}", { provider: otherName, name: otherLink.title })}</Hint>}
                        </div>
                      ) : (
                        <Hint>{t("Name this pricing line on the project to link it.")}</Hint>
                      )}
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </SettingsCard>
      </div>
    </div>
  );
}
