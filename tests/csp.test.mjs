import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  contentSecurityPolicy,
  cspViolations,
  cssHasDataFont,
  inlineScriptBodies,
  scriptHash,
} from "../apps/admin/scripts/csp-policy.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

// Bytes Chrome hashed for the theme bootstrap on os.quicksort.fr.
const THEME_BOOTSTRAP =
  "var d=document.documentElement,t='dark';try{t=localStorage.getItem('qs-theme')==='light'?'light':'dark'}catch(e){}d.setAttribute('data-theme',t);d.classList.toggle('dark',t==='dark')";

function appCsp(app) {
  return contentSecurityPolicy(JSON.parse(readFileSync(join(root, `apps/${app}/vercel.json`), "utf8")));
}

test("script hashes use the sha256 base64 CSP source Chrome reported", () => {
  assert.equal(scriptHash(THEME_BOOTSTRAP), "'sha256-ceUfysbVAVF2RM7cgAAEcleuVEuT3u4PsuFeUFUmoP4='");
  const [body] = inlineScriptBodies(readFileSync(join(root, "apps/admin/index.html"), "utf8"));
  assert.equal(body, THEME_BOOTSTRAP);
});

test("admin and candidate CSP headers cover the inline scripts in each index.html", () => {
  for (const app of ["admin", "candidate"]) {
    const html = readFileSync(join(root, `apps/${app}/index.html`), "utf8");
    // The admin stylesheet inlines one Martian Mono subset. Candidate does not.
    const css = app === "admin" ? "@font-face{src:url(data:font/woff2;base64,AA==)}" : "";
    assert.deepEqual(cspViolations({ html, csp: appCsp(app), css }), [], app);
  }
});

test("a changed inline script is rejected until its hash is added", () => {
  const html = `<script>${THEME_BOOTSTRAP}x</script><script src="/app.js"></script><script type="application/ld+json">{"@type":"x"}</script>`;
  const errors = cspViolations({ html, csp: appCsp("admin"), css: "" });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /script-src is missing 'sha256-/);
  assert.deepEqual(inlineScriptBodies(html), [`${THEME_BOOTSTRAP}x`]);
});

test("script-src unsafe-inline is rejected even when the hash is present", () => {
  const csp = appCsp("admin").replace("script-src 'self'", "script-src 'self' 'unsafe-inline'");
  const errors = cspViolations({
    html: readFileSync(join(root, "apps/admin/index.html"), "utf8"),
    csp,
    css: "",
  });
  assert.ok(errors.some((error) => error.includes("'unsafe-inline'")));
});

test("zod jitless is configured before the rest of the admin entry", () => {
  const entry = readFileSync(join(root, "apps/admin/src/main.tsx"), "utf8");
  const imports = [...entry.matchAll(/^import .+$/gm)].map((match) => match[0]);
  assert.equal(imports[0], 'import "./csp-zod";');
  const setup = readFileSync(join(root, "apps/admin/src/csp-zod.ts"), "utf8");
  assert.match(setup, /config\(\{\s*jitless:\s*true\s*\}\)/);
});

test("data fonts are detected only from font data URLs", () => {
  assert.equal(cssHasDataFont("src:url(data:font/woff2;base64,AA==)"), true);
  assert.equal(cssHasDataFont("src:url(data:application/font-woff;base64,AA==)"), true);
  assert.equal(cssHasDataFont("src:url(data:image/svg+xml;base64,AA==)"), false);
  const csp = appCsp("admin").replace("https://fonts.gstatic.com data:", "https://fonts.gstatic.com");
  // Removing the font-src data: token must fail when CSS inlines a font,
  // and must not fail for an image data URL.
  assert.equal(
    cspViolations({ html: "<script src=\"/a.js\"></script>", csp, css: "url(data:font/woff2;base64,AA==)" }).length,
    1,
  );
  assert.deepEqual(
    cspViolations({ html: "<script src=\"/a.js\"></script>", csp, css: "url(data:image/png;base64,AA==)" }),
    [],
  );
});
