import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyTitle } from "../apps/admin/server/market/classify.ts";

const is = (title, family, group, level) => {
  const got = classifyTitle(title);
  assert.deepEqual([got.family, got.group, got.level], [family, group, level], title);
};

test("French and English leaders are deciders in their family", () => {
  is("Directeur des systèmes d'information", "it", "decider", "executive");
  is("DIRECTEUR DES SYSTEMES D’INFORMATION", "it", "decider", "executive");
  is("Chief Data Officer (Adjoint au DSI)", "data_ai", "decider", "executive");
  is("Head of AI and Interactive Systems Division", "data_ai", "decider", "head");
  is("Responsable du Laboratoire IA et sciences des Données (LIAD)", "data_ai", "decider", "head");
  is("DSI Adjoint - Infrastructures, Orchestration & Cybersécurité", "it", "decider", "director");
  is("Directeur du programme Transformation Numérique", "it", "decider", "director");
  is("Directeur des Achats et des Partenaires Stratégiques", "purchasing", "decider", "director");
  is("Directeur adjoint des achats et partenaires stratégiques", "purchasing", "decider", "director");
  is("Directeur de la rénovation des SI et processus de gestion (SAP, HR Access, Achats et transversal)", "it", "decider", "director");
  is("Manager IT - Calcul haute performance", "it", "decider", "manager");
  is("AI Lead", "data_ai", "decider", "manager");
  is("Chargée de mission IA Générative (DSI)", "data_ai", "decider", "manager");
});

test("compound top titles count, people working for the holder do not", () => {
  is("Chief Data & AI Officer", "data_ai", "decider", "executive");
  is("Chief Digital & Information Officer", "it", "decider", "executive");
  is("Vice-président Data", "data_ai", "decider", "director");
  is("SVP Data", "data_ai", "decider", "director");
  is("Directrice de la donnée", "data_ai", "decider", "director");
  is("Adjoint au DSI", "it", "decider", "manager");
  for (const title of ["Chief of Staff to the CIO", "Consultant CIO advisory", "Conseiller du CTO"]) assert.equal(classifyTitle(title).group, "none", title);
});

test("leading project managers counts, being one does not", () => {
  is("Responsable des chefs de projets de la DSI", "it", "decider", "head");
  for (const title of ["Chef de projet informatique", "Cheffe de projets IA", "IT Project Manager", "Data Manager", "Digital Product Owner", "Lead Data Scientist", "Tech Lead software", "Responsable de projet informatique"])
    assert.equal(classifyTitle(title).group, "none", title);
});

test("buyers are purchasing contacts, purchasing leaders are deciders", () => {
  is("Acheteuse informatique", "purchasing", "buyer", "staff");
  is("Lead Buyer IT", "purchasing", "buyer", "staff");
  is("Responsable achats informatiques", "purchasing", "decider", "head");
  is("Adjointe Chef de bureau Achats Équipements scientifiques, Projets industriels et Informatique", "purchasing", "decider", "head");
});

test("people outside the roles, trainees and former holders are none", () => {
  for (const title of ["", "Directeur scientifique", "Ingénieur à la DSI", "Stagiaire acheteur", "Apprentie acheteuse", "Assistante du directeur informatique", "ancien DSI", "Former CIO", "PhD student in AI", "Responsable communication digitale", "Directeur maintenance", "Directeur de recherche en intelligence artificielle"])
    assert.equal(classifyTitle(title).group, "none", title);
});

test("only a sole, non-deputy post is a sole role", () => {
  assert.equal(classifyTitle("Directeur des systèmes d'information").soleRole, "dsi");
  assert.equal(classifyTitle("DSI").soleRole, "dsi");
  assert.equal(classifyTitle("Chief Information Officer").soleRole, "dsi");
  assert.equal(classifyTitle("DSI adjoint").soleRole, null);
  assert.equal(classifyTitle("Directeur des Achats").soleRole, "purchasing");
  assert.equal(classifyTitle("Directeur des achats adjoint").soleRole, null);
  assert.equal(classifyTitle("Chief Data Officer").soleRole, "cdo");
});
