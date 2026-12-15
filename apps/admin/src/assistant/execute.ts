import { t } from '@quicksort/i18n';
import type { Proposal } from './proposal.ts';

export type Outcome = { status: 'done'; detail: string } | { status: 'failed'; detail: string };

export type ExecuteDeps = {
  saveMonth: (input: { employeeId: string; month: string; version: number; entries: any[] }) => Promise<unknown>;
  executeCommand: (command: Record<string, unknown>) => Promise<unknown>;
  errorMessage: (error: unknown) => string | Promise<string>;
};

// The screens' data modules and @quicksort/hr-db use extensionless and browser-only imports
// (import.meta.env), so they are loaded lazily: importing this file works under plain node,
// and tests inject fakes.
const defaultDeps: ExecuteDeps = {
  saveMonth: async input => (await import('../cra/data')).saveMonth(input),
  executeCommand: async command => (await import('../hr/data')).executeCommand(command),
  errorMessage: async error => (await import('@quicksort/hr-db')).errorMessage(error),
};

export async function executeProposal(p: Proposal, edits: Record<string, string>, deps: ExecuteDeps = defaultDeps): Promise<Outcome> {
  const needsLine = p.fields.some(f => f.editable === 'pricing_line' && f.options?.length);
  const line = edits.pricing_line;
  if (needsLine && !line) return { status: 'failed', detail: t('Pick the pricing line first.') };
  try {
    if (p.execute.type === 'cra_save_month') {
      const { employeeId, month, version, entries } = p.execute;
      await deps.saveMonth({ employeeId, month, version, entries });
      return { status: 'done', detail: t('Leave saved') };
    }
    const command = { ...p.execute.command };
    if (edits.note !== undefined) command.rationale = edits.note;
    if (line) command.pricing_line = line;
    await deps.executeCommand(command);
    return { status: 'done', detail: t('Assignment saved') };
  } catch (error) {
    return { status: 'failed', detail: await describe(error, deps) };
  }
}

/** errorMessage is lazily imported; if that import fails, the card still gets a message. */
async function describe(error: unknown, deps: ExecuteDeps): Promise<string> {
  try {
    return await deps.errorMessage(error);
  } catch {
    return t('Something went wrong. Try again.');
  }
}
