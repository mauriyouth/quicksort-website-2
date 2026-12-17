// Quicksort OS French/English: every string passed to t(), tn() or tNode()
// has a French entry, and placeholders survive translation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SOURCES = ["apps/admin/src", "packages/hr-ui/src"];
const DICTS = [
  ...readdirSync(join(root, "apps/admin/src/i18n/fr")).map((f) => `apps/admin/src/i18n/fr/${f}`),
  "packages/hr-ui/src/fr.ts",
];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.(tsx?|mts)$/.test(name) && !name.endsWith(".d.ts") ? [path] : [];
  });
}

const STRING = String.raw`("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')`;
const unquote = (lit) => JSON.parse(lit[0] === "'" ? `"${lit.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"')}"` : lit);

/** Every literal key in the code, with where it is used. */
function usedKeys() {
  const keys = new Map();
  const add = (key, where) => keys.set(key, keys.get(key) ?? where);
  const bad = [];
  for (const base of SOURCES) {
    for (const file of walk(join(root, base))) {
      const where = relative(root, file);
      if (where.includes("/i18n/")) continue;
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(new RegExp(String.raw`(?<![\w.$])(?:t|tNode)\(\s*` + STRING, "g"))) add(unquote(m[1]), where);
      for (const m of src.matchAll(new RegExp(String.raw`(?<![\w.$])tn\([^"'\`]*?,\s*` + STRING + String.raw`\s*,\s*` + STRING, "g"))) {
        add(unquote(m[1]), where);
        add(unquote(m[2]), where);
      }
      for (const m of src.matchAll(/(?<![\w.$])(?:t|tn|tNode)\(\s*`[^`]*\$\{/g)) bad.push(`${where}: ${m[0]}…`);
    }
  }
  return { keys, bad };
}

async function french() {
  const merged = new Map();
  const conflicts = [];
  for (const path of DICTS) {
    const dict = (await import(pathToFileURL(join(root, path)).href)).default;
    for (const [en, fr] of Object.entries(dict)) {
      if (merged.has(en) && merged.get(en).fr !== fr) conflicts.push(`"${en}": "${merged.get(en).fr}" (${merged.get(en).path}) vs "${fr}" (${path})`);
      merged.set(en, { fr, path });
    }
  }
  return { merged, conflicts };
}

const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

test("every translated string has a French entry", async () => {
  const { keys } = usedKeys();
  const { merged } = await french();
  const missing = [...keys].filter(([key]) => !merged.get(key)?.fr).map(([key, where]) => `${where}: ${JSON.stringify(key)}`);
  assert.deepEqual(missing, [], `Missing French for:\n${missing.join("\n")}`);
});

test("t() takes a literal, not an interpolated template", () => {
  const { bad } = usedKeys();
  assert.deepEqual(bad, [], "Use t(\"… {name} …\", { name }) instead of a template literal");
});

test("French keeps the English placeholders", async () => {
  const { merged } = await french();
  const wrong = [...merged].filter(([en, { fr }]) => placeholders(en.split("||")[0]) !== placeholders(fr)).map(([en, { fr, path }]) => `${path}: "${en}" → "${fr}"`);
  assert.deepEqual(wrong, [], wrong.join("\n"));
});

test("an English string has one French translation across areas", async () => {
  const { conflicts } = await french();
  assert.deepEqual(conflicts, [], `Same key, different French — add a "||context" to one:\n${conflicts.join("\n")}`);
});

test("t, tn and tNode in English and plural rules", async () => {
  const { t, tn, lang } = await import(pathToFileURL(join(root, "packages/i18n/src/index.js")).href);
  assert.equal(lang, "en");
  assert.equal(t("Hello {name}", { name: "Ana" }), "Hello Ana");
  assert.equal(t("Open||status"), "Open");
  assert.equal(tn(1, "{count} day", "{count} days"), "1 day");
  assert.equal(tn(3, "{count} day", "{count} days"), "3 days");
});
