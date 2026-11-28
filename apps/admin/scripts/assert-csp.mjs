#!/usr/bin/env node
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { contentSecurityPolicy, cspViolations, inlineScriptBodies } from "./csp-policy.mjs";

const appRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(appRoot, "dist");

function readDistCss(dir) {
  let css = "";
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) css += readDistCss(path);
    else if (entry.name.endsWith(".css")) css += readFileSync(path, "utf8");
  }
  return css;
}

const sourceHtml = readFileSync(join(appRoot, "index.html"), "utf8");
const builtHtml = readFileSync(join(dist, "index.html"), "utf8");
const sourceScripts = inlineScriptBodies(sourceHtml);
const builtScripts = inlineScriptBodies(builtHtml);
if (sourceScripts.join("\0") !== builtScripts.join("\0")) {
  console.error("vite emitted different inline scripts than apps/admin/index.html.");
  console.error("The CSP hash is committed in vercel.json and must match the bytes that ship.");
  console.error(`source: ${JSON.stringify(sourceScripts)}`);
  console.error(`built:  ${JSON.stringify(builtScripts)}`);
  process.exit(1);
}

const csp = contentSecurityPolicy(JSON.parse(readFileSync(join(appRoot, "vercel.json"), "utf8")));
const errors = cspViolations({ html: builtHtml, csp, css: readDistCss(dist) });
if (errors.length) {
  console.error("Content-Security-Policy in apps/admin/vercel.json does not cover the built app:");
  for (const error of errors) console.error(`- ${error}`);
  console.error("Update the header. Do not add 'unsafe-inline' to script-src.");
  process.exit(1);
}

console.log(`CSP covers ${builtScripts.length} inline script(s) in dist/index.html.`);
