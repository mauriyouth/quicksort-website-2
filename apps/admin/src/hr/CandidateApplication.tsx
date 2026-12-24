import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useSession } from '@clerk/react';
import { ArrowUpRight, GraduationCap, X } from 'lucide-react';
import { z } from 'zod';
import { db, errorMessage } from '@quicksort/hr-db';
import { Button, Input, NativeSelect, NativeSelectOption, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, Textarea } from '@quicksort-sas/ui';
import { cn } from 'cn';
import { formatDate, formatDateTime, t, tn, tNode } from '@quicksort/i18n';
import { MAX_INTAKE_PDF_BYTES, certificationEntry, certificationLines, credentialLines, educationEntry, educationLines, languageEntry, languageLines, parsedProfileSchema, type CredentialKind, type ExperienceItem } from '../candidate-intake';
import { linkButton } from '../ui';
import type { Application, ApplicationStage, Event, Person } from './domain';
import { Readiness, panelText, stages, teamOptions, type RecordContext } from './PersonWorkspace';
import { fileResume, findCvs, setCvLanguage, type CvLanguage, type FiledCv, type FiledCvs } from './recruitmentCv';
import { groupSkills } from './skillFamilies';
import { CREDENTIAL_FORMS, Dialog, Empty, Field, Form, SearchMultiField, date, initials, label, text } from './ui';

/**
 * Applications tab of a person record, built around the next action: one
 * application at a time, its pipeline, the stage decision, then the
 * application's interviews and later stages (`records`) and one timeline of
 * notes and activity. A compact candidate card and the resumes sit beside
 * it; the full CV is edited on the Profile tab.
 */

const card = 'rounded-xl border border-border bg-card text-card-foreground';
const cardTitle = 'm-0 text-base font-semibold';
const quiet = 'text-[13px] text-muted-foreground';
const SIGNALS = [t('Skills match the role'), t('Right seniority'), t('Relevant experience'), t('Location works'), t('Strong referral')];
const REASONS = [t('Skills gap'), t('Not senior enough'), t('Salary expectations'), t('Location / remote'), t('Culture or motivation'), t('Other||rejection reason')];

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

function months(start: string, end: string) {
  const [sy, sm] = start.split('-').map(Number);
  const now = new Date();
  const [ey, em] = end ? end.split('-').map(Number) : [now.getFullYear(), now.getMonth() + 1];
  if (!sy || !ey) return 0;
  return Math.max(0, (ey - sy) * 12 + ((em || 1) - (sm || 1)) + 1);
}
function duration(total: number) {
  const years = Math.floor(total / 12), rest = total % 12;
  return [years ? tn(years, '{count} yr', '{count} yrs') : '', rest ? tn(rest, '{count} mo', '{count} mos') : ''].filter(Boolean).join(' ') || t('< 1 mo');
}
function monthLabel(value: string) {
  const [y, m] = value.split('-').map(Number);
  if (!y) return '';
  return m ? formatDate(new Date(y, m - 1, 1), { month: 'short', year: 'numeric' }) : String(y);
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
function AddButton({ onClick, children = t('+ Add') }: { onClick: () => void; children?: ReactNode }) {
  return <Button type="button" variant="ghost" size="sm" onClick={onClick}>{children}</Button>;
}
/** Adds one credential (degree, certification, language) with one input per field. */
function CredentialAdd({ kind, onSave, onCancel, busy }: { kind: CredentialKind; onSave: (line: string) => Promise<void>; onCancel: () => void; busy: boolean }) {
  const form = CREDENTIAL_FORMS[kind];
  const [entry, setEntry] = useState<Record<string, string>>(() => Object.fromEntries(form.fields.map(field => [field.key, ''])));
  const [first, ...rest] = form.fields;
  const ready = !!entry[first.key].trim();
  const input = (field: typeof first, className?: string, autoFocus = false) => <Input key={field.key} aria-label={field.label} autoFocus={autoFocus} className={cn(field.year ? 'num w-28 flex-none' : className)} inputMode={field.year ? 'numeric' : undefined} value={entry[field.key]} placeholder={field.placeholder} onChange={event => setEntry(current => ({ ...current, [field.key]: event.target.value }))} />;
  return <form className="flex flex-col gap-2" aria-label={t('New entry: {item}', { item: form.noun.toLowerCase() })} onSubmit={event => {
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
      <Button type="button" size="sm" variant="outline" onClick={onCancel}>{t('Cancel')}</Button>
      <Button type="submit" size="sm" disabled={busy || !ready}>{t('Add')}</Button>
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
    <Button type="button" size="sm" variant="outline" onClick={onCancel}>{t('Cancel')}</Button>
    <Button type="submit" size="sm" disabled={busy || !value.trim()}>{t('Add')}</Button>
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

export function CandidateApplication({ person, context, initialId, records, onOpenProfile }: {
  person: Person;
  context: RecordContext;
  initialId?: string | null;
  records: (application: Application) => ReactNode;
  /** Opens the Profile tab, where the full CV (experience, skills, credentials) is edited. */
  onOpenProfile?: () => void;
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
    <Empty>{t('No application yet. Add this person to a hiring need from Recruiting → Talent pool.')}</Empty>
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
      text: t('Moved to {stage}', { stage: label(to) }),
      undo: () => run({ kind: 'move_application', application_id: current.id, expected_version: latest().version, to_stage: from, rationale: `Undo of the move to ${label(to)}` }, t('Moved back to {stage}.', { stage: label(from) }))
    });
  };
  const closed = (status: string) => setDone({
    text: t('Application closed · {status}', { status: label(status) }),
    undo: () => run({ kind: 'reopen_application', application_id: current.id, expected_version: latest().version, rationale: 'Undo of the disposition' }, t('Application reopened.'))
  });
  const age = daysSince(current.stage_entered_at);

  const save: SaveProfile = fields => run({ kind: 'update_person', person_id: person.id, expected_version: person.version, full_name: person.full_name, ...fields }, '').then(() => undefined);

  return <div className="flex min-w-0 flex-col gap-5">
    <section aria-label={t('Application')} className={cn(card, 'flex flex-col gap-4 p-5')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            {applications.length > 1 ? <>
              <label htmlFor={`application-${person.id}`} className="sr-only">{t('Application')}</label>
              <NativeSelect id={`application-${person.id}`} className="min-w-0 font-semibold" value={current.id} onChange={event => setSelected(event.target.value)}>
                {applications.map(application => <NativeSelectOption value={application.id} key={application.id}>
                  {workspace.opportunities.find(item => item.id === application.opportunity_id)?.title ?? t('Hiring need')} · {date(application.created_at)}
                </NativeSelectOption>)}
              </NativeSelect>
            </> : <h2 className="m-0 font-heading text-lg leading-tight font-medium tracking-[-0.02em]">{opportunity?.title ?? t('Hiring need')}</h2>}
            <StatusTag status={current.status} />
          </div>
          <div className={cn('flex flex-wrap items-center gap-x-1.5 gap-y-1', quiet)}>
            <span>{t('Opened {date}', { date: date(current.created_at) })}</span>
            {active && <span>· {tn(age, '{count} day in current stage', '{count} days in current stage')}</span>}
            <span>·</span>
            <OwnerControl application={current} context={context} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {person.email && <a className={linkButton({ variant: 'ghost', size: 'sm' })} href={`mailto:${person.email}`}>{t('Email')}</a>}
          {active && <Button variant="outline" size="sm" onClick={() => setScheduling(true)}>{t('Schedule interview')}</Button>}
        </div>
      </div>
      <ol aria-label={t('Pipeline stages')} className="m-0 grid list-none grid-cols-[repeat(8,minmax(84px,1fr))] gap-1.5 overflow-x-auto p-0">
        {stages.map((stage, index) => {
          const isDone = index < stageIndex || current.status === 'hired';
          const isCurrent = index === stageIndex && current.status !== 'hired';
          const isTarget = active && index === stages.indexOf(moveTarget as ApplicationStage) && index > stageIndex;
          const pickable = active && index > stageIndex;
          const tag = isDone ? t('Done') : isCurrent ? active ? t('Current') : t('Closed') : isTarget ? t('Moving to') : t('Step {number}', { number: index + 1 });
          return <li key={stage} className="min-w-0">
            <button type="button" aria-disabled={!pickable || undefined} aria-current={isCurrent ? 'step' : undefined} title={pickable ? t('Move to {stage}', { stage: label(stage) }) : undefined} onClick={() => {
              if (pickable) setTarget(stage);
            }} className={cn('flex w-full flex-col gap-2 rounded-md px-1 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring', pickable ? 'cursor-pointer hover:bg-muted' : 'cursor-default')}>
              <span aria-hidden="true" className={cn('block h-1 rounded-sm', isDone ? 'bg-foreground/70' : isCurrent ? active ? 'bg-pivot' : 'bg-destructive' : isTarget ? 'bg-[repeating-linear-gradient(90deg,var(--foreground)_0_6px,transparent_6px_10px)]' : 'bg-border')} />
              <span className={cn('text-xs leading-tight', isCurrent ? 'font-semibold text-foreground' : isTarget ? 'font-medium text-foreground' : 'text-muted-foreground')}>{label(stage)}</span>
              <span className="sr-only">{tag}</span>
            </button>
          </li>;
        })}
      </ol>
    </section>

    {done && <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-foreground px-4 py-3.5 text-background">
      <span>{done.text}</span>
      <div className="flex gap-2">
        <Button size="sm" variant="ghost" className="border border-background/40 text-background hover:bg-background/10 hover:text-background" disabled={busy} onClick={() => void done.undo().then(() => setDone(null), () => {})}>{t('Undo')}</Button>
        <Button size="icon-sm" variant="ghost" aria-label={t('Dismiss||hr toast')} className="text-background hover:bg-background/10 hover:text-background" onClick={() => setDone(null)}><X aria-hidden="true" /></Button>
      </div>
    </div>}

    <div className="grid items-start gap-5 @min-[46rem]:grid-cols-[minmax(0,1fr)_minmax(17rem,20rem)]">
      <div className="flex min-w-0 flex-col gap-5">
        {active
          ? <DecisionPanel key={current.id} application={current} context={context} target={moveTarget} setTarget={setTarget} onAdvanced={advanced} onClosed={closed} />
          : <ClosedPanel application={current} context={context} onReopened={() => setDone(null)} />}
        {records(current)}
        <Timeline person={person} application={current} context={context} />
      </div>
      <aside aria-label={t('Candidate')} className="flex min-w-0 flex-col gap-5">
        <Snapshot person={person} application={current} onOpenProfile={onOpenProfile} />
        <Resumes person={person} save={save} busy={busy} />
      </aside>
    </div>

    {scheduling && <Dialog title={t('Schedule an interview · {name}', { name: person.full_name })} close={() => setScheduling(false)}>
      <Form run={async (input, success) => {
        const result = await run(input, success);
        setScheduling(false);
        return result;
      }} busy={busy} button={t('Schedule interview')} success={t('Interview recorded. Send the calendar invitation manually.')} submit={data => ({
        kind: 'schedule_interview',
        application_id: current.id,
        interview_kind: text(data, 'interview_kind') as 'hr' | 'technical' | 'client',
        scheduled_at: new Date(text(data, 'scheduled_at')).toISOString(),
        panel: panelText(context.workspace, data),
        location: text(data, 'location')
      })}>
        <Field name="interview_kind" label={t("Interview type")} options={['hr', 'technical', 'client'].map(value => ({ value, label: label(value) }))} required />
        <Field name="scheduled_at" label={t("Date and time")} type="datetime-local" required />
        <SearchMultiField name="panel" label={t("Interview panel")} options={teamOptions(context.workspace)} placeholder={t("Search the Quicksort team…")} empty={t("No interviewer added yet.")} hint={t("Search and add one or several team members.")} />
        <Field name="location" label={t("Meeting link or location")} />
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
    {t('Owner:')}
    <Button variant="link" size="xs" className="h-auto px-0 text-[13px] text-foreground" onClick={() => {
      setValue(application.owner_email || actorEmail);
      setEditing(true);
    }}>{application.owner_email || t('Assign')}</Button>
  </span>;
  return <form className="inline-flex flex-wrap items-center gap-1.5" onSubmit={event => {
    event.preventDefault();
    void run({ kind: 'assign_application_owner', application_id: application.id, expected_version: application.version, owner_email: value.trim() }, '').then(() => setEditing(false), () => {});
  }}>
    <label htmlFor={`owner-${application.id}`}>{t('Owner:')}</label>
    <Input id={`owner-${application.id}`} type="email" autoFocus className="h-8 w-60" value={value} onChange={event => setValue(event.target.value)} onKeyDown={event => {
      if (event.key === 'Escape') setEditing(false);
    }} />
    <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>{t('Cancel')}</Button>
    <Button type="submit" size="sm" disabled={busy}>{t('Save')}</Button>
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
  const [choosing, setChoosing] = useState(false);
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
  const heading = (eyebrow: string, title: string) => <div className="flex flex-col gap-1">
    <span className="label-mono text-muted-foreground">{eyebrow}</span>
    <h2 className="m-0 font-heading text-xl leading-tight font-medium tracking-[-0.02em]">{title}</h2>
  </div>;
  return <section aria-label={t('Stage decision')} className={cn(card, 'flex flex-col gap-5 p-5')}>
    {mode === 'advance' && (targets.length ? <>
      {heading(t('Next step'), target ? t('Move to {stage}', { stage: label(target) }) : t('Choose the next stage'))}
      {choosing && <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('Move to||hr stage')}>
        {targets.map((stage, index) => <Pill key={stage} selected={stage === target} onClick={() => {
          setTarget(stage);
          setChoosing(false);
        }}>{label(stage)}{index === 0 ? `  ·  ${t('next')}` : ''}</Pill>)}
      </div>}
      {target && <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-muted/30 p-4">
        <span className="text-[13px] font-semibold">{t('Required for {stage}', { stage: label(target) })}</span>
        <Readiness key={`${target}-${workspace.events.length}`} applicationId={application.id} stage={target} onLoaded={onLoaded} />
      </div>}
      <div className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold">{t('What supports this move?')}</span>
        <div className="flex flex-wrap gap-1.5">
          {SIGNALS.map(signal => <Pill key={signal} selected={signals.includes(signal)} onClick={() => setSignals(list => list.includes(signal) ? list.filter(item => item !== signal) : [...list, signal])}>{signal}</Pill>)}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`advance-${application.id}`} className="text-[13px] font-semibold">{t('Comment')} <span className="text-destructive">*</span> <span className="font-normal text-muted-foreground">· {t('Internal. Saved to the candidate record, never shared with them.')}</span></label>
        <Textarea id={`advance-${application.id}`} rows={3} className="resize-y" value={comment} onChange={event => setComment(event.target.value)} placeholder={t('Factual evidence for the move, e.g. what you saw in the CV or call.')} />
      </div>
      {error && <p role="alert" className="m-0 text-[13px] text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Button disabled={!canAdvance} onClick={() => {
            if (!target) return;
            const to = target, from = application.stage;
            const rationale = [signals.join(' · '), comment.trim()].filter(Boolean).join(' — ');
            void submit(() => run({ kind: 'move_application', application_id: application.id, expected_version: application.version, to_stage: to, rationale }, ''), () => {
              setSignals([]);
              setComment('');
              onAdvanced(from, to);
            });
          }}>{saving ? t('Recording…') : t('Move to {stage} →', { stage: target ? label(target) : '…' })}</Button>
          {targets.length > 1 && <Button variant="outline" aria-expanded={choosing} onClick={() => setChoosing(value => !value)}>{t('Other stage…')}</Button>}
        </div>
        <Button variant="ghost" className="text-muted-foreground" onClick={() => setMode('reject')}>{t('Reject or close')}</Button>
      </div>
    </> : <>
      {heading(t('Last stage'), t('Ready to hire'))}
      <p className={cn('m-0', quiet)}>{t('This application is at the last stage. Hire the candidate from the section below once the contract is signed.')}</p>
      <Button variant="ghost" className="self-start text-muted-foreground" onClick={() => setMode('reject')}>{t('Reject or close')}</Button>
    </>)}

    {mode === 'reject' && <>
      {heading(t('Close application'), t('Reject or close'))}
      <div className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold">{t('Disposition')}</span>
        <div className="flex flex-wrap gap-1.5">
          {(['rejected', 'withdrawn'] as const).map(value => <Pill key={value} selected={disposition === value} onClick={() => setDisposition(value)}>{label(value)}</Pill>)}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold">{t('Reason')} <span className="text-destructive">*</span></span>
        <div className="flex flex-wrap gap-1.5">
          {REASONS.map(value => <Pill key={value} danger selected={reason === value} onClick={() => setReason(current => current === value ? '' : value)}>{value}</Pill>)}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`reject-${application.id}`} className="text-[13px] font-semibold">{t('Details')}</label>
        <Textarea id={`reject-${application.id}`} rows={3} className="resize-y" value={details} onChange={event => setDetails(event.target.value)} placeholder={t('Pick a reason above or describe it here.')} />
        <span className="text-xs text-muted-foreground">{t('History is kept. The application can be reopened later.')}</span>
      </div>
      {error && <p role="alert" className="m-0 text-[13px] text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="destructive" disabled={!canClose} onClick={() => {
          const status = disposition;
          void submit(() => run({ kind: 'dispose_application', application_id: application.id, expected_version: application.version, status, reason: [reason, details.trim()].filter(Boolean).join(' — ') }, ''), () => onClosed(status));
        }}>{saving ? t('Recording…') : t('Record disposition')}</Button>
        <Button variant="ghost" onClick={() => setMode('advance')}>{t('Back')}</Button>
      </div>
    </>}
  </section>;
}

function ClosedPanel({ application, context, onReopened }: { application: Application; context: RecordContext; onReopened: () => void }) {
  const { run, busy } = context;
  const [error, setError] = useState('');
  const reopenable = application.status === 'rejected' || application.status === 'withdrawn';
  return <section aria-label={t('Stage decision')} className={cn(card, 'flex flex-col gap-3 p-5')}>
    <h2 className={cardTitle}>{application.status === 'hired' ? t('Hired') : t('Closed · {status}', { status: label(application.status) })}</h2>
    {application.reason && <p className="m-0 text-sm">{application.reason}</p>}
    <span className={quiet}>{t('Last stage: {stage} · updated {date}', { stage: label(application.stage), date: date(application.updated_at) })}</span>
    {reopenable && <Button variant="outline" disabled={busy} onClick={() => {
      setError('');
      void run({ kind: 'reopen_application', application_id: application.id, expected_version: application.version }, t('Application reopened.')).then(onReopened, failure => setError(errorMessage(failure)));
    }}>{t('Reopen application')}</Button>}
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
      <h2 className={cardTitle}>{t('At a glance')}</h2>
      <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
        <Glance term={t('Current title')}>{now ? `${now.title}${now.company ? ` · ${now.company}` : ''}` : person.headline || '—'}</Glance>
        <Glance term={t('Hiring need')}>{opportunity?.title ?? '—'}</Glance>
        <Glance term={t('Location||hr')}>{person.location || '—'}</Glance>
        <Glance term={t('Applied via')}>{application ? <>
          {person.linkedin_url && application.source === 'linkedin' ? <a href={person.linkedin_url} target="_blank" rel="noopener noreferrer">LinkedIn</a> : label(application.source)}
          {application.referrer && ` (${application.referrer})`} · {date(application.created_at)}
        </> : label(person.source || 'other')}</Glance>
        {person.linkedin_url && <Glance term="LinkedIn"><a className="inline-flex items-center gap-1 font-medium" href={person.linkedin_url} target="_blank" rel="noopener noreferrer">{t('LinkedIn profile')} <ArrowUpRight className="size-3" aria-hidden="true" /></a></Glance>}
      </dl>
    </section>
    <ProfileDescription summary={person.summary} save={save} busy={busy} />
    <Experience items={experience} save={save} busy={busy} />
    <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(280px,1fr))]">
      <SkillsLanguages person={person} experience={experience} save={save} busy={busy} />
      <EducationCertifications person={person} save={save} busy={busy} />
    </div>
    <Notes person={person} application={application} context={context} />
    {application && <Activity events={workspace.events.filter(event => event.application_id === application.id && event.kind !== 'add_note')} />}
  </>;
}

/**
 * The candidate in one card beside the decision: current role, experience,
 * education, languages, source and top skills. The full CV is on the Profile tab.
 */
function Snapshot({ person, application, onOpenProfile }: { person: Person; application: Application; onOpenProfile?: () => void }) {
  const experience = newestFirst(person.experience);
  const now = experience.find(item => !item.end);
  const total = experience.reduce((sum, item) => sum + months(item.start, item.end), 0);
  const degree = credentialLines('degrees', person.degrees)[0];
  const school = degree ? educationEntry(degree) : null;
  const languages = credentialLines('languages', person.languages).map(line => languageEntry(line).language).filter(Boolean);
  const skills = listed(person.skills);
  const rows: [string, ReactNode][] = [
    [t('Current title'), now ? `${now.title}${now.company ? ` · ${now.company}` : ''}` : person.headline || '—'],
    [t('Location||hr'), person.location || '—'],
    [t('Experience'), total ? duration(total) : '—'],
    [t('Education'), school ? [school.degree, school.school].filter(Boolean).join(' · ') : '—'],
    [t('Languages'), languages.length ? languages.join(', ') : '—'],
    [t('Applied via'), <>
      {person.linkedin_url && application.source === 'linkedin' ? <a href={person.linkedin_url} target="_blank" rel="noopener noreferrer">LinkedIn</a> : label(application.source)}
      {application.referrer && ` (${application.referrer})`} · {date(application.created_at)}
    </>]
  ];
  return <section className={cn(card, 'flex flex-col gap-4 p-5')}>
    <CardHead title={t('At a glance')} action={onOpenProfile && <Button variant="link" size="xs" className="h-auto px-0 text-[13px] text-foreground" onClick={onOpenProfile}>{t('Full profile →')}</Button>} />
    <dl className="m-0 grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-[13px]">
      {rows.map(([term, value]) => <div key={term} className="contents">
        <dt className="text-muted-foreground">{term}</dt>
        <dd className="m-0 break-words">{value}</dd>
      </div>)}
    </dl>
    {skills.length > 0 && <div className="flex flex-wrap gap-1.5">
      {skills.slice(0, 8).map(skill => <span key={skill} className="inline-flex min-h-7 items-center rounded-full bg-muted px-2.5 text-xs">{skill}</span>)}
      {skills.length > 8 && (onOpenProfile
        ? <Button variant="link" size="xs" className="h-7 px-1.5 text-xs text-muted-foreground" onClick={onOpenProfile}>{t('+{count} more', { count: skills.length - 8 })}</Button>
        : <span className="inline-flex min-h-7 items-center px-1.5 text-xs text-muted-foreground">{t('+{count} more', { count: skills.length - 8 })}</span>)}
    </div>}
  </section>;
}

/** Notes on the person and the application's stage movements, newest first, in one list. */
function Timeline({ person, application, context: { workspace, run, busy } }: { person: Person; application: Application; context: RecordContext }) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);
  const items = workspace.events
    .filter(event => event.kind === 'add_note' ? event.person_id === person.id : event.application_id === application.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const shown = showAll ? items : items.slice(0, 8);
  const add = () => {
    const rationale = draft.trim();
    if (!rationale) return;
    setError('');
    void run({ kind: 'add_note', person_id: person.id, application_id: application.id, rationale }, t('Note saved.')).then(() => setDraft(''), failure => setError(errorMessage(failure)));
  };
  return <section className={cn(card, 'flex flex-col gap-4 p-5')}>
    <CardHead title={t('Notes and activity')} />
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-2">
        <Textarea aria-label={t('Add a note')} rows={1} className="min-h-10 flex-1 resize-y" value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) add();
        }} placeholder={t('Add a note about this candidate…')} />
        <Button variant="outline" disabled={busy || !draft.trim()} onClick={add}>{t('Add note')}</Button>
      </div>
      {error && <p role="alert" className="m-0 text-[13px] text-destructive">{error}</p>}
    </div>
    {items.length ? <ol className="m-0 flex list-none flex-col divide-y divide-border p-0">
      {shown.map(event => {
        const note = event.kind === 'add_note';
        return <li key={event.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
          <span aria-hidden="true" className={cn('mt-1.5 size-2 flex-none rounded-full', note ? 'bg-foreground' : 'bg-foreground/30')} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className={note ? quiet : 'text-sm'}>{note ? t('Note by {author}', { author: event.actor_email }) : eventTitle(event)}</span>
            {note
              ? <p className="m-0 rounded-lg bg-muted/50 px-3.5 py-3 text-sm whitespace-pre-line">{event.rationale}</p>
              : event.rationale && <span className="text-[13px] whitespace-pre-line text-muted-foreground">“{event.rationale}”</span>}
            {!note && <span className="text-xs text-muted-foreground">{event.actor_email}</span>}
          </div>
          <time dateTime={event.created_at} className="flex-none text-xs text-muted-foreground">{formatDateTime(event.created_at, { dateStyle: 'medium', timeStyle: 'short' })}</time>
        </li>;
      })}
    </ol> : <p className={cn('m-0', quiet)}>{t('No notes or activity yet.')}</p>}
    {items.length > 8 && <Button variant="link" size="xs" className="h-auto self-start px-0 text-[13px] text-foreground" onClick={() => setShowAll(value => !value)}>{showAll ? t('Show fewer') : t('Show all {count}', { count: items.length })}</Button>}
  </section>;
}

function Glance({ term, children }: { term: string; children: ReactNode }) {
  return <div className="min-w-0">
    <dt className="text-xs text-muted-foreground">{term}</dt>
    <dd className="m-0 mt-1 break-words">{children}</dd>
  </div>;
}

const RESUME_LANGUAGES: { key: CvLanguage; title: string }[] = [{ key: 'en', title: t('English') }, { key: 'fr', title: t('French') }];
const uploadedOn = (cv: FiledCv) => cv.createdTime || cv.modifiedTime ? ` · ${t('uploaded {date}', { date: date(cv.createdTime || cv.modifiedTime || '') })}` : '';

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
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) return setError(t('Upload the resume as a PDF.'));
    if (file.size > MAX_INTAKE_PDF_BYTES) return setError(t('The PDF is larger than 10 MB.'));
    setWorking(language);
    setError('');
    // Through the candidate-documents bucket, as in Add person: the API reads it back and files it on Drive.
    const path = `${userId}/${crypto.randomUUID()}.pdf`;
    try {
      if (!userId) throw new Error(t('Your session expired. Sign in again.'));
      const uploaded = await db().storage.from('candidate-documents').upload(path, file, { upsert: false, contentType: 'application/pdf' });
      if (uploaded.error) throw new Error(t('The PDF could not be uploaded. Please try again.'));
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
    ...RESUME_LANGUAGES.flatMap(item => cvs[item.key] ? [{ id: cvs[item.key]!.id, title: t('{language} resume', { language: item.title }) }] : []),
    ...(cvs.other ? [{ id: cvs.other.id, title: t('Unlabelled resume') }] : [])
  ] : [];
  return <section className={cn(card, 'flex flex-col gap-3 px-5 py-4')} aria-label={t('Resumes')}>
    <div className="flex flex-col gap-0.5">
      <h2 className={cardTitle}>{t('Resumes')}</h2>

    </div>
    <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) void upload(file, uploadFor.current);
    }} />
    <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
      {RESUME_LANGUAGES.map(item => {
        const cv = cvs?.[item.key];
        return <ResumeRow key={item.key} title={item.title} cv={cv} status={cvs === undefined ? t('Looking on Google Drive…') : cv ? `${cv.name}${uploadedOn(cv)}` : t('Not filed yet')} preview={setPreviewing}>
          <Button variant={cv ? 'ghost' : 'outline'} size="sm" disabled={!!working || cvs === undefined} onClick={() => pick(item.key)}>
            {working === item.key ? t('Uploading…') : cv ? t('Replace') : t('Upload PDF')}
          </Button>
        </ResumeRow>;
      })}
      {cvs?.other && <ResumeRow title={t('Language not set')} cv={cvs.other} status={`${cvs.other.name}${uploadedOn(cvs.other)}`} preview={setPreviewing}>
        {RESUME_LANGUAGES.map(item => <Button key={item.key} variant="ghost" size="sm" disabled={!!working} onClick={() => void markLanguage(cvs.other!, item.key)}>
          {working === `label-${item.key}` ? t('Saving…') : t('Mark {language}', { language: item.title })}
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
      <button type="button" disabled={!cv} onClick={() => cv && preview(cv)} aria-label={t('Preview the {language} resume', { language: title })} className="flex h-12 w-9 flex-none flex-col gap-[3px] rounded border border-border bg-background px-[5px] py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring enabled:cursor-pointer disabled:opacity-40">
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
        <Button variant="outline" size="sm" onClick={() => preview(cv)}>{t('Preview')}</Button>
        <a className={linkButton({ variant: 'outline', size: 'sm' })} href={`https://drive.google.com/uc?export=download&id=${encodeURIComponent(cv.id)}`}>{t('Download')}</a>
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
          <SheetTitle className="text-base">{t('Resume · {name}', { name: person.full_name })}</SheetTitle>
          <SheetDescription className="text-xs break-all">{cv.name}</SheetDescription>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <a className={linkButton({ variant: 'outline', size: 'sm' })} href={view} target="_blank" rel="noopener noreferrer">{t('Open in new tab')}</a>
          <a className={linkButton({ variant: 'outline', size: 'sm' })} href={`https://drive.google.com/uc?export=download&id=${encodeURIComponent(cv.id)}`}>{t('Download')}</a>
        </div>
      </SheetHeader>
      <div className="min-h-0 flex-1 bg-muted">
        {open && <iframe title={t('CV of {name}', { name: person.full_name })} src={`https://drive.google.com/file/d/${encodeURIComponent(cv.id)}/preview`} className="size-full border-0" allow="autoplay" />}
      </div>
      <div className={cn('flex flex-wrap items-center justify-between gap-2.5 border-t border-border px-[18px] py-2.5', quiet)}>
        <span>{t("Shown in Google Drive's viewer. You need access to the CV folder.")}</span>
        {person.linkedin_url && <a href={person.linkedin_url} target="_blank" rel="noopener noreferrer">{t('Compare with LinkedIn profile ↗')}</a>}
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
      if (!token) throw new Error(t('Your session expired. Sign in again.'));
      const response = await fetch('/api/parse-candidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ profile: { kind: 'drive', personId: person.id, fileId: source?.id } }),
        signal: AbortSignal.timeout(115000)
      });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const failure = z.object({ error: z.string() }).safeParse(result);
        throw new Error(failure.success ? failure.data.error : t('Resume extraction failed ({status}).', { status: response.status }));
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
        changes.summary && t('description'),
        changes.experience && tn(found.experience.length, '{count} position', '{count} positions'),
        changes.degrees && tn(added('degrees'), '{count} degree', '{count} degrees'),
        changes.certifications && tn(added('certifications'), '{count} certification', '{count} certifications'),
        changes.languages && tn(added('languages'), '{count} language', '{count} languages'),
        changes.skills && tn(listed(changes.skills).length - listed(current.skills).length, '{count} skill', '{count} skills')
      ].filter(Boolean);
      if (!Object.keys(changes).length) return setDone({ text: t('Resume read. The profile already has everything it contains.'), previous: null });
      const previous = Object.fromEntries(Object.keys(changes).map(key => [key, current[key as keyof Person]])) as Partial<Person>;
      await latest.current.save(changes);
      setDone({ text: updated.length ? t('Updated from the resume: {changes}.', { changes: updated.join(', ') }) : t('Updated from the resume.'), previous });
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setImporting(false);
    }
  }
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
      <span className={quiet}>{t('Update the description, experience, education, certifications, languages and skills from the CV.')}</span>
      <div className="flex flex-wrap items-center gap-2">
        {sources.length > 1 && <NativeSelect size="sm" aria-label={t('Resume to import from')} value={source?.id ?? ''} onChange={event => setSourceId(event.target.value)}>
          {sources.map(item => <NativeSelectOption key={item.id} value={item.id}>{item.title}</NativeSelectOption>)}
        </NativeSelect>}
        <Button variant="outline" size="sm" disabled={!hasCv || importing || busy} title={hasCv ? undefined : t('No CV filed on Google Drive')} onClick={() => void importFromResume()}>{importing ? t('Updating from the CV…') : t('Import from resume')}</Button>
      </div>
    </div>
    {error && <p role="alert" className="m-0 text-[13px] text-destructive">{error}</p>}
    {done && <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted px-4 py-3 text-sm">
      <span>{done.text}</span>
      <div className="flex gap-2">
        {done.previous && <Button size="sm" variant="outline" disabled={busy} onClick={() => {
          const previous = done.previous!;
          void latest.current.save(previous).then(() => setDone(null), failure => setError(errorMessage(failure)));
        }}>{t('Undo')}</Button>}
        <Button size="sm" variant="ghost" onClick={() => setDone(null)}>{t('Close')}</Button>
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
    <CardHead title={t('Description')} action={!editing && <Button type="button" variant="ghost" size="sm" onClick={() => {
      setValue(summary);
      setError('');
      setEditing(true);
    }}>{summary.trim() ? t('Edit') : t('+ Add')}</Button>} />
    {editing ? <form className="flex flex-col gap-2" onSubmit={event => {
      event.preventDefault();
      setError('');
      void save({ summary: value.trim() }).then(() => setEditing(false), failure => setError(errorMessage(failure)));
    }}>
      <Textarea aria-label={t('Profile description')} autoFocus rows={5} maxLength={5000} value={value} placeholder={t('The profile or “About me” paragraph of the resume')} onChange={event => setValue(event.target.value)} onKeyDown={event => {
        if (event.key === 'Escape') setEditing(false);
      }} />
      {error && <p role="alert" className="m-0 text-[13px] text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>{t('Cancel')}</Button>
        <Button type="submit" size="sm" disabled={busy || value.trim() === summary.trim()}>{t('Save')}</Button>
      </div>
    </form> : summary.trim() ? <p className="m-0 text-sm leading-relaxed whitespace-pre-line text-foreground/90">{summary}</p> : <p className={cn('m-0', quiet)}>{t('No description yet. Import it from the resume or write one.')}</p>}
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
    <CardHead title={t('Experience')} action={<Button variant="outline" size="sm" onClick={() => setAdding(true)}>{t('+ Add')}</Button>} />
    {adding && <PositionForm busy={busy} cancel={() => setAdding(false)} save={position => save({ experience: newestFirst([position, ...items]) }).then(() => setAdding(false))} />}
    {items.length ? <ol className="m-0 flex list-none flex-col p-0">
      {shown.map((item, index) => <li key={`${item.company}-${item.start}-${index}`} className="group/position flex gap-3.5 pb-[18px] last:pb-0">
        <div aria-hidden="true" className="flex flex-none flex-col items-center">
          <span className={cn('flex size-9 items-center justify-center rounded-lg text-xs font-semibold', !item.end ? 'bg-foreground text-background' : 'bg-muted text-foreground')}>{badge(item.company || item.title || '?')}</span>
          {index < shown.length - 1 && <span className="mt-1.5 w-px flex-1 bg-border" />}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-start justify-between gap-2">
            <span className="font-semibold">{item.title || t('Untitled position')}</span>
            <Button variant="ghost" size="xs" className="text-muted-foreground opacity-0 group-hover/position:opacity-100 focus-visible:opacity-100" aria-label={t('Remove {name}', { name: item.title || t('position') })} disabled={busy} onClick={() => void save({ experience: items.filter(other => other !== item) }).catch(() => {})}>{t('Remove')}</Button>
          </div>
          {(item.company || item.contract_type) && <span className="text-foreground/80">{[item.company, item.contract_type].filter(Boolean).join(' · ')}</span>}
          <span className={quiet}>{[item.start ? `${monthLabel(item.start)} – ${item.end ? monthLabel(item.end) : t('Present')}` : '', item.start ? duration(months(item.start, item.end)) : '', item.location].filter(Boolean).join(' · ')}</span>
          {item.summary && <span className="mt-1 text-[13px] text-foreground/80">{item.summary}</span>}
          {item.skills.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">
            {item.skills.map(skill => <span key={skill} className="rounded bg-muted px-2 py-0.5 text-xs">{skill}</span>)}
          </div>}
        </div>
      </li>)}
    </ol> : !adding && <p className={cn('m-0', quiet)}>{t('No positions yet. Import them from the resume or add them by hand.')}</p>}
    {items.length > 0 && <span className={quiet}>
      {total ? t('{duration} of experience', { duration: duration(total) }) : tn(items.length, '{count} position', '{count} positions')}
      {items.length > 3 && <> · <Button variant="link" size="xs" className="h-auto px-0 text-[13px] text-foreground" onClick={() => setShowAll(value => !value)}>{showAll ? t('Show fewer') : t('Show all {count} positions', { count: items.length })}</Button></>}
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
    if (position.end && position.start && position.end < position.start) return setError(t('The end month is before the start month.'));
    void save({ ...position, title: position.title.trim(), company: position.company.trim(), skills: listed(skills).slice(0, 12) }).catch(failure => setError(errorMessage(failure)));
  }}>
    <label className={field}>{t('Title')}<Input required value={position.title} onChange={set('title')} /></label>
    <label className={field}>{t('Company')}<Input value={position.company} onChange={set('company')} /></label>
    <label className={field}>{t('Contract type')}<Input value={position.contract_type} onChange={set('contract_type')} placeholder="CDI, Freelance…" /></label>
    <label className={field}>{t('Location||hr')}<Input value={position.location} onChange={set('location')} /></label>
    <label className={field}>{t('Start')}<Input type="month" required value={position.start} onChange={set('start')} /></label>
    <label className={field}>{t('End')}<Input type="month" value={position.end} onChange={set('end')} /><span className="text-xs font-normal text-muted-foreground">{t('Leave empty for a current position.')}</span></label>
    <label className={cn(field, 'sm:col-span-2')}>{t('Key missions and outcomes')}<Textarea rows={2} value={position.summary} onChange={set('summary')} /></label>
    <label className={cn(field, 'sm:col-span-2')}>{t('Skills used')}<Input value={skills} onChange={event => setSkills(event.target.value)} placeholder={t('Comma-separated')} /></label>
    {error && <p role="alert" className="m-0 text-[13px] text-destructive sm:col-span-2">{error}</p>}
    <div className="flex gap-2 sm:col-span-2">
      <Button type="button" size="sm" variant="outline" onClick={cancel}>{t('Cancel')}</Button>
      <Button type="submit" size="sm" disabled={busy}>{t('Add position')}</Button>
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
      <CardHead title={t('Skills')} action={<AddButton onClick={() => setAdding('skill')} />} />
      {adding === 'skill' && <InlineAdd label={t('New skill')} placeholder={t('e.g. Kubernetes')} busy={busy} onSave={addSkill} onCancel={() => setAdding('')} />}
      {groupSkills(skills, person.skill_families).map(group => <div key={group.key} className="flex flex-col gap-1.5">
        <span className="label-mono text-muted-foreground">{group.label}</span>
        <div className="flex flex-wrap gap-1.5">
          {group.skills.map(skill => <span key={skill} className="inline-flex min-h-8 items-center rounded-full bg-muted px-3 text-[13px]">{skill}</span>)}
        </div>
      </div>)}
      {suggested.length > 0 && <>
        <span className="text-xs text-muted-foreground">{t('Suggested from experience · click to add to the profile')}</span>
        <div className="flex flex-wrap gap-1.5">
          {suggested.map(skill => <Pill key={skill} dashed disabled={busy} onClick={() => void addSkill(skill).catch(() => {})}>+ {skill}</Pill>)}
        </div>
      </>}
      {!skills.length && !suggested.length && adding !== 'skill' && <span className={quiet}>{t('No skills recorded.')}</span>}
    </div>
    <div className="h-px bg-border" />
    <div className="flex flex-col gap-2">
      <CardHead level={3} title={t('Languages')} action={<AddButton onClick={() => setAdding('language')} />} />
      {adding === 'language' && <CredentialAdd kind="languages" busy={busy} onSave={line => save({ languages: [...languages, line].join('\n') })} onCancel={() => setAdding('')} />}
      {languages.map(line => {
        const { language, level } = languageEntry(line);
        return <div key={line} className="flex justify-between gap-3 text-[13px]"><span>{language}</span><span className="text-muted-foreground">{level}</span></div>;
      })}
      {!languages.length && adding !== 'language' && <span className={quiet}>{t('No languages recorded.')}</span>}
    </div>
  </section>;
}

function EducationCertifications({ person, save, busy }: { person: Person; save: (fields: { degrees?: string; certifications?: string }) => Promise<void>; busy: boolean }) {
  const [adding, setAdding] = useState<'' | 'degree' | 'certification'>('');
  const degrees = credentialLines('degrees', person.degrees);
  const certifications = credentialLines('certifications', person.certifications);
  return <section className={cn(card, 'flex flex-col gap-4 p-5')}>
    <div className="flex flex-col gap-3">
      <CardHead title={t('Education')} action={<AddButton onClick={() => setAdding('degree')} />} />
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
      {!degrees.length && adding !== 'degree' && <span className={quiet}>{t('No degrees recorded.')}</span>}
    </div>
    <div className="h-px bg-border" />
    <div className="flex flex-col gap-2">
      <CardHead level={3} title={t('Certifications')} action={<AddButton onClick={() => setAdding('certification')} />} />
      {adding === 'certification' && <CredentialAdd kind="certifications" busy={busy} onSave={line => save({ certifications: [...certifications, line].join('\n') })} onCancel={() => setAdding('')} />}
      {certifications.map(line => {
        const { name, issuer, year } = certificationEntry(line);
        return <div key={line} className="flex justify-between gap-3 text-[13px]"><span>{name}</span><span className="text-muted-foreground">{[issuer, year].filter(Boolean).join(' · ')}</span></div>;
      })}
      {!certifications.length && adding !== 'certification' && <span className={quiet}>{t('No certifications recorded.')}</span>}
    </div>
  </section>;
}

function eventTitle(event: Event) {
  switch (event.kind) {
    case 'create_application': return t('Application opened');
    case 'move_application': return t('Moved to {stage}', { stage: label(event.next_state) });
    case 'dispose_application': return t('Closed: {status}', { status: label(event.next_state) });
    case 'reopen_application': return t('Application reopened');
    case 'assign_application_owner': return event.next_state ? t('Owner set to {owner}', { owner: event.next_state }) : t('Owner removed');
    case 'update_screening': return t('Screening updated');
    case 'add_note': return t('Note added');
    case 'schedule_interview': return t('Interview scheduled');
    case 'complete_interview': return t('Interview completed');
    case 'cancel_interview': return t('Interview cancelled');
    case 'create_offer': return t('Offer drafted');
    case 'approve_offer': return t('Offer approved');
    case 'cancel_offer': return t('Offer cancelled');
    case 'share_offer': return t('Offer shared');
    case 'respond_offer': return event.next_state === 'accepted' ? t('Offer accepted') : event.next_state === 'declined' ? t('Offer declined') : t('Offer answered');
    case 'hire': return t('Hired');
    default: return label(event.kind);
  }
}

/** Free-text notes on the person, kept apart from the stage movements in Activity. */
function Notes({ person, application, context: { workspace, run, busy } }: { person: Person; application?: Application; context: RecordContext }) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const notes = workspace.events.filter(event => event.person_id === person.id && event.kind === 'add_note').sort((a, b) => b.created_at.localeCompare(a.created_at));
  const add = () => {
    const rationale = draft.trim();
    if (!rationale) return;
    setError('');
    void run({ kind: 'add_note', person_id: person.id, ...(application ? { application_id: application.id } : {}), rationale }, t('Note saved.')).then(() => setDraft(''), failure => setError(errorMessage(failure)));
  };
  return <section className={cn(card, 'flex flex-col gap-3.5 p-5')}>
    <h2 className={cardTitle}>{t('Notes')}</h2>
    <div className="flex flex-col gap-2">
      <Textarea aria-label={t('Notes')} rows={3} className="resize-y" value={draft} onChange={event => setDraft(event.target.value)} placeholder={t('Write a note about this candidate…')} />
      <div className="flex justify-end"><Button size="sm" disabled={busy || !draft.trim()} onClick={add}>{t('Add note')}</Button></div>
      {error && <p role="alert" className="m-0 text-[13px] text-destructive">{error}</p>}
    </div>
    {notes.length ? <ol className="m-0 flex list-none flex-col gap-3 p-0">
      {notes.map(note => <li key={note.id} className="flex flex-col gap-1 rounded-lg bg-muted/50 p-3">
        <span className="text-sm whitespace-pre-line">{note.rationale}</span>
        <span className={quiet}>{note.actor_email} · {formatDateTime(note.created_at, { dateStyle: 'medium', timeStyle: 'short' })}</span>
      </li>)}
    </ol> : <p className={cn('m-0', quiet)}>{t('No notes yet.')}</p>}
  </section>;
}

function Activity({ events }: { events: Event[] }) {
  const items = [...events].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return <section className={cn(card, 'flex flex-col gap-3.5 p-5')}>
    <h2 className={cardTitle}>{t('Activity')}</h2>
    {items.length ? <ol className="m-0 flex list-none flex-col gap-3.5 p-0">
      {items.slice(0, 20).map(event => <li key={event.id} className="flex gap-3">
        <span aria-hidden="true" className="mt-1.5 size-2 flex-none rounded-full bg-foreground" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium">{eventTitle(event)}</span>
          <span className={quiet}>{event.actor_email} · {formatDateTime(event.created_at, { dateStyle: 'medium', timeStyle: 'short' })}</span>
          {event.rationale && <span className="text-[13px] whitespace-pre-line text-foreground/80">“{event.rationale}”</span>}
        </div>
      </li>)}
    </ol> : <p className={cn('m-0', quiet)}>{t('No activity yet.')}</p>}
  </section>;
}
