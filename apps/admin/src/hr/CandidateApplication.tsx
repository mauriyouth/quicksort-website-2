import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useSession } from '@clerk/react';
import { ArrowUpRight, GraduationCap, X } from 'lucide-react';
import { z } from 'zod';
import { db, errorMessage } from '@quicksort/hr-db';
import { Button, Input, NativeSelect, NativeSelectOption, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, Textarea } from '@quicksort-sas/ui';
import { cn } from 'cn';
import { MAX_INTAKE_PDF_BYTES, certificationEntry, certificationLines, credentialLines, educationEntry, educationLines, languageEntry, languageLines, parsedProfileSchema, type CredentialKind, type ExperienceItem } from '../candidate-intake';
import { linkButton } from '../ui';
import type { Application, ApplicationStage, Event, Person } from './domain';
import { Readiness, panelText, stages, teamOptions, type RecordContext } from './PersonWorkspace';
import { fileResume, findCvs, setCvLanguage, type CvLanguage, type FiledCv, type FiledCvs } from './recruitmentCv';
import { groupSkills } from './skillFamilies';
import { CREDENTIAL_FORMS, Dialog, Empty, Field, Form, SearchMultiField, date, initials, label, text } from './ui';

/**
 * Applications tab of a person record: one application at a time, its
 * pipeline stepper, the candidate context (resume, experience, skills,
 * credentials, activity) and the stage decision panel. The application's
 * interviews, offers, contract and hire sections render below (`records`).
 */

const card = 'rounded-xl border border-border bg-card text-card-foreground';
const cardTitle = 'm-0 text-base font-semibold';
const quiet = 'text-[13px] text-muted-foreground';
const SIGNALS = ['Skills match the role', 'Right seniority', 'Relevant experience', 'Location works', 'Strong referral'];
const REASONS = ['Skills gap', 'Not senior enough', 'Salary expectations', 'Location / remote', 'Culture or motivation', 'Other'];

const listed = (raw: string) => raw.split(/[\n,]/).map(item => item.trim()).filter(Boolean);
const lines = (raw: string) => raw.split('\n').map(item => item.trim()).filter(Boolean);
/** "English — C1", "MSc Data Science · Sorbonne · 2019" → ["English", "C1"]… */
const parts = (line: string) => line.split(/\s+[—–·|]\s+|\s+-\s+|\s*:\s+/).map(part => part.trim()).filter(Boolean);
const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
/** Two-letter badge: initials of several words, else the first two letters ("Contoso" → "CO"). */
const badge = (name: string) => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? initials(name) : name.trim().slice(0, 2)).toUpperCase();
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function months(start: string, end: string) {
  const [sy, sm] = start.split('-').map(Number);
  const now = new Date();
  const [ey, em] = end ? end.split('-').map(Number) : [now.getFullYear(), now.getMonth() + 1];
  if (!sy || !ey) return 0;
  return Math.max(0, (ey - sy) * 12 + ((em || 1) - (sm || 1)) + 1);
}
function duration(total: number) {
  const years = Math.floor(total / 12), rest = total % 12;
  return [years ? `${years} yr${years === 1 ? '' : 's'}` : '', rest ? `${rest} mo${rest === 1 ? '' : 's'}` : ''].filter(Boolean).join(' ') || '< 1 mo';
}
function monthLabel(value: string) {
  const [y, m] = value.split('-').map(Number);
  if (!y) return '';
  return m ? new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : String(y);
}
const newestFirst = (items: ExperienceItem[]) => [...items].sort((a, b) => (b.end ? b.start : '9999').localeCompare(a.end ? a.start : '9999') || b.start.localeCompare(a.start));

function Pill({ selected, danger, dashed, children, ...props }: { selected?: boolean; danger?: boolean; dashed?: boolean } & React.ComponentProps<'button'>) {
  return <button type="button" aria-pressed={dashed ? undefined : !!selected} className={cn('min-h-9 rounded-full border px-3.5 text-[13px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50', selected ? danger ? 'border-destructive bg-destructive font-semibold text-white' : 'border-foreground bg-foreground font-semibold text-background' : dashed ? 'border-dashed border-faint bg-card hover:border-foreground' : 'border-border bg-card hover:border-faint')} {...props}>
    {children}
  </button>;
}
function CardHead({ title, level = 2, action }: { title: string; level?: 2 | 3; action?: ReactNode }) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
    <Heading className={level === 2 ? cardTitle : 'm-0 text-sm font-semibold'}>{title}</Heading>
    {action}
  </div>;
}
function AddButton({ onClick, children = '+ Add' }: { onClick: () => void; children?: ReactNode }) {
  return <Button type="button" variant="ghost" size="sm" onClick={onClick}>{children}</Button>;
}
/** Adds one credential (degree, certification, language) with one input per field. */
function CredentialAdd({ kind, onSave, onCancel, busy }: { kind: CredentialKind; onSave: (line: string) => Promise<void>; onCancel: () => void; busy: boolean }) {
  const form = CREDENTIAL_FORMS[kind];
  const [entry, setEntry] = useState<Record<string, string>>(() => Object.fromEntries(form.fields.map(field => [field.key, ''])));
  const [first, ...rest] = form.fields;
  const ready = !!entry[first.key].trim();
  const input = (field: typeof first, className?: string, autoFocus = false) => <Input key={field.key} aria-label={field.label} autoFocus={autoFocus} className={cn(field.year ? 'num w-28 flex-none' : className)} inputMode={field.year ? 'numeric' : undefined} value={entry[field.key]} placeholder={field.placeholder} onChange={event => setEntry(current => ({ ...current, [field.key]: event.target.value }))} />;
  return <form className="flex flex-col gap-2" aria-label={`New ${form.noun.toLowerCase()}`} onSubmit={event => {
    event.preventDefault();
    if (ready) void onSave(form.write(entry)).then(onCancel, () => {});
  }} onKeyDown={event => {
    if (event.key === 'Escape') onCancel();
  }}>
    {input(first, undefined, true)}
    <div className="flex flex-wrap gap-2">
      {rest.map(field => input(field, 'min-w-0 flex-1 basis-40'))}
    </div>
    <div className="flex justify-end gap-2">
      <Button type="button" size="sm" variant="outline" onClick={onCancel}>Cancel</Button>
      <Button type="submit" size="sm" disabled={busy || !ready}>Add</Button>
    </div>
  </form>;
}
/** One-line inline adder for skills. */
function InlineAdd({ label: title, placeholder, onSave, onCancel, busy }: { label: string; placeholder: string; onSave: (value: string) => Promise<void>; onCancel: () => void; busy: boolean }) {
  const [value, setValue] = useState('');
  return <form className="flex flex-wrap gap-2" onSubmit={event => {
    event.preventDefault();
    if (value.trim()) void onSave(value.trim()).then(onCancel, () => {});
  }}>
    <Input aria-label={title} autoFocus className="min-w-0 flex-1 basis-48" value={value} placeholder={placeholder} onChange={event => setValue(event.target.value)} onKeyDown={event => {
      if (event.key === 'Escape') onCancel();
    }} />
    <Button type="button" size="sm" variant="outline" onClick={onCancel}>Cancel</Button>
    <Button type="submit" size="sm" disabled={busy || !value.trim()}>Add</Button>
  </form>;
}

/** The person's English and French resumes on Drive: undefined while looking. */
function useResumes(personId: string) {
  const [cvs, setCvs] = useState<FiledCvs | undefined>(undefined);
  const [cvError, setCvError] = useState('');
  const [reloads, setReloads] = useState(0);
  const { session } = useSession();
  // Stable token getter: the CV lookup must not re-run when the session object is re-created.
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const getToken = useCallback(() => sessionRef.current?.getToken({ template: 'supabase' }) ?? Promise.resolve(null), []);
  const signedIn = !!session;
  useEffect(() => {
    let cancelled = false;
    setCvError('');
    void findCvs(getToken, personId).then(found => {
      if (!cancelled) setCvs(found);
    }).catch(failure => {
      if (!cancelled) {
        setCvError(errorMessage(failure));
        setCvs({ en: null, fr: null, other: null });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [personId, getToken, signedIn, reloads]);
  return { cvs, cvError, getToken, userId: session?.user?.id, refresh: () => setReloads(n => n + 1) };
}

type SaveProfile = (fields: Partial<Pick<Person, 'skills' | 'languages' | 'degrees' | 'certifications' | 'experience' | 'linkedin_url' | 'headline' | 'summary'>>) => Promise<void>;

/**
 * The candidate data an application carried (resume, description,
 * experience), shown on the Profile tab once the person is engaged and the
 * Applications tab leaves the record. Skills and credentials are already
 * edited on the profile form, so they are not repeated here.
 */
export function ResumeBackground({ person, context }: { person: Person; context: RecordContext }) {
  const { run, busy } = context;
  const save: SaveProfile = fields => run({ kind: 'update_person', person_id: person.id, expected_version: person.version, full_name: person.full_name, ...fields }, '').then(() => undefined);
  return <>
    <Resumes person={person} save={save} busy={busy} />
    <ProfileDescription summary={person.summary} save={save} busy={busy} />
    <Experience items={newestFirst(person.experience)} save={save} busy={busy} />
  </>;
}

export function CandidateApplication({ person, context, initialId, records }: {
  person: Person;
  context: RecordContext;
  initialId?: string | null;
  records: (application: Application) => ReactNode;
}) {
  const { workspace, run, busy } = context;
  const applications = workspace.applications.filter(application => application.person_id === person.id);
  const [selected, setSelected] = useState(initialId ?? applications[0]?.id ?? '');
  const current = applications.find(application => application.id === selected) ?? applications[0];
  const [target, setTarget] = useState<ApplicationStage | ''>('');
  const [done, setDone] = useState<{ text: string; undo: () => Promise<unknown> } | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const currentId = current?.id;
  useEffect(() => {
    setTarget('');
    setDone(null);
  }, [currentId]);

  if (!current) return <>
    <Empty>No application yet. Add this person to a hiring need from Recruiting → Talent pool.</Empty>
    <CandidateContext person={person} context={context} />
  </>;

  const opportunity = workspace.opportunities.find(item => item.id === current.opportunity_id);
  const active = current.status === 'active';
  const stageIndex = stages.indexOf(current.stage);
  const next = stages[stageIndex + 1] as ApplicationStage | undefined;
  const moveTarget = target && stages.indexOf(target) > stageIndex ? target : next ?? '';
  const latest = () => context.workspace.applications.find(item => item.id === current.id) ?? current;
  const advanced = async (from: ApplicationStage, to: ApplicationStage) => {
    setTarget('');
    setDone({
      text: `Moved to ${label(to)}`,
      undo: () => run({ kind: 'move_application', application_id: current.id, expected_version: latest().version, to_stage: from, rationale: `Undo of the move to ${label(to)}` }, `Moved back to ${label(from)}.`)
    });
  };
  const closed = (status: string) => setDone({
    text: `Application closed · ${label(status)}`,
    undo: () => run({ kind: 'reopen_application', application_id: current.id, expected_version: latest().version, rationale: 'Undo of the disposition' }, 'Application reopened.')
  });
  const age = daysSince(current.stage_entered_at);

  return <div className="flex min-w-0 flex-col gap-5">
    <section aria-label="Application" className={cn(card, 'overflow-hidden')}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-2">
          <label htmlFor={`application-${person.id}`} className="label-mono">Application</label>
          <NativeSelect id={`application-${person.id}`} className="min-w-0 font-semibold" value={current.id} onChange={event => setSelected(event.target.value)}>
            {applications.map(application => <NativeSelectOption value={application.id} key={application.id}>
              {workspace.opportunities.find(item => item.id === application.opportunity_id)?.title ?? 'Hiring need'}{applications.length > 1 ? ` · ${date(application.created_at)}` : ''}
            </NativeSelectOption>)}
          </NativeSelect>
          <StatusTag status={current.status} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {person.email && <a className={linkButton({ variant: 'outline', size: 'sm' })} href={`mailto:${person.email}`}>Email</a>}
          {active && <Button variant="outline" size="sm" onClick={() => setScheduling(true)}>Schedule interview</Button>}
        </div>
      </div>
      <div className={cn('flex flex-wrap items-center gap-x-1.5 gap-y-1 border-b border-border px-5 py-2.5', quiet)}>
        <span>Opened {date(current.created_at)}</span>
        {active && <span>· {plural(age, 'day')} in current stage</span>}
        <span>·</span>
        <OwnerControl application={current} context={context} />
      </div>
      <ol aria-label="Pipeline stages" className="m-0 grid list-none grid-cols-[repeat(8,minmax(112px,1fr))] gap-1.5 overflow-x-auto p-4 px-5">
        {stages.map((stage, index) => {
          const isDone = index < stageIndex || current.status === 'hired';
          const isCurrent = index === stageIndex && current.status !== 'hired';
          const isTarget = active && index === stages.indexOf(moveTarget as ApplicationStage) && index > stageIndex;
          const pickable = active && index > stageIndex;
          const tag = isDone ? 'Done' : isCurrent ? active ? 'Current' : 'Closed' : isTarget ? 'Moving to' : `Step ${index + 1}`;
          return <li key={stage} className="min-w-0">
            <button type="button" aria-disabled={!pickable || undefined} aria-current={isCurrent ? 'step' : undefined} onClick={() => {
              if (pickable) setTarget(stage);
            }} className={cn('flex min-h-16 w-full flex-col gap-0.5 rounded-lg px-2.5 pb-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring', isCurrent && (active ? 'bg-pivot/15' : 'bg-destructive/5'), isTarget && 'bg-muted', pickable ? 'cursor-pointer hover:bg-muted' : 'cursor-default', !isDone && !isCurrent && !isTarget && 'text-muted-foreground')}>
              <span aria-hidden="true" className={cn('mb-2 block h-1 rounded-sm', isDone ? 'bg-foreground' : isCurrent ? active ? 'bg-pivot' : 'bg-destructive' : isTarget ? 'bg-[repeating-linear-gradient(90deg,var(--foreground)_0_6px,transparent_6px_10px)]' : 'bg-border')} />
              <span className="label-mono">{tag}</span>
              <span className="text-sm font-semibold">{label(stage)}</span>
            </button>
          </li>;
        })}
      </ol>
    </section>

    {done && <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-foreground px-4 py-3.5 text-background">
      <span>{done.text}</span>
      <div className="flex gap-2">
        <Button size="sm" variant="ghost" className="border border-background/40 text-background hover:bg-background/10 hover:text-background" disabled={busy} onClick={() => void done.undo().then(() => setDone(null), () => {})}>Undo</Button>
        <Button size="icon-sm" variant="ghost" aria-label="Dismiss" className="text-background hover:bg-background/10 hover:text-background" onClick={() => setDone(null)}><X aria-hidden="true" /></Button>
      </div>
    </div>}

    <div className="grid items-start gap-5 @min-[46rem]:grid-cols-[minmax(0,1fr)_minmax(18rem,21rem)]">
      <div className="order-2 flex min-w-0 flex-col gap-5 @min-[46rem]:order-1">
        <CandidateContext person={person} context={context} application={current} />
      </div>
      <div className="order-1 flex min-w-0 flex-col gap-5 @min-[46rem]:sticky @min-[46rem]:top-20 @min-[46rem]:order-2">
        {active
          ? <DecisionPanel key={current.id} application={current} context={context} target={moveTarget} setTarget={setTarget} onAdvanced={advanced} onClosed={closed} />
          : <ClosedPanel application={current} context={context} onReopened={() => setDone(null)} />}
      </div>
    </div>

    {records(current)}

    {scheduling && <Dialog title={`Schedule an interview · ${person.full_name}`} close={() => setScheduling(false)}>
      <Form run={async (input, success) => {
        const result = await run(input, success);
        setScheduling(false);
        return result;
      }} busy={busy} button="Schedule interview" success="Interview recorded. Send the calendar invitation manually." submit={data => ({
        kind: 'schedule_interview',
        application_id: current.id,
        interview_kind: text(data, 'interview_kind') as 'hr' | 'technical' | 'client',
        scheduled_at: new Date(text(data, 'scheduled_at')).toISOString(),
        panel: panelText(context.workspace, data),
        location: text(data, 'location')
      })}>
        <Field name="interview_kind" label="Interview type" options={['hr', 'technical', 'client'].map(value => ({ value, label: label(value) }))} required />
        <Field name="scheduled_at" label="Date and time" type="datetime-local" required />
        <SearchMultiField name="panel" label="Interview panel" options={teamOptions(context.workspace)} placeholder="Search the Quicksort team…" empty="No interviewer added yet." hint="Search and add one or several team members." />
        <Field name="location" label="Meeting link or location" />
      </Form>
    </Dialog>}
  </div>;
}

function StatusTag({ status }: { status: Application['status'] }) {
  return <span className={cn('label-mono rounded px-2 py-1', status === 'active' ? 'bg-pivot/25 text-foreground' : status === 'hired' ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground')}>{label(status)}</span>;
}

function OwnerControl({ application, context }: { application: Application; context: RecordContext }) {
  const { run, busy, actorEmail } = context;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(application.owner_email || actorEmail);
  if (!editing) return <span className="inline-flex items-center gap-1">
    Owner:
    <Button variant="link" size="xs" className="h-auto px-0 text-[13px] text-foreground" onClick={() => {
      setValue(application.owner_email || actorEmail);
      setEditing(true);
    }}>{application.owner_email || 'Assign'}</Button>
  </span>;
  return <form className="inline-flex flex-wrap items-center gap-1.5" onSubmit={event => {
    event.preventDefault();
    void run({ kind: 'assign_application_owner', application_id: application.id, expected_version: application.version, owner_email: value.trim() }, '').then(() => setEditing(false), () => {});
  }}>
    <label htmlFor={`owner-${application.id}`}>Owner:</label>
    <Input id={`owner-${application.id}`} type="email" autoFocus className="h-8 w-60" value={value} onChange={event => setValue(event.target.value)} onKeyDown={event => {
      if (event.key === 'Escape') setEditing(false);
    }} />
    <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
    <Button type="submit" size="sm" disabled={busy}>Save</Button>
  </form>;
}

function DecisionPanel({ application, context, target, setTarget, onAdvanced, onClosed }: {
  application: Application;
  context: RecordContext;
  target: ApplicationStage | '';
  setTarget: (stage: ApplicationStage) => void;
  onAdvanced: (from: ApplicationStage, to: ApplicationStage) => void;
  onClosed: (status: string) => void;
}) {
  const { workspace, run, busy } = context;
  const [mode, setMode] = useState<'advance' | 'reject'>('advance');
  const [signals, setSignals] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [disposition, setDisposition] = useState<'rejected' | 'withdrawn'>('rejected');
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [ready, setReady] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const onLoaded = useCallback((value: boolean) => setReady(value), []);
  useEffect(() => setReady(null), [target]);
  const stageIndex = stages.indexOf(application.stage);
  const targets = stages.slice(stageIndex + 1);
  const canAdvance = !!target && comment.trim().length > 0 && ready !== false && !saving && !busy;
  const canClose = (!!reason || details.trim().length > 0) && !saving && !busy;
  const tab = (on: boolean) => cn('min-h-10 rounded-[7px] text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring', on ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground');
  async function submit(action: () => Promise<unknown>, after: () => void) {
    setSaving(true);
    setError('');
    try {
      await action();
      after();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }
  return <section aria-label="Stage decision" className={cn(card, 'flex flex-col gap-[18px] border-faint p-5')}>
    <div className="flex flex-col gap-1">
      <h2 className={cardTitle}>Decision</h2>
      <span className={quiet}>Currently in <strong className="font-semibold text-foreground">{label(application.stage)}</strong></span>
    </div>
    <div role="tablist" aria-label="Decision type" className="grid grid-cols-2 gap-1 rounded-[10px] bg-muted p-1">
      <button type="button" role="tab" aria-selected={mode === 'advance'} className={tab(mode === 'advance')} onClick={() => setMode('advance')}>Advance</button>
      <button type="button" role="tab" aria-selected={mode === 'reject'} className={tab(mode === 'reject')} onClick={() => setMode('reject')}>Reject or close</button>
    </div>

    {mode === 'advance' && (targets.length ? <div className="flex flex-col gap-[18px]">
      <div className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold">Move to</span>
        <div className="flex flex-wrap gap-1.5">
          {targets.map((stage, index) => <Pill key={stage} selected={stage === target} onClick={() => setTarget(stage)}>{label(stage)}{index === 0 ? '  ·  next' : ''}</Pill>)}
        </div>
      </div>
      {target && <div className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold">Required for {label(target)}</span>
        <Readiness key={`${target}-${workspace.events.length}`} applicationId={application.id} stage={target} onLoaded={onLoaded} />
      </div>}
      <div className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold">What supports this move?</span>
        <div className="flex flex-wrap gap-1.5">
          {SIGNALS.map(signal => <Pill key={signal} selected={signals.includes(signal)} onClick={() => setSignals(list => list.includes(signal) ? list.filter(item => item !== signal) : [...list, signal])}>{signal}</Pill>)}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`advance-${application.id}`} className="text-[13px] font-semibold">Comment <span className="text-destructive">*</span></label>
        <Textarea id={`advance-${application.id}`} rows={4} className="resize-y" value={comment} onChange={event => setComment(event.target.value)} placeholder="Factual evidence for the move, e.g. what you saw in the CV or call." />
        <span className="text-xs text-muted-foreground">Internal. Saved to the candidate record, never shared with them.</span>
      </div>
      {error && <p role="alert" className="m-0 text-[13px] text-destructive">{error}</p>}
      <Button size="lg" className="h-12 text-[15px]" disabled={!canAdvance} onClick={() => {
        if (!target) return;
        const to = target, from = application.stage;
        const rationale = [signals.join(' · '), comment.trim()].filter(Boolean).join(' — ');
        void submit(() => run({ kind: 'move_application', application_id: application.id, expected_version: application.version, to_stage: to, rationale }, ''), () => {
          setSignals([]);
          setComment('');
          onAdvanced(from, to);
        });
      }}>{saving ? 'Recording…' : `Move to ${target ? label(target) : '…'} →`}</Button>
    </div> : <p className={cn('m-0', quiet)}>This application is at the last stage. Hire the candidate from the section below once the contract is signed.</p>)}

    {mode === 'reject' && <div className="flex flex-col gap-[18px]">
      <div className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold">Disposition</span>
        <div className="flex flex-wrap gap-1.5">
          {(['rejected', 'withdrawn'] as const).map(value => <Pill key={value} selected={disposition === value} onClick={() => setDisposition(value)}>{label(value)}</Pill>)}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold">Reason <span className="text-destructive">*</span></span>
        <div className="flex flex-wrap gap-1.5">
          {REASONS.map(value => <Pill key={value} danger selected={reason === value} onClick={() => setReason(current => current === value ? '' : value)}>{value}</Pill>)}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`reject-${application.id}`} className="text-[13px] font-semibold">Details</label>
        <Textarea id={`reject-${application.id}`} rows={3} className="resize-y" value={details} onChange={event => setDetails(event.target.value)} placeholder="Pick a reason above or describe it here." />
        <span className="text-xs text-muted-foreground">History is kept. The application can be reopened later.</span>
      </div>
      {error && <p role="alert" className="m-0 text-[13px] text-destructive">{error}</p>}
      <Button size="lg" variant="destructive" className="h-12 text-[15px]" disabled={!canClose} onClick={() => {
        const status = disposition;
        void submit(() => run({ kind: 'dispose_application', application_id: application.id, expected_version: application.version, status, reason: [reason, details.trim()].filter(Boolean).join(' — ') }, ''), () => onClosed(status));
      }}>{saving ? 'Recording…' : 'Record disposition'}</Button>
    </div>}
  </section>;
}

function ClosedPanel({ application, context, onReopened }: { application: Application; context: RecordContext; onReopened: () => void }) {
  const { run, busy } = context;
  const [error, setError] = useState('');
  const reopenable = application.status === 'rejected' || application.status === 'withdrawn';
  return <section aria-label="Stage decision" className={cn(card, 'flex flex-col gap-3 p-5')}>
    <h2 className={cardTitle}>{application.status === 'hired' ? 'Hired' : `Closed · ${label(application.status)}`}</h2>
    {application.reason && <p className="m-0 text-sm">{application.reason}</p>}
    <span className={quiet}>Last stage: {label(application.stage)} · updated {date(application.updated_at)}</span>
    {reopenable && <Button variant="outline" disabled={busy} onClick={() => {
      setError('');
      void run({ kind: 'reopen_application', application_id: application.id, expected_version: application.version }, 'Application reopened.').then(onReopened, failure => setError(errorMessage(failure)));
    }}>Reopen application</Button>}
    {error && <p role="alert" className="m-0 text-[13px] text-destructive">{error}</p>}
  </section>;
}

/* ---------- Candidate context (left column) ---------- */

function CandidateContext({ person, context, application }: {
  person: Person;
  context: RecordContext;
  application?: Application;
}) {
  const { workspace, run, busy } = context;
  // Profile edits send only the changed field; the command keeps the rest.
  const save: SaveProfile = fields => run({ kind: 'update_person', person_id: person.id, expected_version: person.version, full_name: person.full_name, ...fields }, '').then(() => undefined);
  const opportunity = application ? workspace.opportunities.find(item => item.id === application.opportunity_id) : undefined;
  const experience = newestFirst(person.experience);
  const now = experience.find(item => !item.end);
  return <>
    <Resumes person={person} save={save} busy={busy} />
    <section className={cn(card, 'flex flex-col gap-4 p-5')}>
      <h2 className={cardTitle}>At a glance</h2>
      <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
        <Glance term="Current title">{now ? `${now.title}${now.company ? ` · ${now.company}` : ''}` : person.headline || '—'}</Glance>
        <Glance term="Hiring need">{opportunity?.title ?? '—'}</Glance>
        <Glance term="Location">{person.location || '—'}</Glance>
        <Glance term="Applied via">{application ? <>
          {person.linkedin_url && application.source === 'linkedin' ? <a href={person.linkedin_url} target="_blank" rel="noopener noreferrer">LinkedIn</a> : label(application.source)}
          {application.referrer && ` (${application.referrer})`} · {date(application.created_at)}
        </> : label(person.source || 'other')}</Glance>
        {person.linkedin_url && <Glance term="LinkedIn"><a className="inline-flex items-center gap-1 font-medium" href={person.linkedin_url} target="_blank" rel="noopener noreferrer">LinkedIn profile <ArrowUpRight className="size-3" aria-hidden="true" /></a></Glance>}
      </dl>
    </section>
    <ProfileDescription summary={person.summary} save={save} busy={busy} />
    <Experience items={experience} save={save} busy={busy} />
    <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(280px,1fr))]">
      <SkillsLanguages person={person} experience={experience} save={save} busy={busy} />
      <EducationCertifications person={person} save={save} busy={busy} />
    </div>
    {application && <Activity events={workspace.events.filter(event => event.application_id === application.id)} />}
  </>;
}

function Glance({ term, children }: { term: string; children: ReactNode }) {
  return <div className="min-w-0">
    <dt className="text-xs text-muted-foreground">{term}</dt>
    <dd className="m-0 mt-1 break-words">{children}</dd>
  </div>;
}

const RESUME_LANGUAGES: { key: CvLanguage; title: string }[] = [{ key: 'en', title: 'English' }, { key: 'fr', title: 'French' }];
const uploadedOn = (cv: FiledCv) => cv.createdTime || cv.modifiedTime ? ` · uploaded ${date(cv.createdTime || cv.modifiedTime || '')}` : '';

/**
 * The person's resumes on Google Drive: one English and one French. Each
 * language can be previewed, downloaded or replaced; a CV filed before
 * languages were tracked can be labelled. "Import from resume" reads one.
 */
function Resumes({ person, save, busy }: { person: Person; save: SaveProfile; busy: boolean }) {
  const { cvs, cvError, getToken, userId, refresh } = useResumes(person.id);
  const [previewing, setPreviewing] = useState<FiledCv | null>(null);
  const [working, setWorking] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const uploadFor = useRef<CvLanguage>('en');
  async function upload(file: File, language: CvLanguage) {
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) return setError('Upload the resume as a PDF.');
    if (file.size > MAX_INTAKE_PDF_BYTES) return setError('The PDF is larger than 10 MB.');
    setWorking(language);
    setError('');
    // Through the candidate-documents bucket, as in Add person: the API reads it back and files it on Drive.
    const path = `${userId}/${crypto.randomUUID()}.pdf`;
    try {
      if (!userId) throw new Error('Your session expired. Sign in again.');
      const uploaded = await db().storage.from('candidate-documents').upload(path, file, { upsert: false, contentType: 'application/pdf' });
      if (uploaded.error) throw new Error('The PDF could not be uploaded. Please try again.');
      await fileResume(getToken, { storagePath: path, personId: person.id, personName: person.full_name, language });
      refresh();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      void db().storage.from('candidate-documents').remove([path]).catch(() => {});
      setWorking('');
    }
  }
  async function markLanguage(file: FiledCv, language: CvLanguage) {
    setWorking(`label-${language}`);
    setError('');
    try {
      await setCvLanguage(getToken, { personId: person.id, fileId: file.id, language });
      refresh();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setWorking('');
    }
  }
  const pick = (language: CvLanguage) => {
    uploadFor.current = language;
    input.current?.click();
  };
  const sources = cvs ? [
    ...RESUME_LANGUAGES.flatMap(item => cvs[item.key] ? [{ id: cvs[item.key]!.id, title: `${item.title} resume` }] : []),
    ...(cvs.other ? [{ id: cvs.other.id, title: 'Unlabelled resume' }] : [])
  ] : [];
  return <section className={cn(card, 'flex flex-col gap-3 px-5 py-4')} aria-label="Resumes">
    <div className="flex flex-col gap-0.5">
      <h2 className={cardTitle}>Resumes</h2>
      <span className={quiet}>One English and one French resume, filed on Google Drive. Uploading replaces that language's resume.</span>
    </div>
    <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) void upload(file, uploadFor.current);
    }} />
    <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
      {RESUME_LANGUAGES.map(item => {
        const cv = cvs?.[item.key];
        return <ResumeRow key={item.key} title={item.title} cv={cv} status={cvs === undefined ? 'Looking on Google Drive…' : cv ? `${cv.name}${uploadedOn(cv)}` : 'Not filed yet'} preview={setPreviewing}>
          <Button variant={cv ? 'ghost' : 'outline'} size="sm" disabled={!!working || cvs === undefined} onClick={() => pick(item.key)}>
            {working === item.key ? 'Uploading…' : cv ? 'Replace' : 'Upload PDF'}
          </Button>
        </ResumeRow>;
      })}
      {cvs?.other && <ResumeRow title="Language not set" cv={cvs.other} status={`${cvs.other.name}${uploadedOn(cvs.other)}`} preview={setPreviewing}>
        {RESUME_LANGUAGES.map(item => <Button key={item.key} variant="ghost" size="sm" disabled={!!working} onClick={() => void markLanguage(cvs.other!, item.key)}>
          {working === `label-${item.key}` ? 'Saving…' : `Mark ${item.title}`}
        </Button>)}
      </ResumeRow>}
    </ul>
    {(error || cvError) && <p role="alert" className="m-0 text-[13px] text-destructive">{error || cvError}</p>}
    <ResumeImport person={person} save={save} busy={busy} getToken={getToken} sources={sources} />
    <ResumePreview person={person} cv={previewing} open={!!previewing} close={() => setPreviewing(null)} />
  </section>;
}

function ResumeRow({ title, cv, status, preview, children }: { title: string; cv: FiledCv | null | undefined; status: string; preview: (cv: FiledCv) => void; children?: ReactNode }) {
  return <li className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1">
    <div className="flex min-w-0 items-center gap-3">
      <button type="button" disabled={!cv} onClick={() => cv && preview(cv)} aria-label={`Preview the ${title} resume`} className="flex h-12 w-9 flex-none flex-col gap-[3px] rounded border border-border bg-background px-[5px] py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring enabled:cursor-pointer disabled:opacity-40">
        <span className="block h-[4px] w-[70%] rounded-[1px] bg-foreground" />
        {[100, 90, 100, 60].map((width, index) => <span key={index} className="block h-[2px] bg-border" style={{ width: `${width}%` }} />)}
      </button>
      <div className="flex min-w-0 flex-col gap-0.5">
        <h3 className="m-0 text-sm font-semibold">{title}</h3>
        <span className={cn(quiet, 'break-all')}>{status}</span>
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-1.5">
      {cv && <>
        <Button variant="outline" size="sm" onClick={() => preview(cv)}>Preview</Button>
        <a className={linkButton({ variant: 'outline', size: 'sm' })} href={`https://drive.google.com/uc?export=download&id=${encodeURIComponent(cv.id)}`}>Download</a>
      </>}
      {children}
    </div>
  </li>;
}

function ResumePreview({ person, cv, open, close }: { person: Person; cv: FiledCv | null; open: boolean; close: () => void }) {
  if (!cv) return null;
  const view = cv.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(cv.id)}/view`;
  return <Sheet open={open} onOpenChange={value => {
    if (!value) close();
  }}>
    <SheetContent side="right" className="w-full gap-0 sm:max-w-[640px]">
      <SheetHeader className="flex-row flex-wrap items-center justify-between gap-2.5 border-b border-border pr-14">
        <div className="flex min-w-0 flex-col gap-0.5">
          <SheetTitle className="text-base">Resume · {person.full_name}</SheetTitle>
          <SheetDescription className="text-xs break-all">{cv.name}</SheetDescription>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <a className={linkButton({ variant: 'outline', size: 'sm' })} href={view} target="_blank" rel="noopener noreferrer">Open in new tab</a>
          <a className={linkButton({ variant: 'outline', size: 'sm' })} href={`https://drive.google.com/uc?export=download&id=${encodeURIComponent(cv.id)}`}>Download</a>
        </div>
      </SheetHeader>
      <div className="min-h-0 flex-1 bg-muted">
        {open && <iframe title={`CV of ${person.full_name}`} src={`https://drive.google.com/file/d/${encodeURIComponent(cv.id)}/preview`} className="size-full border-0" allow="autoplay" />}
      </div>
      <div className={cn('flex flex-wrap items-center justify-between gap-2.5 border-t border-border px-[18px] py-2.5', quiet)}>
        <span>Shown in Google Drive's viewer. You need access to the CV folder.</span>
        {person.linkedin_url && <a href={person.linkedin_url} target="_blank" rel="noopener noreferrer">Compare with LinkedIn profile ↗</a>}
      </div>
    </SheetContent>
  </Sheet>;
}

/** Adds the lines of `extra` that `current` does not have yet (case-insensitive). */
/** A degree or certification without its years: "MSc — Sorbonne — 2013–2015" → "msc — sorbonne". */
const withoutYears = (line: string) => parts(line).filter(part => !/^(19|20)\d{2}(\s*[–-]\s*(19|20)\d{2})?$/.test(part)).join(' — ').toLowerCase();
/**
 * Merges CV entries into stored lines matched without their years: an entry
 * already listed is replaced by the CV's version (e.g. "2015" → "2013–2015"),
 * a new one is appended. undefined when nothing changes.
 */
function mergeDated(current: string[], extra: string) {
  const next = [...current];
  for (const entry of lines(extra)) {
    const index = next.findIndex(line => withoutYears(line) === withoutYears(entry));
    if (index < 0) next.push(entry);
    else if (next[index] !== entry && parts(entry).length >= parts(next[index]).length) next[index] = entry;
  }
  return next.join('\n') === current.join('\n') ? undefined : next.join('\n');
}
function mergeLines(current: string[], extra: string, join: string) {
  const known = new Set(current.map(item => item.toLowerCase()));
  const added = (join === '\n' ? lines(extra) : listed(extra)).filter(item => !known.has(item.toLowerCase()) && known.add(item.toLowerCase()));
  return added.length ? [...current, ...added].join(join) : undefined;
}

/**
 * Reads the person's CV filed on Google Drive and proposes its experience,
 * education, certifications, languages and skills. Positions replace the
 * listed ones; the other sections only gain entries they do not have yet.
 */
function ResumeImport({ person, save, busy, getToken, sources }: {
  person: Person;
  save: SaveProfile;
  busy: boolean;
  getToken: () => Promise<string | null | undefined>;
  /** The filed resumes to read from, in display order. */
  sources: { id: string; title: string }[];
}) {
  const [sourceId, setSourceId] = useState('');
  const source = sources.find(item => item.id === sourceId) ?? sources[0];
  const hasCv = !!source;
  const [importing, setImporting] = useState(false);
  const [done, setDone] = useState<{ text: string; previous: Partial<Person> | null } | null>(null);
  const [error, setError] = useState('');
  // The CV takes a few seconds to read: merge into the record and save with
  // whatever is current when the answer arrives, not when the button was clicked.
  const latest = useRef({ person, save });
  latest.current = { person, save };
  async function importFromResume() {
    setImporting(true);
    setError('');
    setDone(null);
    try {
      const token = await getToken();
      if (!token) throw new Error('Your session expired. Sign in again.');
      const response = await fetch('/api/parse-candidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ profile: { kind: 'drive', personId: person.id, fileId: source?.id } }),
        signal: AbortSignal.timeout(115000)
      });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const failure = z.object({ error: z.string() }).safeParse(result);
        throw new Error(failure.success ? failure.data.error : `Resume extraction failed (${response.status}).`);
      }
      const found = z.object({ profile: parsedProfileSchema }).parse(result).profile;
      const current = latest.current.person;
      // Positions are replaced by the CV's; the other sections only gain what they lack.
      const changes: Partial<Person> = Object.fromEntries(Object.entries({
        summary: !current.summary.trim() && found.summary.trim() ? found.summary.trim() : undefined,
        experience: found.experience.length ? found.experience : undefined,
        degrees: mergeDated(credentialLines('degrees', current.degrees), educationLines(found.education)),
        certifications: mergeDated(credentialLines('certifications', current.certifications), certificationLines(found.certifications)),
        languages: mergeLines(credentialLines('languages', current.languages), languageLines(found.languages), '\n'),
        skills: mergeLines(listed(current.skills), found.skills.join(', '), ', '),
        headline: !current.headline && found.headline ? found.headline : undefined,
        linkedin_url: !current.linkedin_url && found.linkedinUrl ? found.linkedinUrl : undefined
      }).filter(([, value]) => value !== undefined));
      const added = (key: 'degrees' | 'certifications' | 'languages') => credentialLines(key, changes[key] ?? '').filter(line => !credentialLines(key, current[key]).includes(line)).length;
      const updated = [
        changes.summary && 'description',
        changes.experience && plural(found.experience.length, 'position'),
        changes.degrees && plural(added('degrees'), 'degree'),
        changes.certifications && plural(added('certifications'), 'certification'),
        changes.languages && plural(added('languages'), 'language'),
        changes.skills && plural(listed(changes.skills).length - listed(current.skills).length, 'skill')
      ].filter(Boolean);
      if (!Object.keys(changes).length) return setDone({ text: 'Resume read. The profile already has everything it contains.', previous: null });
      const previous = Object.fromEntries(Object.keys(changes).map(key => [key, current[key as keyof Person]])) as Partial<Person>;
      await latest.current.save(changes);
      setDone({ text: `Updated from the resume${updated.length ? `: ${updated.join(', ')}` : ''}.`, previous });
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setImporting(false);
    }
  }
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
      <span className={quiet}>Update the description, experience, education, certifications, languages and skills from the CV.</span>
      <div className="flex flex-wrap items-center gap-2">
        {sources.length > 1 && <NativeSelect size="sm" aria-label="Resume to import from" value={source?.id ?? ''} onChange={event => setSourceId(event.target.value)}>
          {sources.map(item => <NativeSelectOption key={item.id} value={item.id}>{item.title}</NativeSelectOption>)}
        </NativeSelect>}
        <Button variant="outline" size="sm" disabled={!hasCv || importing || busy} title={hasCv ? undefined : 'No CV filed on Google Drive'} onClick={() => void importFromResume()}>{importing ? 'Updating from the CV…' : 'Import from resume'}</Button>
      </div>
    </div>
    {error && <p role="alert" className="m-0 text-[13px] text-destructive">{error}</p>}
    {done && <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted px-4 py-3 text-sm">
      <span>{done.text}</span>
      <div className="flex gap-2">
        {done.previous && <Button size="sm" variant="outline" disabled={busy} onClick={() => {
          const previous = done.previous!;
          void latest.current.save(previous).then(() => setDone(null), failure => setError(errorMessage(failure)));
        }}>Undo</Button>}
        <Button size="sm" variant="ghost" onClick={() => setDone(null)}>Close</Button>
      </div>
    </div>}
  </>;
}

/** The profile / "About me" paragraph of the resume, editable in place. */
function ProfileDescription({ summary, save, busy }: { summary: string; save: (fields: { summary?: string }) => Promise<void>; busy: boolean }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(summary);
  const [error, setError] = useState('');
  return <section className={cn(card, 'flex flex-col gap-3 p-5')}>
    <CardHead title="Description" action={!editing && <Button type="button" variant="ghost" size="sm" onClick={() => {
      setValue(summary);
      setError('');
      setEditing(true);
    }}>{summary.trim() ? 'Edit' : '+ Add'}</Button>} />
    {editing ? <form className="flex flex-col gap-2" onSubmit={event => {
      event.preventDefault();
      setError('');
      void save({ summary: value.trim() }).then(() => setEditing(false), failure => setError(errorMessage(failure)));
    }}>
      <Textarea aria-label="Profile description" autoFocus rows={5} maxLength={5000} value={value} placeholder="The profile or “About me” paragraph of the resume" onChange={event => setValue(event.target.value)} onKeyDown={event => {
        if (event.key === 'Escape') setEditing(false);
      }} />
      {error && <p role="alert" className="m-0 text-[13px] text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
        <Button type="submit" size="sm" disabled={busy || value.trim() === summary.trim()}>Save</Button>
      </div>
    </form> : summary.trim() ? <p className="m-0 text-sm leading-relaxed whitespace-pre-line text-foreground/90">{summary}</p> : <p className={cn('m-0', quiet)}>No description yet. Import it from the resume or write one.</p>}
  </section>;
}

const blankPosition: ExperienceItem = { title: '', company: '', contract_type: '', start: '', end: '', location: '', summary: '', skills: [] };

function Experience({ items, save, busy }: {
  items: ExperienceItem[];
  save: (fields: { experience?: ExperienceItem[] }) => Promise<void>;
  busy: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const total = items.reduce((sum, item) => sum + months(item.start, item.end), 0);
  const shown = showAll ? items : items.slice(0, 3);
  return <section className={cn(card, 'flex flex-col gap-4 p-5')}>
    <CardHead title="Experience" action={<Button variant="outline" size="sm" onClick={() => setAdding(true)}>+ Add</Button>} />
    {adding && <PositionForm busy={busy} cancel={() => setAdding(false)} save={position => save({ experience: newestFirst([position, ...items]) }).then(() => setAdding(false))} />}
    {items.length ? <ol className="m-0 flex list-none flex-col p-0">
      {shown.map((item, index) => <li key={`${item.company}-${item.start}-${index}`} className="group/position flex gap-3.5 pb-[18px] last:pb-0">
        <div aria-hidden="true" className="flex flex-none flex-col items-center">
          <span className={cn('flex size-9 items-center justify-center rounded-lg text-xs font-semibold', !item.end ? 'bg-foreground text-background' : 'bg-muted text-foreground')}>{badge(item.company || item.title || '?')}</span>
          {index < shown.length - 1 && <span className="mt-1.5 w-px flex-1 bg-border" />}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-start justify-between gap-2">
            <span className="font-semibold">{item.title || 'Untitled position'}</span>
            <Button variant="ghost" size="xs" className="text-muted-foreground opacity-0 group-hover/position:opacity-100 focus-visible:opacity-100" aria-label={`Remove ${item.title || 'position'}`} disabled={busy} onClick={() => void save({ experience: items.filter(other => other !== item) }).catch(() => {})}>Remove</Button>
          </div>
          {(item.company || item.contract_type) && <span className="text-foreground/80">{[item.company, item.contract_type].filter(Boolean).join(' · ')}</span>}
          <span className={quiet}>{[item.start ? `${monthLabel(item.start)} – ${item.end ? monthLabel(item.end) : 'Present'}` : '', item.start ? duration(months(item.start, item.end)) : '', item.location].filter(Boolean).join(' · ')}</span>
          {item.summary && <span className="mt-1 text-[13px] text-foreground/80">{item.summary}</span>}
          {item.skills.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">
            {item.skills.map(skill => <span key={skill} className="rounded bg-muted px-2 py-0.5 text-xs">{skill}</span>)}
          </div>}
        </div>
      </li>)}
    </ol> : !adding && <p className={cn('m-0', quiet)}>No positions yet. Import them from the resume or add them by hand.</p>}
    {items.length > 0 && <span className={quiet}>
      {total ? `${duration(total)} of experience` : plural(items.length, 'position')}
      {items.length > 3 && <> · <Button variant="link" size="xs" className="h-auto px-0 text-[13px] text-foreground" onClick={() => setShowAll(value => !value)}>{showAll ? 'Show fewer' : `Show all ${items.length} positions`}</Button></>}
    </span>}
  </section>;
}

function PositionForm({ save, cancel, busy }: { save: (position: ExperienceItem) => Promise<void>; cancel: () => void; busy: boolean }) {
  const [position, setPosition] = useState<ExperienceItem>(blankPosition);
  const [skills, setSkills] = useState('');
  const [error, setError] = useState('');
  const set = (key: keyof ExperienceItem) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setPosition(value => ({ ...value, [key]: event.target.value }));
  const field = 'flex min-w-0 flex-col gap-1.5 text-[13px] font-medium';
  return <form className="grid gap-3 rounded-lg border border-border p-4 sm:grid-cols-2" onSubmit={event => {
    event.preventDefault();
    setError('');
    if (position.end && position.start && position.end < position.start) return setError('The end month is before the start month.');
    void save({ ...position, title: position.title.trim(), company: position.company.trim(), skills: listed(skills).slice(0, 12) }).catch(failure => setError(errorMessage(failure)));
  }}>
    <label className={field}>Title<Input required value={position.title} onChange={set('title')} /></label>
    <label className={field}>Company<Input value={position.company} onChange={set('company')} /></label>
    <label className={field}>Contract type<Input value={position.contract_type} onChange={set('contract_type')} placeholder="CDI, Freelance…" /></label>
    <label className={field}>Location<Input value={position.location} onChange={set('location')} /></label>
    <label className={field}>Start<Input type="month" required value={position.start} onChange={set('start')} /></label>
    <label className={field}>End<Input type="month" value={position.end} onChange={set('end')} /><span className="text-xs font-normal text-muted-foreground">Leave empty for a current position.</span></label>
    <label className={cn(field, 'sm:col-span-2')}>Key missions and outcomes<Textarea rows={2} value={position.summary} onChange={set('summary')} /></label>
    <label className={cn(field, 'sm:col-span-2')}>Skills used<Input value={skills} onChange={event => setSkills(event.target.value)} placeholder="Comma-separated" /></label>
    {error && <p role="alert" className="m-0 text-[13px] text-destructive sm:col-span-2">{error}</p>}
    <div className="flex gap-2 sm:col-span-2">
      <Button type="button" size="sm" variant="outline" onClick={cancel}>Cancel</Button>
      <Button type="submit" size="sm" disabled={busy}>Add position</Button>
    </div>
  </form>;
}

function SkillsLanguages({ person, experience, save, busy }: { person: Person; experience: ExperienceItem[]; save: (fields: { skills?: string; languages?: string }) => Promise<void>; busy: boolean }) {
  const [adding, setAdding] = useState<'' | 'skill' | 'language'>('');
  const skills = listed(person.skills);
  const known = new Set(skills.map(skill => skill.toLowerCase()));
  // Skills used in listed positions that the profile does not have yet.
  const suggested = [...new Set(experience.flatMap(item => item.skills))].filter(skill => !known.has(skill.toLowerCase())).slice(0, 10);
  const addSkill = (skill: string) => save({ skills: [...skills, skill].join(', ') });
  const languages = credentialLines('languages', person.languages);
  return <section className={cn(card, 'flex flex-col gap-4 p-5')}>
    <div className="flex flex-col gap-2">
      <CardHead title="Skills" action={<AddButton onClick={() => setAdding('skill')} />} />
      {adding === 'skill' && <InlineAdd label="New skill" placeholder="e.g. Kubernetes" busy={busy} onSave={addSkill} onCancel={() => setAdding('')} />}
      {groupSkills(skills, person.skill_families).map(group => <div key={group.key} className="flex flex-col gap-1.5">
        <span className="label-mono text-muted-foreground">{group.label}</span>
        <div className="flex flex-wrap gap-1.5">
          {group.skills.map(skill => <span key={skill} className="inline-flex min-h-8 items-center rounded-full bg-muted px-3 text-[13px]">{skill}</span>)}
        </div>
      </div>)}
      {suggested.length > 0 && <>
        <span className="text-xs text-muted-foreground">Suggested from experience · click to add to the profile</span>
        <div className="flex flex-wrap gap-1.5">
          {suggested.map(skill => <Pill key={skill} dashed disabled={busy} onClick={() => void addSkill(skill).catch(() => {})}>+ {skill}</Pill>)}
        </div>
      </>}
      {!skills.length && !suggested.length && adding !== 'skill' && <span className={quiet}>No skills recorded.</span>}
    </div>
    <div className="h-px bg-border" />
    <div className="flex flex-col gap-2">
      <CardHead level={3} title="Languages" action={<AddButton onClick={() => setAdding('language')} />} />
      {adding === 'language' && <CredentialAdd kind="languages" busy={busy} onSave={line => save({ languages: [...languages, line].join('\n') })} onCancel={() => setAdding('')} />}
      {languages.map(line => {
        const { language, level } = languageEntry(line);
        return <div key={line} className="flex justify-between gap-3 text-[13px]"><span>{language}</span><span className="text-muted-foreground">{level}</span></div>;
      })}
      {!languages.length && adding !== 'language' && <span className={quiet}>No languages recorded.</span>}
    </div>
  </section>;
}

function EducationCertifications({ person, save, busy }: { person: Person; save: (fields: { degrees?: string; certifications?: string }) => Promise<void>; busy: boolean }) {
  const [adding, setAdding] = useState<'' | 'degree' | 'certification'>('');
  const degrees = credentialLines('degrees', person.degrees);
  const certifications = credentialLines('certifications', person.certifications);
  return <section className={cn(card, 'flex flex-col gap-4 p-5')}>
    <div className="flex flex-col gap-3">
      <CardHead title="Education" action={<AddButton onClick={() => setAdding('degree')} />} />
      {adding === 'degree' && <CredentialAdd kind="degrees" busy={busy} onSave={line => save({ degrees: [...degrees, line].join('\n') })} onCancel={() => setAdding('')} />}
      {degrees.map(line => {
        const { degree, school, year } = educationEntry(line);
        return <div key={line} className="flex gap-3">
          <span aria-hidden="true" className="flex size-9 flex-none items-center justify-center rounded-lg bg-muted"><GraduationCap className="size-[18px]" /></span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="font-semibold">{degree}</span>
            {school && <span className="text-[13px] text-foreground/80">{school}</span>}
            {year && <span className={quiet}>{year}</span>}
          </div>
        </div>;
      })}
      {!degrees.length && adding !== 'degree' && <span className={quiet}>No degrees recorded.</span>}
    </div>
    <div className="h-px bg-border" />
    <div className="flex flex-col gap-2">
      <CardHead level={3} title="Certifications" action={<AddButton onClick={() => setAdding('certification')} />} />
      {adding === 'certification' && <CredentialAdd kind="certifications" busy={busy} onSave={line => save({ certifications: [...certifications, line].join('\n') })} onCancel={() => setAdding('')} />}
      {certifications.map(line => {
        const { name, issuer, year } = certificationEntry(line);
        return <div key={line} className="flex justify-between gap-3 text-[13px]"><span>{name}</span><span className="text-muted-foreground">{[issuer, year].filter(Boolean).join(' · ')}</span></div>;
      })}
      {!certifications.length && adding !== 'certification' && <span className={quiet}>No certifications recorded.</span>}
    </div>
  </section>;
}

function eventTitle(event: Event) {
  switch (event.kind) {
    case 'create_application': return 'Application opened';
    case 'move_application': return `Moved to ${label(event.next_state)}`;
    case 'dispose_application': return `Closed: ${label(event.next_state)}`;
    case 'reopen_application': return 'Application reopened';
    case 'assign_application_owner': return event.next_state ? `Owner set to ${event.next_state}` : 'Owner removed';
    case 'update_screening': return 'Screening updated';
    case 'add_note': return 'Note added';
    case 'schedule_interview': return 'Interview scheduled';
    case 'complete_interview': return 'Interview completed';
    case 'cancel_interview': return 'Interview cancelled';
    case 'create_offer': return 'Offer drafted';
    case 'approve_offer': return 'Offer approved';
    case 'cancel_offer': return 'Offer cancelled';
    case 'share_offer': return 'Offer shared';
    case 'respond_offer': return `Offer ${label(event.next_state || 'answered').toLowerCase()}`;
    case 'hire': return 'Hired';
    default: return label(event.kind);
  }
}

function Activity({ events }: { events: Event[] }) {
  const items = [...events].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return <section className={cn(card, 'flex flex-col gap-3.5 p-5')}>
    <h2 className={cardTitle}>Activity</h2>
    {items.length ? <ol className="m-0 flex list-none flex-col gap-3.5 p-0">
      {items.slice(0, 20).map(event => <li key={event.id} className="flex gap-3">
        <span aria-hidden="true" className="mt-1.5 size-2 flex-none rounded-full bg-foreground" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium">{eventTitle(event)}</span>
          <span className={quiet}>{event.actor_email} · {new Date(event.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</span>
          {event.rationale && <span className="text-[13px] whitespace-pre-line text-foreground/80">“{event.rationale}”</span>}
        </div>
      </li>)}
    </ol> : <p className={cn('m-0', quiet)}>No activity yet.</p>}
  </section>;
}
