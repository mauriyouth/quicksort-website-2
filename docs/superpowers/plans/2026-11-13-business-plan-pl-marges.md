# Business plan — vue P&L en cascade de marges · Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter au business plan un onglet « P&L » (cascade DC → marge de prod → IDC → marge brute → BDC → SFC → EBITDA cash) et un tableau de marge de production par client, plus une feuille Excel « P&L ».

**Architecture:** Un nouveau module pur `pl.ts` calcule la cascade à partir du `PlanResult` existant (aucune modification de `computePlan`) et d'une ventilation du temps par personne fournie par `aggregateActuals` pour les mois clos. `BusinessPlan.tsx` ajoute l'onglet ; `export-xlsx.ts` ajoute la feuille.

**Tech Stack:** TypeScript (strip-types), React + `@quicksort-sas/ui`, `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-13-business-plan-pl-marges-design.md`

## Global Constraints

- Ne pas modifier le calcul de `computePlan` / `planRows` ni la trésorerie ; tous les tests existants de `tests/business-plan-model.test.mjs` restent verts.
- Réconciliation : pour chaque mois, `ebitdaCash = series.eb[m] − series.da[m]` (tolérance 1e-6).
- Ventilation salariés : prod = jours `client_project`, biz dev = jours `internal`, bench = jours ouvrés − prod − biz dev − congés (≥ 0) ; congés absorbés dans le CJM ; CJM = coût / (jours ouvrés − congés) ; si ce dénominateur vaut 0, tout le coût va en bench.
- Structure staff partiel : jours `internal` pendant la période structure ne comptent pas en biz dev.
- Affectations : Freelances + Déplacements → DC ; Marketing + Primes IC + Primes chasseurs → BDC ; Commission factor, salaires structure (+cotisations +provision CP), président, loyer, honoraires, outils, divers, amortissements → SFC.
- Nouvelle hypothèse `pctBizdev` (« Temps biz dev des consultants », %, n'affecte que la vue P&L).
- Tableau par client : mois clos uniquement ; client = `billed_client_id` sinon client du projet ; interne/externe selon que l'`employee_id` de la facture est salarié ou freelance ; un client travaillé sans facture garde sa ligne (CA 0, marge négative) ; factures sans `employee_id` → colonne « Non affecté » du client.
- Libellés en français avec l'acronyme du tableur entre parenthèses (DC, IDC, BDC, SFC). Onglet adressable par `?vue=pl`.

## Review Focus

1. Mois clos avec CRA incomplet : les jours non saisis tombent en bench, la réconciliation tient toujours → test dans Task 2.
2. Consultant en congés tout le mois (jours ouvrés − congés = 0) : pas de division par zéro, coût en bench → test dans Task 2.
3. Prévisionnel où TACI + `pctBizdev` dépassent la disponibilité : biz dev plafonné, bench ≥ 0 → test dans Task 2.
4. Freelance coûté sur facture ou estimation sans CRA : son coût va au client de son affectation (prorata allocation), la somme du tableau retombe sur la cascade → test dans Task 3.
5. Projet sans client ou facture sans projet ni `billed_client_id` : ligne « Client inconnu », rien ne disparaît des totaux → test dans Task 3.

---

## Fichiers

- Modify: `apps/admin/src/ops/business-plan/actuals.ts` — CRA `project_id`, temps par personne, ids sur `InvoiceLine`, `clientWork`, seed `pctBizdev`.
- Modify: `apps/admin/src/ops/business-plan/model.ts` — hypothèse `pctBizdev`.
- Create: `apps/admin/src/ops/business-plan/pl.ts` — cascade, lignes, marge par client (pur).
- Modify: `apps/admin/src/ops/business-plan/BusinessPlan.tsx` — onglet P&L, champ d'hypothèse.
- Create: `apps/admin/src/ops/business-plan/PlView.tsx` — rendu de la cascade et du tableau par client.
- Modify: `apps/admin/src/ops/business-plan/export-xlsx.ts` — feuille « P&L ».
- Test: `tests/business-plan-pl.test.mjs` (nouveau) ; `tests/business-plan-model.test.mjs` (fixture existante réutilisée par import ou copie).

Lancer les tests : `pnpm test` (= `node --experimental-strip-types --test tests/*.test.mjs`), à la racine du repo.

---

### Task 1: Données de temps et de client dans `aggregateActuals`

**Files:**
- Modify: `apps/admin/src/ops/business-plan/actuals.ts`
- Test: `tests/business-plan-pl.test.mjs`

**Interfaces:**
- Produces:
  - `CraRow` gagne `project_id?: string | null` ; `loadCra` sélectionne `project_id` (avec le repli existant si la colonne `part` manque).
  - `SalaryLine` gagne `time?: PersonTime` (mois clos seulement, part consultant) :
    ```ts
    export type PersonTime = {
      /** Jours ouvrés de la part consultant. */ work: number;
      /** Jours client_project (plafonnés à work). */ client: number;
      /** Jours internal comptés en biz dev (hors période structure, × part consultant). */ internal: number;
      /** Jours de congés (paid_leave, rtt, unpaid_leave) × part consultant. */ leave: number;
    };
    ```
  - `InvoiceLine` gagne `employeeId: string | null`, `clientId: string | null`, `freelance: boolean`.
  - `Aggregate` gagne `clientWork: (ClientWork[] | null)[]` (null sur mois ouverts) :
    ```ts
    export type ClientWork = { employeeId: string; clientId: string | null; client: string; days: number; freelance: boolean; estimated: boolean };
    ```
    Salariés : jours `client_project` par projet → client, mis à l'échelle pour que Σ = `time.client` de la personne. Freelances : jours CRA par projet ; sans CRA, une entrée par affectation du mois avec `days` = jours ouvrés × allocation et `estimated: true`.
  - `Seeds.pctBizdev` : Σ`time.internal` / Σ`time.work` des salariés sur les mois clos de l'année × 100, arrondi à 0,5 ; absent si aucun jour ouvré.

- [ ] **Step 1: Write the failing tests** dans `tests/business-plan-pl.test.mjs` (même helpers `emp`/`asg`/`sal`/`sources` que `business-plan-model.test.mjs`, copiés).

```js
test("salary lines carry the month's time split", () => {
  // a: CDI staffé sur p1 ; janvier 2026 = 21 jours ouvrés (1er janv. férié)
  const cra = [
    ...days("a", "2026-01-05", 10, "client_project", "p1"),
    ...days("a", "2026-01-19", 3, "internal"),
    ...days("a", "2026-01-22", 2, "paid_leave"),
  ];
  const agg = aggregateActuals(sources({ cra }), 2026, 1, new Date("2026-02-10"));
  const a = agg.salaryLines[0].find((l) => l.employeeId === "a");
  assert.deepEqual(a.time, { work: 21, client: 10, internal: 3, leave: 2 });
});

test("internal days inside a structure period are not biz dev", () => {
  // boss : structure depuis le 2026-01-16, consultant avant ; 2 jours internal avant, 2 après
  ...
  assert.equal(boss.time.internal, 2);
});

test("invoice lines carry employee, client and freelance flag", () => {
  ... assert.deepEqual(pick(line, ["employeeId", "clientId", "freelance"]), { employeeId: "f", clientId: "c1", freelance: true });
});

test("client work: CRA days by client, freelancers without CRA by assignment", () => {
  // f : CRA 1,5 j sur p1 en février → { client: "c1", days: 1.5, estimated: false }
  // f sans CRA en mars, affecté p1 100 % → estimated: true, days = jours ouvrés de mars
});

test("pctBizdev is seeded from closed months", () => {
  assert.equal(agg.seeds.pctBizdev, 14.5); // 3 / 21 ≈ 14,3 → arrondi 0,5 = 14,5
});
```
(`days(emp, start, n, status, project?)` = helper qui génère n jours ouvrés consécutifs de CRA. Ajouter `clients: [{ id: "c1", name: "Client 1" }]` et `client_id: "c1"` sur `p1` dans la fixture.)

- [ ] **Step 2: Run** `pnpm test` — Expected: FAIL (`time` undefined, `clientWork` undefined).
- [ ] **Step 3: Implement** dans `actuals.ts` : étendre la boucle CRA (ajouter `internal` au tally, en excluant les jours où `inStructureOn(e, day)` ; tally par projet), remplir `time` dans la boucle des salariés (réutiliser `workDays`, `client`, `share` déjà calculés), ajouter les champs à `invoiceLine()`, construire `clientWork`, ajouter le seed. Ne rien changer aux montants existants.
- [ ] **Step 4: Run** `pnpm test` — Expected: tous verts, y compris l'ancien fichier.
- [ ] **Step 5: Commit**
```bash
git add apps/admin/src/ops/business-plan/actuals.ts tests/business-plan-pl.test.mjs
git commit -m "feat(business-plan): per-person time split and client work in actuals"
```

---

### Task 2: Cascade P&L (`pl.ts`) et hypothèse `pctBizdev`

**Files:**
- Modify: `apps/admin/src/ops/business-plan/model.ts` (ajout de `pctBizdev` à `Hypotheses`, défaut **5**)
- Create: `apps/admin/src/ops/business-plan/pl.ts`
- Test: `tests/business-plan-pl.test.mjs`

**Interfaces:**
- Consumes: `PlanResult` (`series.sal`, `cotc`, `cpc`, `jo`, `jfs`, `abs`, `free`, `fdp`, `fm`, `pic`, `ch`, `fac`, `fs`, `cots`, `cps`, `fpr`, `fl`, `fh`, `fo`, `fd`, `da`, `ca`, `jf`), `PersonTime`, `socialChargesOf`, `chargesTotal`.
- Produces:
  ```ts
  /** Un salarié d'un mois clos : poids = coût + cotisations (Σ poids = sal + cotc du mois). */
  export type PersonMonth = { employeeId: string; weight: number; time: PersonTime };
  export function personMonths(lines: SalaryLine[], h: ChargeRates): PersonMonth[];
  export type TimeSplit = { prod: number; bench: number; bizdev: number; dProd: number; dBench: number; dBizdev: number; cjmByEmployee: Record<string, number> };
  /** Mois clos : répartit sal + cotc + cpc au prorata des jours de chacun. */
  export function splitClosed(people: PersonMonth[], cpc: number): TimeSplit;
  /** Mois prévisionnel : consultant moyen de « Plan ». */
  export function splitForecast(cost: number, jo: number, jfs: number, abs: number, pctBizdev: number): TimeSplit;
  export type PlSeries = { ca; tProd; free; fdp; dc; mp; mpp; tBench; idc; mb; mbp; tBiz; fm; pic; ch; bdc; fs; fpr; fl; fh; fo; fd; fac; da; sfc; ebc; ebcp; dProd; dBench; dBiz; cjm; tjmR: number[] };
  export type PlResult = { series: PlSeries; actual: boolean[]; craIncomplete: boolean[]; totals: Record<keyof PlSeries, number> };
  export function computePl(plan: PlanResult, h: Hypotheses, closed: (PersonMonth[] | null)[]): PlResult;
  export function plRows(r: PlResult): PlanRow[]; // réutilise PlanRow / RowKind de model.ts
  ```
  `splitClosed` : pour chaque personne `avail = work − leave` ; si `avail ≤ 0` tout son poids va en bench ; sinon `prod += w·client/avail`, `bizdev += w·internal/avail`, `bench += w·max(0, avail − client − internal)/avail`. Puis `cpc` est réparti entre prod/bench/bizdev au prorata de ces trois montants (tout en bench si leur somme est 0). `cjmByEmployee[id] = (w / avail) × (1 + cpc / Σw)` (0 si `avail ≤ 0`). Les montants `free`, etc. viennent tels quels de `plan.series`.
  `splitForecast` : `avail = jo − abs` ; `dBiz = min(pctBizdev/100 × jo, max(0, avail − jfs))` ; `dBench = max(0, avail − jfs − dBiz)` ; coût = `sal + cotc + cpc` réparti au prorata de `jfs / dBiz / dBench` (tout en bench si avail ≤ 0).
  Ordre et libellés de `plRows` :
  `Chiffre d’affaires` (key) · section `Coûts directs (DC)` : `Temps collaborateurs en prod`, `Freelances`, `Déplacements`, total `Total coûts directs` · `Marge de production` (key) · `Taux de marge de production` (pct) · section `Coûts indirects (IDC)` : `Temps collaborateurs en bench`, total `Total coûts indirects` · `Marge brute` (key) · `Taux de marge brute` (pct) · section `Business development (BDC)` : `Temps collaborateurs en biz dev`, `Marketing`, `Primes IC`, `Primes chasseurs`, total `Total business development` · section `Coûts de structure (SFC)` : `Salaires chargés structure` (= fs + cots + cps), `Salaire chargé président`, `Loyer et locaux`, `Honoraires`, `Outils, cloud et licences IA`, `Divers`, `Commission factor`, `Amortissements`, total `Total coûts de structure` · `EBITDA cash` (key) · `Taux d’EBITDA cash` (pct) · section `Indicateurs` (indicator: true) : `Jours en prod`, `Jours en bench`, `Jours en biz dev`, `CJM moyen` (= coût temps total / (jours prod + bench + biz dev)), `TJM moyen réalisé` (= ca / jf).

- [ ] **Step 1: Write the failing tests**
```js
test("P&L reconciles with Plan every month (all forecast)", () => {
  const plan = computePlan(DEFAULT_HYPOTHESES, months12Forecast, 18, 2026);
  const pl = computePl(plan, DEFAULT_HYPOTHESES, Array(12).fill(null));
  pl.series.ebc.forEach((v, m) => assert.ok(Math.abs(v - (plan.series.eb[m] - plan.series.da[m])) < 1e-6));
});
test("P&L reconciles on closed months built from aggregateActuals", () => { /* fixture Task 1, mois 0–1 clos */ });
test("time split: prod, biz dev, bench and leave absorbed", () => {
  const s = splitClosed([{ employeeId: "a", weight: 1900, time: { work: 21, client: 10, internal: 3, leave: 2 } }], 0);
  assert.equal(s.prod, 1000); assert.equal(s.bizdev, 300); assert.equal(s.bench, 600);
  assert.equal(s.cjmByEmployee.a, 100);
});
test("a month fully on leave goes to bench", () => {
  const s = splitClosed([{ employeeId: "a", weight: 500, time: { work: 20, client: 0, internal: 0, leave: 20 } }], 0);
  assert.deepEqual([s.prod, s.bizdev, s.bench], [0, 0, 500]);
});
test("missing CRA days fall into bench", () => {
  const s = splitClosed([{ employeeId: "a", weight: 2000, time: { work: 20, client: 5, internal: 0, leave: 0 } }], 0);
  assert.equal(s.bench, 1500);
});
test("cp provision follows the split", () => {
  const s = splitClosed([{ employeeId: "a", weight: 1000, time: { work: 10, client: 5, internal: 0, leave: 0 } }], 100);
  assert.equal(s.prod, 550); assert.equal(s.bench, 550);
});
test("forecast biz dev is capped by availability", () => {
  const s = splitForecast(3000, 20, 18, 2, 50);
  assert.equal(s.dBizdev, 0); assert.equal(s.dBench, 0); assert.equal(s.prod, 3000);
});
test("P&L rows: order and labels", () => {
  const labels = plRows(pl).map((r) => r.label);
  assert.deepEqual(labels.slice(0, 3), ["Chiffre d’affaires", "Coûts directs (DC)", "Temps collaborateurs en prod"]);
  assert.ok(labels.includes("EBITDA cash"));
});
```
- [ ] **Step 2: Run** `pnpm test` — Expected: FAIL (`computePl` not exported).
- [ ] **Step 3: Implement** `pl.ts` et `pctBizdev` dans `model.ts` (type, `DEFAULT_HYPOTHESES.pctBizdev = 5`, rien d'autre dans `computePlan`).
- [ ] **Step 4: Run** `pnpm test` — Expected: PASS, anciens tests compris.
- [ ] **Step 5: Commit** `git commit -m "feat(business-plan): P&L margin cascade model"`

---

### Task 3: Marge de production par client (`pl.ts`)

**Files:**
- Modify: `apps/admin/src/ops/business-plan/pl.ts`
- Test: `tests/business-plan-pl.test.mjs`

**Interfaces:**
- Consumes: `Aggregate.invoiceLines`, `Aggregate.freelanceLines`, `Aggregate.clientWork`, `TimeSplit.cjmByEmployee` (Task 2) par mois clos.
- Produces:
  ```ts
  export type MarginCell = { days: number; ca: number; cost: number }; // TJM = ca/days, CJM = cost/days, marge = ca − cost (dérivés à l'affichage)
  export type ClientMargin = { clientId: string | null; client: string; interne: MarginCell; externe: MarginCell; nonAffecte: number; total: MarginCell };
  export type ClientMarginInput = {
    invoices: InvoiceLine[][]; freelances: FreelanceLine[][]; work: ClientWork[][]; cjm: Record<string, number>[];
  }; // un élément par mois clos
  export function clientMargins(input: ClientMarginInput): { rows: ClientMargin[]; total: ClientMargin; months: number };
  ```
  Règles : CA d'une facture → `interne`/`externe` selon `freelance`, ou `nonAffecte` si `employeeId` null ; `total.ca` inclut `nonAffecte`. Coût salarié = `days × cjm[employeeId]` sur chaque `ClientWork` non freelance. Coût freelance du mois réparti sur ses `ClientWork` au prorata de `days` (CRA ou estimés). Freelance avec un coût mais aucun `ClientWork` → client `null`. Client `null` → libellé « Client inconnu ». Tri par `total.ca` décroissant, « Client inconnu » en dernier. Jours = jours `ClientWork` (estimés compris).

- [ ] **Step 1: Write the failing tests**
```js
test("client margins split interne / externe and sum to the cascade", () => {
  // Σ rows.total.ca === Σ ca des mois clos ; Σ rows.total.cost === Σ (tProd + free) des mois clos (± 1e-6)
});
test("a worked client without invoice keeps its row with a negative margin", () => {
  // salarié a : 10 j chez c2, aucune facture c2 → row c2 : ca 0, cost 10 × cjm
});
test("freelancer costed without CRA goes to its assignment's client", () => {});
test("invoices without employee go to 'Non affecté'", () => {});
test("unknown client is kept and listed last", () => {});
```
- [ ] **Step 2: Run** `pnpm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `clientMargins`.
- [ ] **Step 4: Run** `pnpm test` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(business-plan): production margin by client"`

---

### Task 4: Onglet « P&L » dans l'admin

**Files:**
- Create: `apps/admin/src/ops/business-plan/PlView.tsx`
- Modify: `apps/admin/src/ops/business-plan/BusinessPlan.tsx` (vue `"plan" | "pl" | "hyp"`, `?vue=pl`, `TabsTrigger value="pl"` entre « Plan » et « Hypothèses » ; champ `pctBizdev` dans le groupe d'hypothèses qui contient `taci`, libellé « Temps biz dev des consultants (jours internal) », unité `%`, step 0.5)

**Interfaces:**
- Consumes: `computePl`, `plRows`, `personMonths`, `splitClosed`, `clientMargins` ; l'`Aggregate` et le `PlanResult` déjà calculés dans `BusinessPlan`.
- Produces: `export function PlView(props: { year: number; pl: PlResult; margins: ReturnType<typeof clientMargins> | null }): JSX.Element`.

Rendu de la cascade : même tableau que l'onglet « Plan » (mêmes constantes `ROW`, `CELL`, `ACTUAL`, `TOT`, en-têtes mois réel/prévisionnel, badge CRA incomplet) — extraire ces constantes et le rendu d'une ligne dans un composant partagé si besoin plutôt que les dupliquer. Note sous la cascade : « L’EBITDA cash inclut les amortissements (en coûts de structure) : il correspond à l’EBIT de l’onglet Plan. » Tableau par client sous la cascade, titre « Marge de production par client · N mois » (N = mois clos ; masqué avec une phrase « Aucun mois clos sur l’année » si N = 0) : colonnes Interne / Externe / Total × (Jours, CA, TJM, CJM, Marge, Marge %), plus « Non affecté » ; marge négative en couleur d'alerte du design system.

- [ ] **Step 1: Implement** `PlView.tsx` et le câblage dans `BusinessPlan.tsx`.
- [ ] **Step 2: Typecheck** `pnpm --filter admin exec tsc --noEmit` (ou la commande `typecheck` du package admin) — Expected: 0 erreur.
- [ ] **Step 3: Vérifier visuellement** avec le harnais Playwright de capture admin (route swap, ~1155px) : onglet P&L, `?vue=pl`, mois réels/prévisionnels, tableau par client. Comparer EBITDA cash total au EBIT de « Plan ».
- [ ] **Step 4: Commit** `git commit -m "feat(admin): P&L tab with margin cascade and client margins"`

---

### Task 5: Feuille Excel « P&L »

**Files:**
- Modify: `apps/admin/src/ops/business-plan/export-xlsx.ts`, `BusinessPlan.tsx` (passer `pl` et `margins` dans `ExportYear`)
- Test: `tests/business-plan-model.test.mjs` (là où l'export est déjà testé) ou `tests/business-plan-pl.test.mjs`

**Interfaces:**
- Consumes: `ExportYear` gagne `pl?: PlResult; margins?: ReturnType<typeof clientMargins> | null`.
- Produces: une feuille `P&L ${year}` par année ayant `pl`, insérée après la grille de l'année, construite comme `gridSheet` à partir de `plRows`, suivie du tableau par client (si `margins` et N > 0).

- [ ] **Step 1: Write the failing test** : `businessPlanXlsx([{ year, plan, h, pl, margins }], GROUPS)` → dézipper (fflate `unzipSync`) et vérifier que `xl/workbook.xml` contient `name="P&amp;L 2026"` et que la feuille contient « EBITDA cash ».
- [ ] **Step 2: Run** `pnpm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `plSheet(y: ExportYear): Sheet` en réutilisant les styles et la logique de `gridSheet` (factoriser une fonction `rowsSheet(title, rows, plan)` si c'est le plus simple).
- [ ] **Step 4: Run** `pnpm test` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(business-plan): P&L sheet in the Excel export"`
