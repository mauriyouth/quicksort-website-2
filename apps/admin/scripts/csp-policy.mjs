import { createHash } from "node:crypto";

// Vercel applies apps/admin/vercel.json as static project config, so the
// script hash has to be committed. These helpers let the build compare that
// header with the HTML and CSS that actually ship.

const JSON_SCRIPT_TYPES = new Set(["application/json", "application/ld+json"]);

export function scriptHash(source) {
  return `'sha256-${createHash("sha256").update(source).digest("base64")}'`;
}

export function inlineScriptBodies(html) {
  const bodies = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = match[1];
    const body = match[2];
    if (/\bsrc\s*=/i.test(attrs) || body.length === 0) continue;
    const typeMatch = attrs.match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
    const type = (typeMatch?.[1] ?? typeMatch?.[2] ?? typeMatch?.[3] ?? "").trim().toLowerCase();
    if (JSON_SCRIPT_TYPES.has(type)) continue;
    bodies.push(body);
  }
  return bodies;
}

export function contentSecurityPolicy(vercelConfig) {
  const values = [];
  for (const group of vercelConfig.headers ?? []) {
    for (const header of group.headers ?? []) {
      if (String(header.key).toLowerCase() === "content-security-policy") values.push(header.value);
    }
  }
  if (values.length !== 1) {
    throw new Error(`expected one Content-Security-Policy header, found ${values.length}`);
  }
  return values[0];
}

export function directives(csp) {
  const map = new Map();
  for (const part of csp.split(";")) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    map.set(tokens[0].toLowerCase(), tokens.slice(1));
  }
  return map;
}

function effectiveSources(csp, names) {
  const map = directives(csp);
  for (const name of names) {
    if (map.has(name)) return map.get(name);
  }
  return [];
}

export function cssHasDataFont(css) {
  return /data:font\/|data:application\/(?:x-)?font/i.test(css);
}

// Problems that would produce a CSP violation, or that would widen script-src
// to 'unsafe-inline'. `css` is the built stylesheet text; pass "" to skip the
// font check.
export function cspViolations({ html, csp, css = "" }) {
  const errors = [];
  const scriptSrc = effectiveSources(csp, ["script-src-elem", "script-src", "default-src"]);
  if (scriptSrc.includes("'unsafe-inline'")) {
    errors.push("script-src includes 'unsafe-inline'; allow each inline script by its hash instead");
  }
  for (const body of inlineScriptBodies(html)) {
    const hash = scriptHash(body);
    if (!scriptSrc.includes(hash)) {
      const preview = body.length > 96 ? `${body.slice(0, 96)}…` : body;
      errors.push(`script-src is missing ${hash} for inline script: ${preview}`);
    }
  }
  if (cssHasDataFont(css)) {
    const fontSrc = effectiveSources(csp, ["font-src", "default-src"]);
    if (!fontSrc.includes("data:")) {
      errors.push("font-src is missing data:, but the built CSS inlines a font as a data: URL");
    }
  }
  return errors;
}
