# Business plan — vue « P&L » en cascade de marges

Date : 2026-11-13 · Statut : à valider

## Intention

Mohamed a construit dans un tableur (`Quicksort.xlsx`, onglets « MARGE
OPERATIONNELLE » et « MARGE DE PROD PAR CLIENT ») une autre lecture du
compte de résultat : une **cascade de marges analytique** où le temps des
collaborateurs est ventilé selon ce qu'ils font (prod, bench, biz dev),
valorisé à leur CJM. Cette lecture répond à « où part la marge ? » : ce que
coûte vraiment la production, ce que coûte le bench, ce que coûte la
recherche de clients, et quels clients sont rentables.

Le business plan actuel (`/ops/business-plan`, onglet « Plan ») reste tel
quel : compte de résultat ESN (coûts de production, charges variables,
charges fixes, EBITDA, trésorerie). La nouvelle lecture est **une vue de plus**,
calculée sur exactement les mêmes données et hypothèses.

## Objectifs

1. Un troisième onglet **« P&L »** à côté de « Plan » et « Hypothèses », mois
   par mois + total, sur l'année sélectionnée (réel sur les mois clos,
   prévisionnel ensuite, même convention visuelle que « Plan »).
2. La cascade du tableur :

   | Bloc | Contenu | Source |
   |---|---|---|
   | **Chiffre d'affaires** | CA | identique à « Plan » |
   | **Coûts directs (DC)** | Temps collaborateurs en prod (jours `client_project` × CJM) · Freelances · Déplacements | CRA / factures freelances / Qonto |
   | **Marge de production** | CA − DC, et % du CA | |
   | **Coûts indirects (IDC)** | Temps collaborateurs en bench (jours ouvrés non staffés, hors `internal` et congés, × CJM) · Congés et provision CP | calendrier + CRA |
   | **Marge brute** | Marge de prod − IDC, et % | |
   | **Business development (BDC)** | Temps collaborateurs en biz dev (jours `internal` × CJM) · Marketing · Primes IC · Primes chasseurs | CRA / Qonto / hypothèses |
   | **Coûts de structure (SFC)** | Salaires chargés structure (+ provision CP) · Président · Loyer · Honoraires · Outils · Divers · Commission factor · Amortissements | comme « Plan » |
   | **EBITDA cash** | Marge brute − BDC − SFC, et % | |

3. Un tableau **« Marge de production par client »** sous la cascade.
4. L'export Excel gagne une feuille « P&L » (cascade + tableau par client).

## Non-objectifs

- Ne pas modifier la vue « Plan », son calcul, ni la trésorerie.
- Pas de nouvelle saisie : aucun nouveau statut de CRA, aucune nouvelle table.
- Pas de ventilation analytique des structure staff (leur coût reste en SFC
  en entier).

## Anti-objectif

La cascade **doit retomber sur le même résultat** que « Plan ».
L'amortissement est en SFC dans le tableur (« PC (Amortissement) ») mais hors
EBITDA dans « Plan » : l'EBITDA cash du P&L vaut donc l'EBITDA (EBE) de
« Plan » − amortissements, soit l'EBIT de « Plan », et une note sous la
cascade le rappelle. Si les
deux vues ne se réconcilient pas, la vue est fausse même si elle « marche ».
Un test unitaire vérifie l'égalité, mois par mois.

> Note — appel de ma part : le tableur appelle la dernière ligne « EBITDA
> CASH » et y inclut l'amortissement. Je garde ce libellé et cette
> définition (c'est son modèle) ; l'égalité testée est donc
> `ebitdaCash = eb − da`.

## Règles de calcul

### Ventilation du temps d'un consultant salarié

Pour chaque consultant salarié et chaque mois, son **coût chargé**
(salaire brut + cotisations, sa part de `sal + cotc` de « Plan ») est valorisé
à un **CJM lissé sur le forfait jours** :

**CJM = coût chargé du mois / jours du forfait du mois**, où jours du forfait
= `joursForfait / 12` (218 / 12 ≈ 18,17 j, cadres au forfait jours, nouvelle
hypothèse), au prorata de la présence (jours ouvrés présents / jours ouvrés du
mois). Décision de Mohamed (2026-11-15) : le CJM ne doit varier ni avec les
congés posés ni avec la longueur du mois ; seul le salaire du mois (une
augmentation) le fait bouger. Le dénominateur utilise les **droits**
(forfait), pas les congés réellement posés, pour qu'un mois clos ne change
pas après coup.

Les jours sont valorisés à ce CJM :
- **prod** = jours `client_project` (CRA) ;
- **biz dev** = jours `internal` (décision de Mohamed : `internal` = biz dev) ;
- **bench** = jours ouvrés − prod − biz dev − congés (≥ 0) ;
- **congés et provision CP** (IDC) = coût chargé − (prod + biz dev + bench)
  valorisés, plus la provision congés payés `cpc`. Positif les mois de
  congés, négatif les mois où l'on travaille plus que la moyenne du forfait ;
  sur l'année, l'écart au forfait et la provision se compensent largement.

La somme prod + bench + biz dev + congés retombe exactement sur
`sal + cotc + cpc` : rien ne se perd, la réconciliation avec « Plan » tient
mois par mois.

Mois d'arrivée ou de départ : le salaire est proratisé sur les jours ouvrés
de présence (comme sur la fiche de paie), le CJM reste celui d'un mois plein.

Cas limites :
- mois clos dont le CRA est incomplet : les jours non saisis sont du bench
  (comme l'inter-contrat actuel) et le mois porte le badge « CRA incomplet »
  déjà existant ;
- mois entier de congés : aucun jour valorisé, tout le coût va en congés ;
- consultant à la fois structure et consultant sur la période (structure
  staff avec période) : seule la part consultant, déjà isolée par
  `aggregateActuals`, est ventilée. Appel de ma part : ses jours `internal`
  pendant sa période structure sont du travail de structure (restent en SFC) ;
  seuls ses jours `internal` hors période structure comptent en biz dev.
- la ventilation « par personne » ne concerne que les mois clos ; les mois
  prévisionnels ventilent le consultant moyen de « Plan » (voir ci-dessous).

### Mois prévisionnels

Pas de CRA : on valorise le consultant moyen de « Plan » au même CJM lissé
(`sal + cotc` / (ETP × forfait / 12)), jours répartis avec les hypothèses et
le calendrier, le reste (+ `cpc`) en congés :
- prod = TACI du mois (calendrier) ;
- biz dev = nouvelle hypothèse **« Temps biz dev des consultants (%) »**
  (`pctBizdev`, % des jours ouvrés), pré-remplie depuis les données (jours
  `internal` / jours ouvrés des consultants salariés sur les 12 derniers mois
  clos), comme les autres seeds ;
- bench = le reste, hors congés, plancher 0 (si TACI + biz dev dépassent la
  disponibilité, le biz dev est réduit d'autant).

`pctBizdev` n'affecte que la vue P&L (aucun effet sur « Plan »).

### Lignes non-temps

- **Freelances** → DC en entier (pas de bench pour un freelance).
- **Déplacements** → DC. Appel de ma part, d'après le tableur
  (« Déplacement collab / charges de prod ») : toute la ligne Qonto
  « Frais de déplacement » est traitée comme de la prod.
- **Marketing**, **primes IC**, **primes chasseurs** → BDC.
- **Commission factor** → SFC (coût financier, pas de la prod).
- Tout le reste de « Charges fixes » de « Plan » → SFC.

### Indicateurs sous la cascade

Jours prod / bench / biz dev des salariés, CJM moyen, TJM réalisé (CA / jours
facturés, salariés + freelances), % de chaque marge.

## Marge de production par client

Tableau sur une **période = mois clos de l'année sélectionnée** (titre « N
mois », comme le « 10 mois » du tableur). Pas de prévisionnel : il n'y a pas
de client dans les hypothèses.

Une ligne par client, plus « Total ». Trois groupes de colonnes, comme le
tableur :

| Interne (salariés) | Externe (freelances) | Total |
|---|---|---|
| Jours de prod · CA · TJM (CA / jours) · CJM · Marge de prod | idem | idem |

- **Client** d'une facture : le client final du projet, sinon `billed_client_id`. Une facture adressée à un intermédiaire (Teamwill, MC2I, Softeam…) compte pour le client final ; sous sa ligne, une sous-ligne par intermédiaire (« via Teamwill », « en direct »…) montre jours, CA, coût et marge. Le CA suit l'intermédiaire facturé ; le coût suit l'intermédiaire du projet (`sales_projects.intermediary_client_id`). Les sous-lignes s'additionnent sur la ligne du client.
- **Interne / externe** : selon que `employee_id` de la facture est un
  salarié ou un freelance (au mois de la facture).
- **Jours de prod** : jours CRA `client_project` de la personne sur un
  projet du client (`loadCra` doit charger `project_id`).
- **Coût** : interne = jours × CJM de la personne ce mois-là (même CJM que la
  cascade) ; externe = coût freelance du mois de la personne (même règle que
  « Plan » : facture freelance, sinon CRA × TJM d'achat), réparti entre ses
  clients au prorata de ses jours si elle en a plusieurs. Appel de ma part :
  sans jours CRA (coût issu de ses factures ou estimé en jours ouvrés ×
  allocation), le coût va au client de son affectation (staffing) du mois,
  au prorata de l'allocation s'il y en a plusieurs.
- **CJM** colonne = coût / jours ; **marge de prod** = CA − coût, montrée en
  € et en % du CA.
- Factures sans `employee_id` (forfaits, etc.) : leur CA va dans une colonne
  ou un sous-groupe **« Non affecté »** du client, sans coût. Coûts de prod
  sans facture (personne avec des jours chez un client non facturé sur la
  période) : ils restent **sur la ligne du client** (décision de Mohamed) ;
  le client apparaît avec un CA de 0 et une marge négative. La marge par
  client se lit donc « ce que me coûte de travailler pour X ».
  La somme du tableau doit retomber sur CA et DC temps + freelances de la
  cascade (hors déplacements) ; test unitaire.
- Tri par CA décroissant. Clic sur une ligne : pas de panneau de détail dans
  ce lot (laissé au constructeur s'il est trivial avec `DetailPanel`).

## Contraintes

- Code pur dans `model.ts` (ou un nouveau `pl.ts` à côté) testé depuis
  `tests/business-plan-model.test.mjs`, sans dépendance au framework.
- La ventilation par personne a besoin de lignes que `aggregateActuals`
  produit déjà (`salaryLines`, `freelanceLines`, `invoiceLines`) ; il faut y
  ajouter, par personne et par mois, les jours `internal` et les jours
  `client_project` par projet.
- UI : composants `@quicksort-sas/ui` déjà utilisés par l'onglet « Plan »
  (Tabs, Table), mêmes styles de lignes (`ROW`, `ACTUAL`, `TOT`). L'onglet
  est adressable par URL (`?vue=pl`) comme « Hypothèses ».
- Libellés en français, avec l'acronyme du tableur entre parenthèses (DC,
  IDC, BDC, SFC).

## Laissé au constructeur

- Découpage des fichiers et des fonctions.
- Mise en page exacte du tableau par client (largeurs, colonnes repliables).
- Panneaux de détail sur les lignes de la cascade : réutiliser ceux de
  « Plan » quand la ligne est la même (CA, freelances, loyer…), sinon aucun.
