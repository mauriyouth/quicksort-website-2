/**
 * Client groups: a client may belong to a parent client (La Banque Postale
 * and BGPN under La Poste). sales_clients.parent_client_id holds the link;
 * these helpers read the tree from the loaded client list. The database
 * refuses cycles, but the walks still stop on one so bad data cannot hang
 * the page.
 */
type GroupNode = { id: string; name: string; parent_client_id: string | null };

export function subsidiariesOf<T extends GroupNode>(clients: T[], id: string): T[] {
  return clients.filter((c) => c.parent_client_id === id).sort((a, b) => a.name.localeCompare(b.name));
}

/** Direct parent first, group head last. */
export function ancestorsOf<T extends GroupNode>(clients: T[], id: string): T[] {
  const byId = new Map(clients.map((c) => [c.id, c]));
  const out: T[] = [];
  const seen = new Set([id]);
  let parent = byId.get(id)?.parent_client_id;
  while (parent && !seen.has(parent)) {
    const node = byId.get(parent);
    if (!node) break;
    seen.add(parent);
    out.push(node);
    parent = node.parent_client_id;
  }
  return out;
}

export function descendantIdsOf(clients: GroupNode[], id: string): Set<string> {
  const out = new Set<string>();
  const queue = [id];
  while (queue.length) {
    const current = queue.shift()!;
    for (const c of clients) {
      if (c.parent_client_id === current && c.id !== id && !out.has(c.id)) {
        out.add(c.id);
        queue.push(c.id);
      }
    }
  }
  return out;
}

/** Clients that may become the parent of `id` (null: a new client). */
export function parentCandidates<T extends GroupNode>(clients: T[], id: string | null): T[] {
  if (!id) return clients;
  const below = descendantIdsOf(clients, id);
  return clients.filter((c) => c.id !== id && !below.has(c.id));
}
