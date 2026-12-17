import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const apiDir = join(root, "apps/admin/api");

/** Specifiers still imported at runtime: `import type` / `export type` are erased. */
function runtimeImports(source) {
  const statements = source.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[\w*\s{},$]+?\s+from\s+)?["']([^"']+)["']/gm);
  const dynamic = source.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g);
  return [...statements, ...dynamic].map((m) => m[1]);
}

/** The file a workspace package's exports map gives Node for `specifier`. */
function workspaceTarget(specifier) {
  const [, name, sub] = /^@quicksort\/([^/]+)(\/.*)?$/.exec(specifier);
  const dir = join(root, "packages", name);
  const entry = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).exports[`.${sub ?? ""}`];
  const target = typeof entry === "string" ? entry : entry?.default;
  assert.ok(target, `${specifier} is not exported for Node`);
  return join(dir, target);
}

// Vercel compiles each .ts file a function uses to .js but leaves package.json
// alone, so an exports map pointing at .ts names a file that is not deployed and
// the function crashes on load. Local Node and Vite run .ts directly and hide it.
test("workspace packages used by api functions export plain JavaScript", () => {
  const queue = readdirSync(apiDir).filter((f) => f.endsWith(".ts")).map((f) => join(apiDir, f));
  const seen = new Set(queue);
  const bad = new Set();
  let workspaceImports = 0;
  while (queue.length) {
    const file = queue.pop();
    for (const specifier of runtimeImports(readFileSync(file, "utf8"))) {
      let next;
      if (specifier.startsWith(".")) next = resolve(dirname(file), specifier);
      else if (specifier.startsWith("@quicksort/")) {
        workspaceImports++;
        next = workspaceTarget(specifier);
        if (!/\.m?js$/.test(next)) bad.add(`${relative(root, file)} -> ${specifier} (${relative(root, next)})`);
      } else continue;
      assert.ok(existsSync(next), `${relative(root, file)} imports a missing file: ${specifier}`);
      if (!seen.has(next)) { seen.add(next); queue.push(next); }
    }
  }
  assert.ok(workspaceImports > 0, "the walk reached no workspace import: is the import pattern still right?");
  assert.deepEqual([...bad], []);
});
