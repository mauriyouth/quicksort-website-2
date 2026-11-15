import type { SpotlightEmployee, SpotlightProject } from '../SpotlightSearch.tsx';

export type Mention = { type: 'employee' | 'project'; id: string; label: string; sub?: string };

/** Accent- and case-insensitive normaliser, shared with the Spotlight palette. */
export const norm = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const rank = (title: string, q: string): number => {
  const t = norm(title);
  if (t.startsWith(q)) return 0;
  return t.includes(q) ? 1 : -1;
};

export function filterMentions(
  query: string,
  employees: SpotlightEmployee[],
  projects: SpotlightProject[],
  limit = 8,
): Mention[] {
  const seen = new Set<string>();
  const people: Mention[] = [];
  for (const e of employees) {
    if (seen.has(e.person_id)) continue;
    seen.add(e.person_id);
    people.push({ type: 'employee', id: e.person_id, label: e.full_name, sub: e.email });
  }
  const q = norm(query.trim());
  if (!q) return people.slice(0, limit);

  const scored: { m: Mention; r: number; order: number }[] = [];
  const push = (m: Mention, order: number) => {
    const r = rank(m.label, q);
    if (r >= 0) scored.push({ m, r, order });
  };
  people.forEach((m, i) => push(m, i));
  projects.forEach((p, i) =>
    push({ type: 'project', id: p.id, label: p.title, sub: p.clientName }, people.length + i),
  );
  scored.sort((a, b) => a.r - b.r || a.order - b.order);
  return scored.slice(0, limit).map((s) => s.m);
}

/** Brackets and parentheses would break the token grammar, so they are dropped from the label. */
const cleanLabel = (label: string) =>
  label.replace(/[[\]()\r\n]/g, '').replace(/\s+/g, ' ').trim();

export const mentionToken = (m: Mention): string =>
  `@[${cleanLabel(m.label)}](${m.type}:${m.id})`;

const TOKEN = /@\[([^\]]*)\]\((employee|project):([^)\s]+)\)/g;

export function parseMentionTokens(text: string): { text: string; mentions: Mention[] } {
  const mentions: Mention[] = [];
  const out = text.replace(TOKEN, (_all, label: string, type: 'employee' | 'project', id: string) => {
    mentions.push({ type, id, label });
    return `@${label}`;
  });
  return { text: out, mentions };
}
