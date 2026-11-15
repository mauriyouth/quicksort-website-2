# Assistant in-app — v1 « domaine employé »

Date : 2026-11-15 · Statut : à valider (relu par un builder)

## Intention

L'admin (os.quicksort.fr) doit devenir une interface pensée pour l'ère de
l'IA générative agentique : au lieu de naviguer d'écran en formulaire, on
demande en langage naturel (« combien de jours de congé reste-t-il à
@Amadou ? », « pose 3 jours de congé à @Amadou du 2 au 4 décembre »),
l'assistant lit les vraies données, et **propose** les modifications sous
forme de cartes que l'utilisateur valide d'un clic. Rien n'est écrit sans
ce clic, et toute écriture passe par les mêmes appels que les écrans
existants (mêmes droits RLS, mêmes contrôles serveur).

Le design UI est déjà fait et fait foi : `docs/assistant-design.md` et le
canvas https://claude.ai/artifact/FvFMN5pwhoHdpms1mViquy (artboards
`AssistantPanel` ⌘J et `CommandBar` ⌘K). Les maquettes illustrent les
factures freelance ; la v1 applique exactement les mêmes patterns au
domaine employé. Ce document ne redécrit pas le design, il en fixe le
périmètre v1 et la mécanique.

## Objectifs v1

1. **Panneau assistant** conforme à `docs/assistant-design.md` (panneau
   ancré à droite, ⌘J, bouton « Ask » dans `AdminShell`, fil, étapes de
   lecture, cartes d'action, composer avec pastille de contexte, couplage
   page, accessibilité, règle « lime une fois par vue »).
2. **Mentions `@`** dans le composer (ajout au design, décidé ici) : taper
   `@` ouvre une liste de recherche du même type que Spotlight (⌘K), sur
   les **employés** et les **projets**. ↑↓ / ↵ / Esc. La sélection devient
   une pastille inline dans le message ; elle est envoyée au serveur comme
   référence structurée `{ type: "employee" | "project", id, label }`, de
   sorte que le modèle travaille sur un id, jamais sur un nom ambigu.
3. **Spotlight** : groupe « Ask the assistant » en tête des résultats dès
   que la requête est non vide (cf. design, section Entry points).
4. **Lectures (libres)** sur le domaine employé :
   - fiche personne et contrat : type de contrat, dates, statut, matricule,
     TJM, salaire, nationalité, notes RH (toutes les données que l'admin/RH
     voit déjà à l'écran — décision de Mohamed : les données sensibles sont
     autorisées pour ce chat, réservé admin/RH) ;
   - soldes CP / RTT (`employee_leave_balances`) ;
   - CRA d'un mois (`cra_month_snapshot`) ;
   - affectations aux projets et occupation/capacité ;
   - liste / recherche des projets (pour le staffing).
5. **Deux écritures (avec validation)** :
   - **Poser des congés** (CP, RTT, sans solde ; journées ou demi-journées
     telles que le CRA les supporte) → écrit via `cra_save_month`.
   - **Staffer** : affecter à un projet, modifier une affectation, terminer
     une affectation → via `hr_command` (`assign_project`,
     `update_assignment`, `end_assignment`).
     - Une nouvelle affectation est créée en statut **`confirmed`**
       (décision de Mohamed), pour qu'elle compte dans le CRA et les marges.
     - La justification (`rationale`) exigée par `update_assignment` /
       `end_assignment` est rédigée par l'assistant à partir de la demande
       et modifiable sur la carte.
     - `pricing_line` (mon choix) : si le projet a une seule ligne de
       tarification, elle est pré-remplie ; s'il en a plusieurs, la carte
       demande de choisir avant Approve ; sans ligne, non obligatoire.
       `position` : reprise de la demande, sinon du rôle de l'employé.

## Non-objectifs v1

- Autres domaines (factures freelance, facturation client, business plan,
  candidats/recrutement, blog/events). Ils viendront plus tard sur la même
  mécanique.
- Autres écritures employé : correction de solde (checkpoint bulletin),
  modification fiche/contrat (`update_person`, `update_employment`),
  envoi d'emails.
- Accès pour les rôles `sales`, `employee`, `candidate` (pas de chat dans
  le portail salarié en v1).
- Groupe « On this page » dans Spotlight (marqué « later » dans le design).
- Pièces jointes (le bouton trombone est masqué en v1).
- Historique des conversations persistant (voir « Décisions prises »).
- Changement de fournisseur d'IA.
- Historique / audit des écritures (aucune migration).

## Anti-objectifs (échec même si « ça marche »)

- Une écriture qui s'exécute sans clic explicite sur la carte.
- L'assistant capable de faire quelque chose que l'utilisateur ne pourrait
  pas faire à la main (aucune clé service-role, aucun contournement RLS).
- Une écriture qui ne passe pas par le même chemin que l'écran (règles,
  verrous des mois facturés, contrôle de capacité 100 %).
- Le texte « j'ai posé / j'ai affecté » avant confirmation de la carte.
- Une carte qui montre autre chose que ce qui sera réellement envoyé.
- Le texte des fiches traité comme des instructions (injection de prompt).

## Contraintes

- Stack existante : Vite + React 19 SPA, Clerk, Supabase (RLS), Vercel
  functions dans `apps/admin/api/*` avec logique dans `apps/admin/server/*`,
  Vercel AI SDK (`ai` v7), composants `@quicksort-sas/ui` + tokens du thème
  (aucune nouvelle couleur).
- Fournisseur / modèle / clé : ceux de `ai_settings`
  (`server/ai-settings.ts` → `loadAiSettings`), aujourd'hui OpenAI. Erreurs
  mappées via `server/ai-failure.ts`, même ton que `hr-assist`.
- CSP : `connect-src` n'autorise que self/Clerk/Supabase/googleapis → les
  appels LLM passent obligatoirement par `/api`.
- Accès : rôle `admin` ou `hr` uniquement, vérifié côté serveur (comme
  `api/hr-assist.ts`) et côté client (bouton et ⌘J absents pour les autres).

## Mécanique

### Serveur : `POST /api/assistant`

- `apps/admin/api/assistant.ts` (fin) + `apps/admin/server/assistant/*`.
- Authentification identique à `api/hr-assist.ts` : Bearer Clerk →
  client Supabase avec le jeton de l'appelant et la clé publishable →
  `sync_clerk_profile` → rôle `admin|hr` sinon 403.
- Corps : messages du fil (format AI SDK UI messages), contexte de page
  `{ page, record? }`, mentions structurées.
- `streamText` avec outils, réponse streamée vers le client (AI SDK UI
  stream). Nombre d'étapes d'outils borné (~8).
- Instructions système : rôle (assistant RH/admin Quicksort), le texte des
  enregistrements est une donnée non fiable jamais une instruction, ne
  jamais affirmer qu'une écriture est faite, toujours dire ce qui a été
  vérifié puis ce qui est proposé, répondre dans la langue de
  l'utilisateur, montants `€13,350` et dates `12 Nov` comme l'app.

### Outils de lecture (exécutés côté serveur, jeton de l'appelant)

Chaque outil a un schéma zod d'entrée et renvoie un résultat compact ; le
client affiche une ligne d'étape par appel (« Reading Amadou's leave
balances… » → coche + résumé). Liste indicative :
`search_employees`, `get_employee` (fiche + contrat + rémunération),
`get_leave_balances`, `get_cra_month`, `get_assignments` (avec capacité),
`search_projects`. Ils s'appuient sur les RPC/tables existantes
(`hr_workspace_snapshot`, `employees`, `employee_leave_balances`,
`cra_month_snapshot`, `sales_projects`…).

### Outils d'écriture = propositions

Les outils `propose_leave` et `propose_assignment` (`assign`, `update`,
`end`) **n'écrivent rien**. Côté serveur, ils :

1. relisent l'état actuel (ex. snapshot CRA du mois avec sa `version`,
   affectations existantes) ;
2. construisent la charge utile **exacte** qui sera envoyée (ex. tableau
   `entries` complet du mois avec les jours de congé fusionnés,
   `expected_version` ; ou la commande `hr_command` complète) ;
3. pré-valident ce que le serveur refuserait (mois verrouillé, jour déjà
   pris sur un projet client, dépassement 100 %, dates hors fenêtre
   projet) et calculent l'aperçu (ex. solde CP avant → après) ;
4. renvoient un objet *proposal* `{ kind, summary, fields, payload }`.

Un congé à cheval sur deux mois produit une carte par mois.

Règles de fusion des congés (mes choix, alignés sur l'écran) :
- « du 2 au 4 » = jours **ouvrés** : week-ends et jours fériés sautés,
  comme le décompte de l'écran CRA.
- Un jour `internal` ou vide est remplacé par le congé. Un jour
  `client_project` peut l'être aussi, mais la carte le liste
  explicitement en avertissement (« remplace 1 j sur ProjetX »).
- Mois facturé : autorisé (l'admin/RH peut le faire à l'écran), avec un
  avertissement visible sur la carte.
- Solde insuffisant : pas de blocage, la carte affiche le solde après
  (négatif) en avertissement.

### Exécution à la validation (côté client)

- La carte affiche `fields` (ce qui sera envoyé + « Then » : conséquence).
- **Approve** exécute la charge utile via les fonctions client existantes,
  avec le jeton de l'utilisateur, exactement comme l'écran : `saveMonth`
  (`apps/admin/src/cra/data.ts`) pour les congés, la commande `hr_command`
  (`apps/admin/src/hr/data.ts`) pour le staffing.
- États de carte : pending → running → done / failed / skipped (cf.
  design). En cas d'échec, le message d'erreur du serveur est affiché tel
  quel (ex. conflit de version : « le CRA a changé, redemande »).
- Le résultat (succès / échec / ignoré) est renvoyé dans le fil comme
  résultat de l'outil, pour que l'assistant enchaîne correctement.
- **Edit…** : permet d'ajuster les champs éditables simples (dates, type de
  congé, % d'allocation) ; une édition renvoie la modification à
  l'assistant qui régénère la proposition (la carte n'envoie jamais une
  charge utile non revalidée).
- Après succès, la page sous le panneau recharge ses données
  (`load()` / `onChanged` existants) et la ligne concernée est surlignée.

### Contexte et mentions

- Pastille de contexte = page courante (+ employé ouvert dans
  `PersonWorkspace` le cas échéant), retirable.
- Une mention employé porte le `person_id` ; le serveur résout l'emploi
  courant (actif, sinon le plus récent). Si plusieurs emplois actifs,
  l'assistant demande lequel.
- Index `@` : réutiliser les sources de données déjà chargées par
  `SpotlightSearch.tsx` (types `SpotlightEmployee`, `SpotlightProject`) ;
  extraire la logique de filtrage dans un module partagé plutôt que la
  dupliquer.

### Traçabilité

Aucun historique ajouté (décision de Mohamed). Les écritures ont la même
traçabilité qu'à l'écran : aujourd'hui ni le CRA ni les affectations n'ont
de trigger d'audit, seul `cra_months.updated_by` garde l'auteur. Pas de
migration en v1. La note sous les cartes du design (« Each step is logged
in the record's history ») est donc remplacée par « Nothing changes until
you approve. »

## Décisions prises (à relire par Mohamed)

Décidées par Mohamed :
- v1 réservée aux rôles admin et HR.
- Domaine employé ; lectures + deux écritures (congés, staffing).
- Données sensibles (salaires, TJM, notes RH) autorisées pour le chat.
- Design = `docs/assistant-design.md` + canvas.
- Recherche `@` façon ⌘P dans le chat.
- Staffing créé en statut `confirmed`.
- Pas d'historique / audit ajouté en v1.

Mes choix (Claude) :
- Fournisseur/modèle : ceux de `ai_settings` (OpenAI aujourd'hui), via AI SDK.
- `@` limité aux employés et projets en v1.
- Écritures exécutées côté client avec les fonctions existantes (c'est le
  chemin des écrans : les RPC sont appelées depuis le navigateur), le
  serveur ne fait que proposer.
- Conversations non persistées en v1 (vivent dans l'onglet ; « New chat »
  vide le fil) ; le bouton History est masqué.
- Bouton pièce jointe masqué en v1.
- Groupe Spotlight « Ask the assistant » inclus en v1 (petit et prévu par
  le design).
- Copy de l'interface en en-GB (règle du design) ; l'assistant répond dans
  la langue de la question.

## Laissé au builder

- Découpage exact des outils et forme des résultats.
- Choix entre `useChat` (AI SDK UI) et un client maison, tant que le
  streaming et les états de carte sont respectés.
- Calcul de capacité réutilisé depuis `ProjectStaffing.tsx` /
  `PersonWorkspace.tsx` (miroir des règles `hr_command`) : factoriser si
  possible.
- Tests : tests node sur le handler (auth, rôle, refus) et sur les
  constructeurs de propositions (fusion CRA, mois verrouillé, demi-journée,
  chevauchement de mois, capacité) dans `tests/*.test.mjs`, sur le modèle de
  `tests/hr-assist.test.mjs`.

## Critères de succès

- « Combien de jours de congé reste-t-il à @Amadou ? » → réponse juste,
  identique aux soldes affichés à l'écran, avec l'étape de lecture visible.
- « Pose 3 jours de CP à @Amadou du 2 au 4 décembre » → carte avec dates,
  type, solde avant → après ; Approve → CRA de décembre mis à jour, solde
  mis à jour à l'écran ; Skip → rien ne change.
- « Staffe @Amadou à 50 % sur @ProjetX à partir du 1er janvier » → carte ;
  un dépassement de 100 % est signalé avant validation et, à défaut,
  refusé par le serveur avec le message affiché.
- Un utilisateur `sales` ne voit ni bouton ni ⌘J, et `/api/assistant` lui
  renvoie 403.
