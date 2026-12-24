import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useAssistant, useAssistantPage } from '../assistant/AssistantProvider';
import { useSession } from '@clerk/react';
import { Check, CheckCircle2, ChevronRight, Circle, Eye, Lock, Plus, Sparkles, AlertCircle, Search } from 'lucide-react';
import { db, errorMessage } from '@quicksort/hr-db';
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Field as UiField,
  FieldDescription,
  FieldLabel,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  NativeSelect,
  NativeSelectOption,
  Stat,
  StatLabel,
  StatSource,
  StatValue,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
} from '@quicksort-sas/ui';
import { cn } from 'cn';
import { formatDate, formatDateTime, formatNumber, locale, t, tn, tNode } from '@quicksort/i18n';
import type { Application, ApplicationStage, Assignment, Employee, JourneyTask, Person, Requirement, StaffingProject, SuggestionKind, Workspace } from './domain';
import { loadRequirements } from './data';
import { useYearAvailability } from './availability';
import { fmtDays } from '../cra/balances';
import { assistancePayloadSchema, assistanceSourceSchema, generateSuggestion, type AssistanceRequest } from './assist';
import { z } from 'zod';
import { storedPricingLines } from '../sales/pricing-lines';
import { DateField } from '../DateField';
import { CraScreen } from '../cra/CraScreen';
import { countryName, countryOptions, needsResidencePermit } from './countries';
import { DocumentsPanel } from '../documents/DocumentsPanel';
import { MatriculeEdit, PersonPayslips } from '../payslips/PersonPayslips';
import { PersonSignatures } from '../signatures/PersonSignatures';
import { CandidateApplication, ResumeBackground } from './CandidateApplication';
import { sameChoices } from './skillFamilies';
// PersonPayslips does not import its own stylesheet; it is loaded here.
import { SaveBar } from '../ui';
import { Action, CredentialListField, Empty, Field, Form, SearchField, SearchMultiField, Section, SkillFamilyField, Tag, checked, date, initials, label, nullable, number, text, today, useRetryCommand, type RunCommand } from './ui';
export const stages: ApplicationStage[] = ['application', 'screening', 'hr_interview', 'technical_interview', 'client_presentation', 'decision', 'offer', 'contract'];
export const personName = (workspace: Workspace, id: string) => workspace.people.find(person => person.id === id)?.full_name ?? t('Unknown person');
/** Quicksort team members who can sit on an interview panel: current staff, one row per person. */
export const teamOptions = (workspace: Workspace) => {
  const ids = new Set(workspace.employees.filter(employee => employee.status !== 'ended').map(employee => employee.person_id));
  return [...ids].map(id => {
    const role = workspace.employees.find(employee => employee.person_id === id && employee.status !== 'ended')?.role;
    return { value: id, label: role ? `${personName(workspace, id)} · ${role}` : personName(workspace, id) };
  }).sort((a, b) => a.label.localeCompare(b.label));
};
/** The picked panel as the stored text: team member names, comma separated. */
export const panelText = (workspace: Workspace, form: FormData) => {
  const names = form.getAll('panel').map(id => personName(workspace, String(id)));
  if (!names.length) throw new Error(t('Add at least one interviewer from the Quicksort team.'));
  return names.join(', ');
};
export const available = (workspace: Workspace, employee: Employee, day: string) => {
  if (day < employee.start_date || employee.end_date && day > employee.end_date || employee.planned_exit_date && day > employee.planned_exit_date) return 0;
  return Math.max(0, 100 - workspace.assignments.filter(assignment => assignment.employee_id === employee.id && ['reserved', 'confirmed', 'active', 'completed'].includes(assignment.status) && assignment.start_date <= day && (!assignment.end_date || assignment.end_date >= day)).reduce((sum, assignment) => sum + assignment.allocation_pct, 0));
};
const options = (values: string[]) => values.map(value => ({
  value,
  label: label(value)
}));
/** Company/freelance-only document types, hidden from salaried employees' filings. */
const COMPANY_DOC_TYPES = ['KBIS', 'URSSAF_VIGILANCE', 'RC_PRO', 'FREELANCE_CONTRACT'];
/** Compact daily-rate suffix for pricing-line labels, e.g. "700 EUR/j". */
const lineRateLabel = (tjm: number, currency: string) => `${Number.isInteger(tjm) ? tjm : tjm.toFixed(2)} ${currency}/j`;
export type RecordContext = {
  workspace: Workspace;
  run: RunCommand;
  busy: boolean;
  reload: () => Promise<void>;
  actorEmail: string;
  openProject?: (projectId: string) => void;
};
export type PersonTab = 'profile' | 'applications' | 'employment' | 'projects' | 'cra' | 'history';
/** Engaged: under a live contract (employee or freelancer, preboarding through offboarding). */
/** Display labels for the fixed scorecard competencies (the stored value stays English). */
const COMPETENCY_LABELS: Record<string, string> = {
  'Technical skills': t('Technical skills'),
  Communication: t('Communication'),
  Motivation: t('Motivation'),
};
const isEngaged = (employees: Employee[]) => employees.some(employee => employee.status !== 'ended');

/* ---------- Small local building blocks ---------- */

/** Quiet secondary copy under a control or list. */
const QUIET = 'm-0 text-[13px] leading-relaxed text-muted-foreground';
/** Inline error under a control. */
function ErrorText({ children, errorRef }: { children: ReactNode; errorRef?: React.Ref<HTMLParagraphElement> }) {
  return <p ref={errorRef} tabIndex={errorRef ? -1 : undefined} role="alert" className="m-0 text-[13px] text-destructive outline-none">{children}</p>;
}
/** Card title carrying the outline semantics of the old <h2>. */
function CardHeading({ children, level = 2, className }: { children: ReactNode; level?: 2 | 3; className?: string }) {
  return <CardTitle role="heading" aria-level={level} className={className}>{children}</CardTitle>;
}
/** Native disclosure (keeps its form state while closed), restyled. */
function Disclosure({ summary, children, className }: { summary: ReactNode; children: ReactNode; className?: string }) {
  return <details className={cn('group/disclosure rounded-lg border border-border', className)}>
    <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium select-none [&::-webkit-details-marker]:hidden">
      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open/disclosure:rotate-90" aria-hidden="true" />
      {summary}
    </summary>
    <div className="border-t border-border p-4">
      {children}
    </div>
  </details>;
}
/** A labelled checkbox that submits "on" like a native one (read with `checked`). */
function CheckField({ name, defaultChecked, children, className }: { name: string; defaultChecked?: boolean; children: ReactNode; className?: string }) {
  return <label className={cn('flex cursor-pointer items-center gap-2.5 text-sm', className)}>
    <Checkbox name={name} value="on" defaultChecked={defaultChecked} />
    {children}
  </label>;
}
/** Definition-list fact: mono label over its value. */
function Fact({ term, children, mono = false }: { term: string; children: ReactNode; mono?: boolean }) {
  return <div className="flex min-w-0 flex-col gap-1">
    <dt className="label-mono">{term}</dt>
    <dd className={cn('m-0 text-sm', mono && 'num')}>{children}</dd>
  </div>;
}
/** Status dot list row used by the task, salary, review and exit lists. */
const ROW = 'flex flex-wrap items-center gap-x-3 gap-y-2 py-3';
const ROW_MAIN = 'flex min-w-0 flex-1 basis-48 flex-col gap-0.5';
const ROW_TITLE = 'text-sm font-medium';
const ROW_META = 'text-[13px] text-muted-foreground';
/** Inline form opened under a list row. */
const ROW_FORM = 'basis-full rounded-lg border border-border bg-muted/30 p-4';
/** Choice tile (project, pricing line, commitment, reason). */
const CHOICE = 'flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-border bg-background px-3.5 py-3 text-left transition-colors hover:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-pressed:border-foreground aria-pressed:ring-1 aria-pressed:ring-foreground disabled:cursor-not-allowed disabled:opacity-50';
/** Small pill choice (date shortcuts, reasons). */
const CHIP = 'inline-flex h-7 cursor-pointer items-center rounded-full border border-border bg-background px-3 text-xs transition-colors hover:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background disabled:cursor-not-allowed disabled:opacity-40';

// Number of monthly CRA reports with at least one stored entry, across every
// employment period of a person. One CRA = one month, so months dedupe.
function useCraMonthCount(employees: Employee[]) {
  const ids = employees.map(employee => employee.id).join(',');
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    setCount(null);
    const list = ids ? ids.split(',') : [];
    if (!list.length) return;
    void (async () => {
      try {
        const found = await db().from('cra_entries').select('month').in('employee_id', list);
        if (found.error) throw found.error;
        if (cancelled) return;
        setCount(new Set((found.data ?? []).map(row => row.month)).size);
      } catch {
        /* Missing CRA history stays hidden rather than blocking the record. */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ids]);
  return count;
}
export function PersonWorkspace({
  person,
  context,
  tab,
  onNavigate,
  initialApplication,
  initialEmployment
}: {
  person: Person;
  context: RecordContext;
  tab: PersonTab;
  onNavigate: (tab: PersonTab) => void;
  initialApplication?: string | null;
  initialEmployment?: string | null;
}) {
  const applications = context.workspace.applications.filter(application => application.person_id === person.id);
  const employees = context.workspace.employees.filter(employee => employee.person_id === person.id);
  const isEmployee = employees.length > 0;
  const assignments = context.workspace.assignments.filter(assignment => employees.some(employee => employee.id === assignment.employee_id));
  const craCount = useCraMonthCount(employees);
  // The assistant reloads the workspace after an approved card; the CRA tab keeps its own month state, so it is told to refetch in place.
  const [craReload, setCraReload] = useState(0);
  // The application picked from the Profile's hiring record (engaged people have no Applications tab to pick from).
  const [openedApplication, setOpenedApplication] = useState<string | null>(null);
  useAssistantPage({
    page: 'People',
    // The record id is the person's id: the server resolves the employment from it.
    record: isEmployee ? { type: 'employee', id: person.id, label: person.full_name } : undefined,
    reload: () => { void context.reload(); setCraReload(value => value + 1); }
  });
  const tabs = [{
    key: 'profile',
    title: t('Profile')
  },
  // Once engaged, the application data lives on the Profile tab; the
  // Applications tab stays reachable only through a deep link to it.
  ...(!isEmployee || applications.length > 0) && (!isEngaged(employees) || tab === 'applications') ? [{
    key: 'applications',
    title: t('Applications'),
    count: applications.length
  }] : [],
  // Recruiters also get it before any employment: "Engage directly" lives there.
  ...(isEmployee || context.workspace.capabilities.recruit ? [{
    key: 'employment',
    title: t('Employment'),
    count: employees.length
  }] : []), ...(isEmployee ? [{
    key: 'projects',
    title: t('Projects'),
    count: assignments.length
  }, {
    key: 'cra',
    title: t('CRA'),
    count: craCount ?? 0
  }] : []), {
    key: 'history',
    title: t('Activity')
  }];
  const activeTab = tabs.some(item => item.key === tab) ? tab : 'profile';
  return <div className="@container flex min-w-0 flex-col gap-6">
    <Tabs value={activeTab} onValueChange={value => onNavigate(value as PersonTab)} className="w-full min-w-0">
      <TabsList variant="line" aria-label={t("Person record")} className="h-10 w-full justify-start gap-5 overflow-x-auto border-b border-border">
        {tabs.map(item => <TabsTrigger key={item.key} value={item.key} className="flex-none gap-1.5 group-data-horizontal/tabs:after:bottom-0">
          {item.title}
          {'count' in item && <span className="num text-xs text-muted-foreground">
            {item.count}
          </span>}
        </TabsTrigger>)}
      </TabsList>
    </Tabs>
    <div className="flex min-w-0 flex-col gap-6" role="tabpanel" aria-label={tabs.find(item => item.key === activeTab)?.title}>
      {activeTab === 'profile' && <Profile person={person} context={context} onNavigate={onNavigate} onOpenApplication={id => {
        setOpenedApplication(id);
        onNavigate('applications');
      }} craCount={craCount ?? 0} />}
      {activeTab === 'applications' && <Applications person={person} context={context} initialId={openedApplication ?? initialApplication} onOpenProfile={() => onNavigate('profile')} />}
      {activeTab === 'employment' && <Employments person={person} context={context} initialId={initialEmployment} />}
      {activeTab === 'projects' && <Assignments person={person} context={context} />}
      {activeTab === 'cra' && <PersonCra reloadSignal={craReload} person={person} context={context} />}
      {activeTab === 'history' && <History person={person} context={context} />}
    </div>
  </div>;
}
function ProfileCard({ id, title, description, children, className }: { id?: string; title: ReactNode; description?: ReactNode; children: ReactNode; className?: string }) {
  return <Card id={id} className={cn('scroll-mt-20', className)}>
    <CardHeader>
      <CardHeading>{title}</CardHeading>
      {description && <CardDescription>{description}</CardDescription>}
    </CardHeader>
    <CardContent className="flex flex-col gap-5">
      {children}
    </CardContent>
  </Card>;
}
function Profile({
  person,
  onNavigate,
  onOpenApplication,
  craCount,
  context
}: {
  person: Person;
  context: RecordContext;
  onNavigate: (tab: PersonTab) => void;
  onOpenApplication: (id: string) => void;
  craCount: number;
}) {
  const { workspace, run, busy, actorEmail, reload } = context;
  const account = workspace.accounts.find(item => item.person_id === person.id);
  const applications = workspace.applications.filter(application => application.person_id === person.id);
  const employees = workspace.employees.filter(employee => employee.person_id === person.id);
  const assignments = workspace.assignments.filter(assignment => employees.some(employee => employee.id === assignment.employee_id));
  const engaged = isEngaged(employees);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [fieldsKey, setFieldsKey] = useState(0);
  // The save confirmation keeps the save bar up briefly, then it hides again.
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 3000);
    return () => window.clearTimeout(timer);
  }, [message]);
  const retry = useRetryCommand();
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const families = z.record(z.string(), z.string()).catch({}).parse(JSON.parse(text(data, 'skill_families') || '{}'));
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await run(retry.prepare({
        kind: 'update_person',
        person_id: person.id,
        expected_version: person.version,
        full_name: text(data, 'full_name'),
        email: text(data, 'email'),
        phone: text(data, 'phone'),
        headline: text(data, 'headline'),
        location: text(data, 'location'),
        linkedin_url: text(data, 'linkedin_url'),
        skills: text(data, 'skills'),
        languages: text(data, 'languages'),
        degrees: text(data, 'degrees'),
        certifications: text(data, 'certifications'),
        notes: text(data, 'notes'),
        owner_email: text(data, 'owner_email'),
        contact_allowed: checked(data, 'contact_allowed'),
        // Sent only when changed, so saves keep working where the column is not migrated yet.
        ...(sameChoices(families, person.skill_families) ? {} : { skill_families: families })
      // No workspace banner: the save bar confirms the save where it happened.
      }), '');
      retry.complete();
      setMessage(t('Profile updated.'));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }
  const glance = [...(employees.length ? [{
    n: employees.length,
    label: t('Employment'),
    tab: 'employment'
  }, {
    n: craCount,
    label: t('CRA'),
    tab: 'cra'
  }] : []), {
    n: assignments.length,
    label: t('Projects'),
    tab: 'projects'
  }, ...(!engaged && (!employees.length || applications.length) ? [{
    n: applications.length,
    label: t('Applications'),
    tab: 'applications'
  }] : [])];
  const skillCount = listed(person.skills).length;
  // Profile completeness: the fields a client CV draws on, plus the portal
  // link. Each unfilled one is a gap the sidebar can jump you to.
  const checks = [{
    label: t('Professional headline'),
    filled: Boolean(person.headline.trim()),
    anchor: 'hr-profile-identity',
    action: t('Add')
  }, {
    label: t('Phone'),
    filled: Boolean(person.phone.trim()),
    anchor: 'hr-profile-identity',
    action: t('Add')
  }, {
    label: t('Location'),
    filled: Boolean(person.location.trim()),
    anchor: 'hr-profile-identity',
    action: t('Add')
  }, {
    label: t('Skills'),
    filled: skillCount > 0,
    anchor: 'hr-profile-skills',
    action: t('Add')
  }, {
    label: t('Languages'),
    filled: listed(person.languages).length > 0,
    anchor: 'hr-profile-credentials',
    action: t('Add')
  }, {
    label: t('Education'),
    filled: listed(person.degrees).length > 0,
    anchor: 'hr-profile-credentials',
    action: t('Add')
  }, {
    label: t('Certifications'),
    filled: listed(person.certifications).length > 0,
    anchor: 'hr-profile-credentials',
    action: t('Add')
  }, {
    label: t('Portal account'),
    filled: Boolean(account),
    anchor: 'hr-profile-portal',
    action: t('Invite')
  }];
  const missing = checks.filter(check => !check.filled);
  const segments = 12;
  const litSegments = Math.round((checks.length - missing.length) / checks.length * segments);
  const live = employees.find(employee => employee.status === 'active') ?? employees[0];
  const facts = [{
    label: t('Matricule'),
    value: live?.matricule ?? '—',
    mono: true
  }, {
    label: t('Role'),
    value: live?.role || (applications.length ? t('Candidate') : t('Talent pool'))
  }, {
    label: t('State'),
    value: live ? label(live.status) : applications.length ? t('In pipeline') : t('Not engaged')
  }, {
    label: t('Source'),
    value: person.source ? label(person.source) : t('Not recorded')
  }];
  return <div className="grid min-w-0 items-start gap-6 @3xl:grid-cols-[minmax(0,1fr)_17rem]">
    <div className="flex min-w-0 flex-col gap-6">
    <form className="flex min-w-0 flex-col gap-6" onSubmit={event => void onSubmit(event)}>
      <ProfileCard id="hr-profile-identity" key={`identity-${fieldsKey}-${person.version}`} title={t("Identity and contact")} description={t("How this person appears across Quicksort, and where notifications go")}>
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(14rem,1fr))]">
          <Field name="full_name" label={t("Full name")} value={person.full_name} required />
          <Field name="headline" label={t("Professional headline")} value={person.headline} />
          <Field name="email" label={t("Work email")} type="email" value={person.email} />
          <Field name="phone" label={t("Phone")} type="tel" value={person.phone} />
          <Field name="location" label={t("Location")} value={person.location} />
          <Field name="linkedin_url" label={t("LinkedIn profile")} type="url" value={person.linkedin_url} />
          <UiField className="min-w-0 gap-1.5">
            <FieldLabel htmlFor={`owner-${person.id}`}>{t("Record owner")}</FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <span className="grid size-6 place-items-center rounded-full bg-muted text-[10px] font-semibold text-foreground" aria-hidden="true">{initials(person.owner_email || actorEmail)}</span>
              </InputGroupAddon>
              <InputGroupInput id={`owner-${person.id}`} name="owner_email" type="email" defaultValue={person.owner_email || actorEmail} />
            </InputGroup>
          </UiField>
        </div>
      </ProfileCard>
      <ProfileCard id="hr-profile-skills" key={`skills-${fieldsKey}-${person.version}`} title={<>{t("Skills")}{skillCount > 0 && <span className="num font-normal text-muted-foreground"> · {skillCount}</span>}</>} description={t("Matched against staffing requests, and grouped by family as on client CVs. Click a skill to change its family.")}>
        <SkillFamilyField skillsName="skills" familiesName="skill_families" skills={person.skills} choices={person.skill_families} />
      </ProfileCard>
      <ProfileCard id="hr-profile-credentials" key={`credentials-${fieldsKey}-${person.version}`} title={t("Credentials")} description={t("Shown on client CVs. Highest qualifications first.")}>
        {[{
          kind: 'degrees' as const,
          title: t('Education'),
          hint: t('Degree, school and year, one row per degree'),
          value: person.degrees
        }, {
          kind: 'certifications' as const,
          title: t('Certifications'),
          hint: t('Accreditation, issuer and year obtained'),
          value: person.certifications
        }, {
          kind: 'languages' as const,
          title: t('Languages'),
          hint: t('Spoken and written level, as presented to clients'),
          value: person.languages
        }].map(item => <div key={item.kind} className="flex min-w-0 flex-col gap-1.5">
          <h3 className="m-0 text-sm font-medium">{item.title}</h3>
          <p className={cn(QUIET, 'mb-1 text-xs')}>{item.hint}</p>
          <CredentialListField name={item.kind} kind={item.kind} value={item.value} />
        </div>)}
      </ProfileCard>
      <ProfileCard key={`notes-${fieldsKey}-${person.version}`} title={t("Internal notes")} description={t("Visible to Quicksort staff only. Never exported.")}>
        <dl className="m-0 grid gap-x-6 gap-y-4 rounded-lg border border-border bg-muted/30 p-4 [grid-template-columns:repeat(auto-fit,minmax(8rem,1fr))]">
          {facts.map(fact => <Fact key={fact.label} term={fact.label} mono={fact.mono}>{fact.value}</Fact>)}
        </dl>
        <div className="grid">
          <Field name="notes" label={t("Notes")} type="textarea" value={person.notes} hint={t("Context for staffing: preferences, constraints, feedback from clients")} />
        </div>
        <CheckField name="contact_allowed" defaultChecked={person.contact_allowed}>{t("Contact permitted for future opportunities")}</CheckField>
      </ProfileCard>
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
      <SaveBar
        status={message}
        idleStatus={t("Unsaved changes, kept as a draft until you save")}
        resetKey={`${person.version}-${fieldsKey}`}
        saving={saving}
        disabled={busy}
        onCancel={() => {
          setFieldsKey(key => key + 1);
          setError('');
          setMessage('');
        }}
      />
    </form>
    {/* Kept out of the form: these cards save on their own. The Applications tab links here for the full CV. */}
    <ResumeBackground person={person} context={context} />
    </div>
    <aside className="flex min-w-0 flex-col gap-6">
      <Card size="sm">
        <CardHeader>
          <CardHeading>{t("Profile completeness")}</CardHeading>
          <CardAction>
            <Badge variant={missing.length ? 'outline' : 'success'}>{missing.length ? tn(missing.length, '{count} gap', '{count} gaps') : t('Complete')}</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="grid grid-cols-12 gap-[3px]" aria-hidden="true">
            {Array.from({ length: segments }, (_, index) => <span key={index} className={cn('h-1.5 rounded-[2px]', index < litSegments ? 'bg-foreground' : 'bg-foreground/15')} />)}
          </div>
          <p className={QUIET}>{missing.length ? t('Filling these makes the profile ready to send as a client CV.') : t('Everything a client CV draws on is on file.')}</p>
          {missing.length > 0 && <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
            {missing.map(gap => <li className="flex items-center justify-between gap-2 py-1.5 text-sm" key={gap.label}>
              <span>{gap.label}</span>
              <Button type="button" variant="ghost" size="xs" onClick={() => focusSection(gap.anchor)}>{gap.action}</Button>
            </li>)}
          </ul>}
        </CardContent>
      </Card>
      <Card size="sm">
        <CardHeader>
          <CardHeading>{t("At a glance")}</CardHeading>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-2">
            {glance.map(item => <button type="button" key={item.label} className={cn('flex cursor-pointer flex-col items-start gap-0.5 rounded-lg border border-border px-3 py-2.5 text-left transition-colors hover:border-foreground/40 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none', item.n === 0 && 'text-muted-foreground')} onClick={() => onNavigate(item.tab as PersonTab)}>
              <strong className="num text-xl font-normal">{item.n}</strong>
              <span className="text-xs text-muted-foreground">{item.label}</span>
            </button>)}
          </div>
        </CardContent>
      </Card>
      {employees.length > 0 && <Card size="sm">
        <CardHeader>
          <CardHeading>{t("Employment")}</CardHeading>
          <CardAction>
            <Button type="button" variant="ghost" size="xs" onClick={() => onNavigate('employment')}>{t("History")}</Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col divide-y divide-border">
            {employees.map(employee => <dl className="m-0 grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 py-3 text-sm first:pt-0 last:pb-0" key={employee.id}>
              <dt className="text-muted-foreground">{t("Matricule")}</dt><dd className="num m-0">{employee.matricule}</dd>
              <dt className="text-muted-foreground">{t("Role")}</dt><dd className="m-0">{employee.role}</dd>
              <dt className="text-muted-foreground">{t("Entry date")}</dt><dd className="m-0">{date(employee.start_date)}</dd>
              <dt className="text-muted-foreground">{t("Status")}</dt><dd className="m-0">{label(employee.status)}{employee.end_date ? ` · ${t("to {date}", { date: date(employee.end_date) })}` : ''}</dd>
            </dl>)}
          </div>
        </CardContent>
      </Card>}
      {engaged && applications.length > 0 && <Card size="sm">
        <CardHeader>
          <CardHeading>{t("Hiring record")}</CardHeading>
        </CardHeader>
        <CardContent>
          <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
            {applications.map(application => <li className="flex items-start justify-between gap-2 py-2.5 text-sm first:pt-0 last:pb-0" key={application.id}>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate">{workspace.opportunities.find(item => item.id === application.opportunity_id)?.title ?? t('Hiring need')}</span>
                <small className="text-xs text-muted-foreground">{label(application.status)} · {t("applied {date}", { date: date(application.created_at) })}</small>
              </span>
              <Button type="button" variant="ghost" size="xs" onClick={() => onOpenApplication(application.id)}>{t("View")}</Button>
            </li>)}
          </ul>
        </CardContent>
      </Card>}
      <Card size="sm" id="hr-profile-portal" className="scroll-mt-20">
        <CardHeader>
          <CardHeading>{t("Portal account")}</CardHeading>
          <CardAction>
            <Badge variant={account ? 'success' : 'outline'}>{account ? t('Linked') : t('Not linked')}</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {account ? <div className="flex flex-col gap-1 text-sm">
            <p className="m-0">{tNode("Profile ID {id}", { id: <strong className="num font-medium break-all">{account.profile_id}</strong> })}</p>
            <p className={QUIET}>{t("Linked {date}", { date: date(account.linked_at) })}</p>
          </div> : <>
            <p className={QUIET}>{person.full_name.split(' ')[0] ? t('Linking an account gives {name} access to their offers, documents and CRA tasks.', { name: person.full_name.split(' ')[0] }) : t('Linking an account gives this person access to their offers, documents and CRA tasks.')}</p>
            <CreatePortalAccount person={person} role={employees.length ? 'employee' : 'candidate'} onCreated={reload} />
            <p className={cn(QUIET, 'border-t border-border pt-4')}>{t('Or link a sign-in they already made:')}</p>
            <AccountLinker person={person} workspace={workspace} run={run} busy={busy} />
          </>}
        </CardContent>
      </Card>
      <AiPanel person={person} workspace={workspace} run={run} reload={reload} kind="alumni_reconnect" />
    </aside>
  </div>;
}
/** Comma/newline-separated profile list fields, as the chip editors store them. */
const listed = (raw: string) => raw.split(/[\n,]/).map(item => item.trim()).filter(Boolean);
/** Jump to a profile section from the completeness sidebar and focus its first input. */
const focusSection = (id: string) => {
  const section = document.getElementById(id);
  if (!section) return;
  section.scrollIntoView({ behavior: 'smooth', block: 'center' });
  section.querySelector<HTMLElement>('input:not([type="hidden"]), textarea')?.focus({ preventScroll: true });
};
/** Creates the sign-in for this person from their record (email and name) and links it (api/accounts.ts). */
function CreatePortalAccount({ person, role, onCreated }: { person: Person; role: 'employee' | 'candidate'; onCreated: () => unknown }) {
  const { session } = useSession();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const email = (person.email ?? '').trim();
  async function create() {
    setSaving(true);
    setError('');
    try {
      const token = await session?.getToken({ template: 'supabase' });
      if (!token) throw new Error(t('Sign in again to create accounts.'));
      const response = await fetch('/api/accounts', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ personId: person.id, role }),
      });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(body.error || t('Could not create the account.'));
      await onCreated();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }
  return <div className="flex flex-col items-start gap-2">
    {email
      ? <p className={QUIET}>{role === 'employee'
        ? tNode('Creates a sign-in for {email} as an employee, named as on this record, and links it.', { email: <strong className="font-medium text-foreground">{email}</strong> })
        : tNode('Creates a sign-in for {email} as a candidate, named as on this record, and links it.', { email: <strong className="font-medium text-foreground">{email}</strong> })}</p>
      : <p className={QUIET}>{t('Add a work email to this profile to create their portal account.')}</p>}
    <Button type="button" size="sm" disabled={!email || saving} onClick={() => void create()}>
      {saving ? t('Creating…') : t('Create portal account →')}
    </Button>
    {error && <ErrorText>{error}</ErrorText>}
  </div>;
}
function AccountLinker({ person, workspace, run, busy }: {
  person: Person; workspace: Workspace; run: RunCommand; busy: boolean;
}) {
  const [profiles, setProfiles] = useState<{ id: string; full_name: string; email: string }[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const result = await db().from('profiles').select('id,full_name,email').order('full_name');
        if (result.error) throw result.error;
        const parsed = z.array(z.object({ id: z.string().uuid(), full_name: z.string(), email: z.string() })).parse(result.data);
        if (!cancelled) setProfiles(parsed);
      } catch (failure) { if (!cancelled) setLoadError(errorMessage(failure)); }
      finally { if (!cancelled) setLoading(false); }
    }
    void load();
    return () => { cancelled = true; };
  }, []);
  const availableProfiles = profiles.filter((profile) => !workspace.accounts.some((account) => account.profile_id === profile.id && account.person_id !== person.id) && `${profile.full_name} ${profile.email}`.toLowerCase().includes(query.toLowerCase()));
  const matches = availableProfiles.slice(0, 4);
  async function link() {
    if (!selected || saving) return;
    setSaving(true);
    setError('');
    try {
      await run({
        kind: 'link_account',
        person_id: person.id,
        profile_id: selected
      }, t('Portal account linked.'));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }
  return <div className="flex flex-col items-stretch gap-3">
    {loading && <p role="status" className={QUIET}>{t("Loading portal accounts…")}</p>}
    {loadError && <ErrorText>{loadError}</ErrorText>}
    {!loading && !loadError && <>
      <InputGroup>
        <InputGroupAddon>
          <Search aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput type="search" aria-label={t("Find this person's account")} placeholder={t("Search by name or email")} value={query} onChange={event => {
          setQuery(event.target.value);
          setSelected('');
        }} />
      </InputGroup>
      {matches.length ? <div className="flex flex-col gap-1.5">
        {matches.map(profile => <button type="button" key={profile.id} className={cn(CHOICE, 'gap-2.5 px-2.5 py-2')} aria-pressed={selected === profile.id} onClick={() => setSelected(profile.id)}>
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-[10px] font-semibold" aria-hidden="true">{initials(profile.full_name || profile.email)}</span>
          <span className="flex min-w-0 flex-1 flex-col">
            <strong className="truncate text-[13px] font-medium">{profile.full_name || t('Unnamed account')}</strong>
            <small className="truncate text-xs text-muted-foreground">{profile.email}</small>
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">{selected === profile.id ? t('Selected') : t('Select')}</span>
        </button>)}
      </div> : <p className={QUIET}>{t('No available account matches. The person must sign in to create a portal account first.')}</p>}
      <p className={cn(QUIET, 'text-xs')}>{t("Linking grants this account access to the person's applications, offers and employment tasks.")}</p>
      <Button type="button" size="sm" variant="outline" className="self-start" disabled={!selected || busy || saving} onClick={() => void link()}>
        {saving ? t('Linking…') : t('Link account →')}
      </Button>
    </>}
    {error && <ErrorText>{error}</ErrorText>}
  </div>;
}

function Applications({
  person,
  context,
  initialId,
  onOpenProfile
}: {
  person: Person;
  context: RecordContext;
  initialId?: string | null;
  onOpenProfile?: () => void;
}) {
  return <CandidateApplication person={person} context={context} initialId={initialId} onOpenProfile={onOpenProfile} records={application => <ApplicationDetail key={application.id} application={application} person={person} context={context} />} />;
}
export function Readiness({
  applicationId,
  stage,
  onLoaded
}: {
  applicationId: string;
  stage: string;
  onLoaded?: (ready: boolean) => void;
}) {
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    void loadRequirements(applicationId, stage).then(items => {
      if (!cancelled) {
        setRequirements(items);
        onLoaded?.(items.every(item => item.done));
      }
    }).catch(failure => {
      if (!cancelled) {
        setError(errorMessage(failure));
        onLoaded?.(false);
      }
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [applicationId, stage, onLoaded]);
  if (loading) return <p role="status" className={QUIET}>{t('Checking prerequisites…')}</p>;
  if (error) return <ErrorText>
    {error}
  </ErrorText>;
  if (!requirements.length) return <p className={QUIET}>{t('No additional prerequisites for this stage.')}</p>;
  return <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
    {requirements.map(requirement => <li key={requirement.key} className="flex items-start gap-2.5 text-sm">
      {requirement.done ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
      <span className="flex flex-col">
        {requirement.label}
        <small className="text-xs text-muted-foreground">
          {requirement.done ? ` ${t('Evidence recorded')}` : ` ${t('Evidence required')}`}
        </small>
      </span>
    </li>)}
  </ul>;
}
/** Read-only hire prerequisite for users who can't send contracts: is the contract signed in Youtrust? */
function ContractSigned({ applicationId }: { applicationId: string }) {
  const [signed, setSigned] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    void loadRequirements(applicationId, 'hire').then(items => {
      if (!cancelled) setSigned(items.find(item => item.key === 'signatures')?.done ?? false);
    }).catch(failure => {
      if (!cancelled) setError(errorMessage(failure));
    });
    return () => {
      cancelled = true;
    };
  }, [applicationId]);
  if (error) return <ErrorText>{error}</ErrorText>;
  if (signed === null) return <p role="status" className={QUIET}>{t('Checking the signature…')}</p>;
  return <p className="m-0 flex items-center gap-2.5 text-sm">
    {signed ? <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" /> : <Circle className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
    <span>{signed ? t('Signed in Youtrust') : t('Not signed yet. An admin sends the contract from this page.')}</span>
  </p>;
}
/** One record (interview, offer) inside an application section. */
function RecordCard({ title, meta, badges, children }: { title: ReactNode; meta?: ReactNode; badges?: ReactNode; children?: ReactNode }) {
  return <Card size="sm">
    <CardHeader>
      <CardHeading level={3} className="flex min-w-0 items-center gap-2">{title}</CardHeading>
      {meta && <CardDescription>{meta}</CardDescription>}
      {badges && <CardAction className="flex flex-wrap justify-end gap-1.5">{badges}</CardAction>}
    </CardHeader>
    {children && <CardContent className="flex flex-col gap-4 text-sm">{children}</CardContent>}
  </Card>;
}
function ApplicationDetail({
  application,
  person,
  context
}: {
  application: Application;
  person: Person;
  context: RecordContext;
}) {
  const {
    workspace,
    run,
    busy,
    reload
  } = context;
  const opportunity = workspace.opportunities.find(item => item.id === application.opportunity_id);
  const interviews = workspace.interviews.filter(interview => interview.application_id === application.id);
  const offers = workspace.offers.filter(offer => offer.application_id === application.id);
  const stageIndex = stages.indexOf(application.stage);
  const offerOpen = offers.some(offer => offer.status !== 'accepted' && offer.status !== 'declined' && offer.status !== 'cancelled' && offer.status !== 'expired') || (application.status === 'active' && application.stage === 'decision');
  const contractOpen = stageIndex >= stages.indexOf('offer') || offers.some(offer => offer.status === 'accepted');
  return <>
    <Section title={t("Interviews")} detail={t("Scheduling records the interview. Calendar invitations are sent manually.")}>
      {!interviews.length && <Empty>{t("No interview has been scheduled for this application.")}</Empty>}
      {interviews.map(interview => <RecordCard key={interview.id} title={t('{kind} interview', { kind: label(interview.kind) })} meta={`${formatDateTime(interview.scheduled_at)} · ${interview.panel}`} badges={<Tag>
          {label(interview.status)}
        </Tag>}>
        <p className="m-0">{interview.location || t('Location not set')} · {t('Invitation {status}', { status: label(interview.invitation_status) })}</p>
        {interview.notes && <p className="m-0 text-muted-foreground">
          {interview.notes}
        </p>}
        {interview.status === 'scheduled' && <Disclosure summary={t("Record interview outcome")}>
          <div className="flex flex-col gap-6">
            <Form run={run} busy={busy} button={t("Complete interview")} success={t("Interview and reviewed scorecard recorded.")} submit={data => ({
              kind: 'complete_interview',
              interview_id: interview.id,
              expected_version: interview.version,
              notes: text(data, 'notes'),
              scorecard: ['Technical skills', 'Communication', 'Motivation'].map((competency, index) => ({
                competency,
                rating: number(data, `rating_${index}`),
                evidence: text(data, `evidence_${index}`)
              }))
            })}>
              {['Technical skills', 'Communication', 'Motivation'].map((competency, index) => <div className="col-span-full grid gap-4 @md:grid-cols-[10rem_minmax(0,1fr)]" key={competency}>
                <Field name={`rating_${index}`} label={t('{competency} rating (1-5)', { competency: COMPETENCY_LABELS[competency] ?? competency })} type="number" min={1} max={5} required />
                <Field name={`evidence_${index}`} label={t('{competency} evidence', { competency: COMPETENCY_LABELS[competency] ?? competency })} required />
              </div>)}
              <Field name="notes" label={t("Interviewer notes")} type="textarea" required />
            </Form>
            <div className="border-t border-border pt-6">
              <Form run={run} busy={busy} button={t("Cancel interview")} success={t("Interview cancelled.")} submit={data => ({
                kind: 'cancel_interview',
                interview_id: interview.id,
                expected_version: interview.version,
                rationale: text(data, 'rationale')
              })}>
                <Field name="rationale" label={t("Cancellation reason")} required />
              </Form>
            </div>
          </div>
        </Disclosure>}
      </RecordCard>)}
      {/* Scheduling opens from the application header's Schedule interview button. */}
      <AiPanel person={person} workspace={workspace} run={run} reload={reload} application={application} kind="interview_prep" />
    </Section>
    <section aria-labelledby={`later-${application.id}`} className="flex min-w-0 flex-col rounded-xl border border-border bg-card px-5 pt-4 pb-1 text-card-foreground">
    <h2 id={`later-${application.id}`} className="label-mono m-0 pb-1 text-muted-foreground">{t("Later stages")}</h2>
    <LaterStage title={t("Employment offer")} status={offers.length ? tn(offers.length, '{count} offer · {status}', '{count} offers · {status}', { status: label(offers[offers.length - 1].status) }) : application.stage === 'decision' ? t('Ready to draft') : t('Opens at Decision, after the interview evidence')} open={offerOpen}>
      <p className={QUIET}>{t("Compensation and margin use deterministic calculations. Approvals use your actual permissions.")}</p>
      {offers.map(offer => <RecordCard key={offer.id} title={offer.title} badges={<Tag tone={offer.status === 'accepted' ? 'good' : ''}>
          {label(offer.status)}
        </Tag>}>
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 @xl:grid-cols-4">
          <Stat size="sm"><StatValue className="group-data-[size=sm]/stat:text-xl">€{formatNumber(offer.salary_monthly)}</StatValue><StatLabel>{t("Monthly salary")}</StatLabel></Stat>
          <Stat size="sm"><StatValue className="group-data-[size=sm]/stat:text-xl">€{offer.cjm}</StatValue><StatLabel>{t("Daily cost")}</StatLabel></Stat>
          <Stat size="sm"><StatValue className="group-data-[size=sm]/stat:text-xl">€{offer.target_tjm}</StatValue><StatLabel>{t("Target daily rate")}</StatLabel></Stat>
          <Stat size="sm"><StatValue className="group-data-[size=sm]/stat:text-xl">{offer.margin_pct.toFixed(1)}%</StatValue><StatLabel>{t("Gross margin")}</StatLabel></Stat>
        </div>
        <p className={QUIET}>{offer.contract_type} · {t("Valid until {date}", { date: date(offer.valid_until) })} · {t("Delivery {status}", { status: label(offer.delivery_status) })}</p>
        {['pending_approval', 'pending_direction'].includes(offer.status) && (offer.status !== 'pending_direction' || workspace.capabilities.approve_direction) && <Form run={run} busy={busy} button={offer.status === 'pending_direction' ? t('Record direction approval') : t('Approve offer')} success={t("Offer approval recorded.")} submit={data => ({
          kind: 'approve_offer',
          offer_id: offer.id,
          expected_version: offer.version,
          note: text(data, 'note')
        })}>
          <Field name="note" label={t("Approval rationale")} required />
        </Form>}
        {offer.status === 'pending_direction' && !workspace.capabilities.approve_direction && <p className={QUIET}>{t("Awaiting direction approval from an administrator.")}</p>}
        {offer.status === 'approved' && <Action run={run} disabled={busy} input={{
          kind: 'share_offer',
          offer_id: offer.id,
          expected_version: offer.version
        }} success={t("Offer published in the linked person's portal. External notification remains manual.")}>{t("Share in portal")}</Action>}
        {offer.status === 'shared' && <Form run={run} busy={busy} button={t("Record candidate response")} success={t("Candidate response recorded.")} submit={data => ({
          kind: 'respond_offer',
          offer_id: offer.id,
          expected_version: offer.version,
          response: text(data, 'response'),
          rationale: text(data, 'rationale')
        })}>
          <Field name="response" label={t("Candidate response")} options={options(['accepted', 'declined'])} required />
          <Field name="rationale" label={t("Response evidence")} type="textarea" required hint={t("Record when and how the candidate responded.")} />
        </Form>}
      </RecordCard>)}
      {!offers.length && <Empty>{t("No employment offer yet.")}</Empty>}
      {application.status === 'active' && application.stage !== 'decision' && !offers.length && <p className={QUIET}>{t("Complete the interview evidence and move to Decision before drafting an employment offer.")}</p>}
      {application.status === 'active' && application.stage === 'decision' && <Disclosure summary={t("Draft an employment offer")}>
        <Form run={run} busy={busy} button={t("Create offer draft")} success={t("Offer drafted for approval.")} submit={data => ({
          kind: 'create_offer',
          application_id: application.id,
          title: text(data, 'title'),
          contract_type: text(data, 'contract_type'),
          salary_monthly: number(data, 'salary_monthly'),
          cjm: number(data, 'cjm'),
          target_tjm: number(data, 'target_tjm'),
          valid_until: nullable(data, 'valid_until')
        })}>
          <Field name="title" label={t("Offer title")} value={opportunity?.title ?? ''} required />
          <Field name="contract_type" label={t("Contract type")} value="CDI" options={options(['CDI', 'CDD', 'Freelance', 'Internship', 'Apprenticeship'])} required />
          <Field name="salary_monthly" label={t("Monthly salary (€)")} type="number" min={0} step="0.01" required />
          <Field name="cjm" label={t("Fully loaded daily cost (€)")} type="number" min={1} step="0.01" required />
          <Field name="target_tjm" label={t("Target daily rate (€)")} type="number" min={1} step="0.01" value={opportunity?.target_tjm} required />
          <Field name="valid_until" label={t("Valid until")} type="date" />
        </Form>
      </Disclosure>}
    </LaterStage>
    <LaterStage title={t("Contract signature")} status={t("Signed in Youtrust once an offer is accepted")} open={contractOpen}>
      <p className={QUIET}>{t("The hiring contract for this application. Once signed in Youtrust, the person can be hired.")}</p>
      {workspace.capabilities.admin
        ? <PersonSignatures personId={person.id} person={{ name: person.full_name, email: person.email }} applicationId={application.id} />
        : <ContractSigned key={`signed-${workspace.events.length}`} applicationId={application.id} />}
    </LaterStage>
    {application.status === 'active' && <LaterStage title={t("Hire and start preboarding")} status={t("Check the prerequisites and confirm the start date")} open={application.stage === 'contract'}>
      <p className={QUIET}>{t("The person keeps all prior applications and employment periods.")}</p>
      <div className="grid items-start gap-4 @3xl:grid-cols-[16rem_minmax(0,1fr)]">
        <Card size="sm">
          <CardHeader>
            <CardHeading level={3}>{t("Prerequisites")}</CardHeading>
          </CardHeader>
          <CardContent>
            <Readiness key={`hire-${workspace.events.length}`} applicationId={application.id} stage="hire" />
          </CardContent>
        </Card>
        <Card size="sm">
          <CardContent>
            <Form run={run} busy={busy} button={t("Confirm hire")} success={t("Hire recorded and preboarding plan created.")} submit={data => ({
              kind: 'hire',
              application_id: application.id,
              expected_version: application.version,
              start_date: text(data, 'start_date'),
              role: text(data, 'role'),
              manager_email: text(data, 'manager_email'),
              parrain: text(data, 'parrain'),
              probation_end: nullable(data, 'probation_end')
            })}>
              <Field name="role" label={t("Employment role")} value={opportunity?.title ?? person.headline} required />
              <Field name="start_date" label={t("Start date")} type="date" required />
              <Field name="manager_email" label={t("Manager email")} type="email" />
              <Field name="parrain" label={t("Buddy")} />
              <Field name="probation_end" label={t("Probation end date")} type="date" />
            </Form>
          </CardContent>
        </Card>
      </div>
    </LaterStage>}
    </section>
  </>;
}
/** One later stage of an application (offer, contract, hire): a row that opens when it becomes relevant. */
function LaterStage({ title, status, open, children }: { title: string; status: string; open: boolean; children: ReactNode }) {
  return <details open={open || undefined} className="group/stage border-t border-border">
    <summary className="flex cursor-pointer list-none items-center gap-3 py-3.5 select-none outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h3 className="m-0 text-sm font-medium">{title}</h3>
        <span className="text-[13px] text-muted-foreground">{status}</span>
      </div>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open/stage:rotate-90" aria-hidden="true" />
    </summary>
    <div className="flex min-w-0 flex-col gap-4 pb-5">{children}</div>
  </details>;
}
function Employments({
  person,
  context,
  initialId
}: {
  person: Person;
  context: RecordContext;
  initialId?: string | null;
}) {
  const employees = context.workspace.employees.filter(employee => employee.person_id === person.id).sort((a, b) => b.start_date.localeCompare(a.start_date));
  const [selected, setSelected] = useState(initialId ?? employees[0]?.id ?? '');
  const current = employees.find(employee => employee.id === selected) ?? employees[0];
  if (!current) return <>
    <Empty>{t("No employment period yet. Complete hiring from an application to begin preboarding, or engage the person directly.")}</Empty>
    <EngageDirectly person={person} context={context} />
  </>;
  return <>
    <EmploymentDetail key={current.id} person={person} employee={current} periods={employees} onSelectPeriod={setSelected} context={context} />
    {employees.every(employee => employee.status === 'ended') && <EngageDirectly person={person} context={context} />}
  </>;
}
/** Direct engagement — record an employment period without the application
    pipeline, e.g. engaging a talent-pool freelancer straight onto a project.
    Gated to recruiters; the rationale lands in the audit log. */
function EngageDirectly({
  person,
  context
}: {
  person: Person;
  context: RecordContext;
}) {
  const {
    workspace,
    run,
    busy
  } = context;
  if (!workspace.capabilities.recruit) return null;
  return <Disclosure summary={t("Engage directly (no application)")}>
    <div className="flex flex-col gap-4">
      <p className={QUIET}>{t("For people hired outside the pipeline (freelancers, direct contracts). Skips offers and contracts. An optional rationale is recorded as audit evidence.")}</p>
      <Form run={run} busy={busy} button={t("Record engagement")} success={t("Engagement recorded. The person can be staffed on projects right away.")} submit={data => {
        const contractType = text(data, 'contract_type');
        const dailyRateText = text(data, 'daily_rate');
        return {
          kind: 'engage_person' as const,
          person_id: person.id,
          role: text(data, 'role'),
          contract_type: contractType,
          start_date: text(data, 'start_date'),
          manager_email: text(data, 'manager_email'),
          rationale: text(data, 'rationale'),
          ...(contractType === 'Freelance' && dailyRateText ? { daily_rate: Number(dailyRateText) } : {})
        };
      }}>
        <Field name="role" label={t("Engagement role")} value={person.headline} required />
        <Field name="contract_type" label={t("Contract type")} value="Freelance" options={options(['Freelance', 'CDI', 'CDD', 'Internship', 'Apprenticeship'])} required />
        <Field name="daily_rate" label={t("Daily rate (TJM, €/day)")} type="number" min={0} step="0.01" hint={t("Freelance only: recorded as the first daily-rate entry in the compensation history.")} />
        <Field name="start_date" label={t("Start date")} type="date" value={today()} required />
        <Field name="manager_email" label={t("Manager email")} type="email" />
        <Field name="rationale" label={t("Engagement rationale")} type="textarea" hint={t("Optional. Why this person is engaged without the application pipeline.")} />
      </Form>
    </div>
  </Disclosure>;
}
/** One Employment-tab section: a card whose header carries the section title,
   its one-line rationale and any side controls (period picker, notes). */
function EmpSection({
  title,
  detail,
  rail,
  children
}: {
  title: string;
  detail?: string;
  rail?: ReactNode;
  children: ReactNode;
}) {
  return <Card>
    <CardHeader>
      <CardHeading>{title}</CardHeading>
      {detail && <CardDescription className="max-w-prose">{detail}</CardDescription>}
      {rail && <CardAction className="max-w-[16rem]">{rail}</CardAction>}
    </CardHeader>
    <CardContent className="flex min-w-0 flex-col gap-4">{children}</CardContent>
  </Card>;
}
/** Compact journey-task composer — one row (title, phase, due date,
   Add) instead of the full field grid. The owner defaults to the signed-in
   recruiter and new tasks are required, matching journey enforcement. */
function TaskComposer({
  employee,
  context
}: {
  employee: Employee;
  context: RecordContext;
}) {
  const {
    run,
    busy,
    actorEmail
  } = context;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const retry = useRetryCommand();
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const title = text(data, 'title');
    if (!title || saving) return;
    setSaving(true);
    setError('');
    try {
      await run(retry.prepare({
        kind: 'save_task',
        employee_id: employee.id,
        title,
        phase: text(data, 'phase') as JourneyTask['phase'],
        assignee: actorEmail,
        due_date: nullable(data, 'due_date'),
        required: true
      }), t('Journey task added.'));
      retry.complete();
      form.reset();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }
  return <div className="flex flex-col gap-1.5">
    <form className="flex flex-wrap items-center gap-2" onSubmit={event => void onSubmit(event)}>
      <Input name="title" placeholder={t("Add a task…")} aria-label={t("New task")} required maxLength={300} className="min-w-48 flex-[1_1_14rem]" />
      <NativeSelect name="phase" defaultValue="onboarding" aria-label={t("Phase")}>
        {(['preboarding', 'onboarding', 'probation'] as const).map(phase => <NativeSelectOption key={phase} value={phase}>
          {label(phase)}
        </NativeSelectOption>)}
      </NativeSelect>
      <Input name="due_date" type="date" aria-label={t("Due date")} className="w-auto" />
      <Button type="submit" disabled={busy || saving}>
        {saving ? t('Adding…') : t('Add')}
      </Button>
    </form>
    <p className={cn(QUIET, 'text-xs')}>{t('Owner: {email} · Required', { email: actorEmail })}</p>
    {error && <ErrorText>
      {error}
    </ErrorText>}
  </div>;
}
/** Round completion check at the start of a task row. */
function TaskCheck({ done, ...props }: { done: boolean } & React.ComponentProps<'button'>) {
  return <button type="button" className={cn('grid size-[22px] shrink-0 cursor-pointer place-items-center rounded-full border p-0 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-default', done ? 'border-foreground bg-foreground text-background' : 'border-input text-transparent enabled:hover:border-foreground enabled:hover:text-foreground')} {...props}>
    <Check className="size-3" aria-hidden="true" />
  </button>;
}
/** Empty line inside an Employment section, with an optional action. */
function EmpEmpty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
    <span>{children}</span>
    {action}
  </div>;
}
export function EmploymentDetail({
  person,
  employee,
  periods,
  onSelectPeriod,
  context
}: {
  person: Person;
  employee: Employee;
  periods?: Employee[];
  onSelectPeriod?: (id: string) => void;
  context: RecordContext;
}) {
  const {
    workspace,
    run,
    busy,
    reload
  } = context;
  const tasks = workspace.tasks.filter(task => task.employee_id === employee.id);
  const freelance = employee.contract_type === 'Freelance';
  const salaries = workspace.salaries.filter(entry => entry.employee_id === employee.id).sort((a, b) => b.start_date.localeCompare(a.start_date));
  const reviews = workspace.reviews.filter(review => review.employee_id === employee.id);
  const exit = workspace.exits.find(record => record.employee_id === employee.id);
  const ended = employee.status === 'ended';
  const canEdit = !ended && workspace.capabilities.recruit;
  const [editingPeople, setEditingPeople] = useState(false);
  const [editingContract, setEditingContract] = useState(false);
  const [editingNationality, setEditingNationality] = useState(false);
  const [completingTaskId, setCompletingTaskId] = useState('');
  const [editingTaskId, setEditingTaskId] = useState('');
  const [recordingReviewId, setRecordingReviewId] = useState('');
  const [addingSalary, setAddingSalary] = useState(false);
  const [editingSalaryId, setEditingSalaryId] = useState('');
  const [schedulingReview, setSchedulingReview] = useState(false);
  const [startingExit, setStartingExit] = useState(false);
  const [cancellingHire, setCancellingHire] = useState(false);
  const completeCount = tasks.filter(task => task.completed_at).length;
  const periodRail = periods && onSelectPeriod ? <UiField className="gap-1">
    <FieldLabel htmlFor={`period-${employee.id}`} className="text-xs font-normal text-muted-foreground">{t("Period")}</FieldLabel>
    <NativeSelect id={`period-${employee.id}`} size="sm" value={employee.id} onChange={event => onSelectPeriod(event.target.value)} aria-label={t("Employment period")}>
      {periods.map(period => <NativeSelectOption value={period.id} key={period.id}>
        {period.end_date ? t('{start} to {end}', { start: date(period.start_date), end: date(period.end_date) }) : t('{start} to present', { start: date(period.start_date) })}
      </NativeSelectOption>)}
    </NativeSelect>
  </UiField> : undefined;
  const change = (onClick: () => void) => canEdit && <Button type="button" variant="ghost" size="xs" onClick={onClick}>
    {t('Change')}
  </Button>;
  const assign = (onClick: () => void, caption: string) => <Button type="button" variant="outline" size="xs" onClick={onClick}>
    <Plus data-icon="inline-start" aria-hidden="true" />
    {caption}
  </Button>;
  const managerBuddy = (value: string, emptyLabel: string) => value ? <span className="inline-flex flex-wrap items-center gap-1.5">
      {value}
      {change(() => setEditingPeople(open => !open))}
    </span> : canEdit ? assign(() => setEditingPeople(open => !open), emptyLabel) : t('Not set');
  return <>
    <EmpSection title={t("Employment")} rail={periodRail}>
      <dl className="m-0 grid gap-x-6 gap-y-5 [grid-template-columns:repeat(auto-fill,minmax(11rem,1fr))]">
        <Fact term={t("Status")}>
          <Tag tone={ended ? 'quiet' : 'good'}>
            {label(employee.status)}
          </Tag>
        </Fact>
        <Fact term={t("Matricule")} mono>{workspace.capabilities.recruit ? <MatriculeEdit key={employee.id + employee.matricule} employeeId={employee.id} current={employee.matricule} onSaved={reload} /> : employee.matricule}</Fact>
        <Fact term={t("Contract")}>{employee.contract_type ? <span className="inline-flex flex-wrap items-center gap-1.5">
            {label(employee.contract_type)}
            {change(() => setEditingContract(open => !open))}
          </span> : canEdit ? assign(() => setEditingContract(open => !open), t('Set contract')) : t('Not recorded')}</Fact>
        <Fact term={t("Nationality")}>{employee.nationality ? <span className="inline-flex flex-wrap items-center gap-1.5">
            {countryName(employee.nationality)}
            {needsResidencePermit(employee.nationality) && <Tag>{t("Titre de séjour required")}</Tag>}
            {change(() => setEditingNationality(open => !open))}
          </span> : canEdit ? assign(() => setEditingNationality(open => !open), t('Set nationality')) : t('Not recorded')}</Fact>
        <Fact term={t("Entry date")}>{date(employee.start_date)}</Fact>
        <Fact term={t("Onboarding")}>{employee.onboarding_completed_at ? t('Completed {date}', { date: date(employee.onboarding_completed_at) }) : employee.status === 'preboarding' ? t('Not started') : t('In progress')}</Fact>
        <Fact term={t("Probation")}>{employee.probation_end ? `${label(employee.probation_status)} · ${date(employee.probation_end)}` : label(employee.probation_status)}</Fact>
        <Fact term={t("Manager")}>{managerBuddy(employee.manager_email, t('Assign manager'))}</Fact>
        <Fact term={t("Buddy")}>{managerBuddy(employee.parrain, t('Assign buddy'))}</Fact>
      </dl>
      {!ended && <div className="flex flex-wrap items-start gap-2 border-t border-border pt-4">
        {employee.status === 'preboarding' && <Action run={run} disabled={busy} input={{
          kind: 'start_onboarding',
          employee_id: employee.id,
          expected_version: employee.version
        }} success={t("Onboarding started.")}>{t("Start onboarding")}</Action>}
        {employee.status !== 'preboarding' && !employee.onboarding_completed_at && <Action run={run} disabled={busy} input={{
          kind: 'complete_onboarding',
          employee_id: employee.id,
          expected_version: employee.version
        }} success={t("Onboarding completed. Probation remains a separate decision.")}>{t("Complete onboarding")}</Action>}
        {employee.status === 'preboarding' && <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setCancellingHire(open => !open)}>
          {t("Cancel hire (candidate renounced)")}
        </Button>}
      </div>}
      {editingPeople && canEdit && <div className={ROW_FORM}><Form run={run} busy={busy} button={t("Save manager and buddy")} success={t("Manager and buddy updated.")} submit={data => ({
        kind: 'update_employment',
        employee_id: employee.id,
        expected_version: employee.version,
        manager_email: text(data, 'manager_email'),
        parrain: text(data, 'parrain')
      })}>
        <Field name="manager_email" label={t("Manager email")} type="email" value={employee.manager_email} />
        <Field name="parrain" label={t("Buddy")} value={employee.parrain} />
      </Form></div>}
      {editingContract && canEdit && <div className={ROW_FORM}><Form run={run} busy={busy} button={t("Save contract")} success={t("Contract type updated.")} submit={data => ({
        kind: 'update_employment',
        employee_id: employee.id,
        expected_version: employee.version,
        contract_type: text(data, 'contract_type')
      })}>
        <Field name="contract_type" label={t("Contract type")} value={employee.contract_type || 'CDI'} options={options(['CDI', 'CDD', 'Freelance', 'Internship', 'Apprenticeship'])} required />
      </Form></div>}
      {editingNationality && canEdit && <div className={ROW_FORM}><Form run={run} busy={busy} button={t("Save nationality")} success={t("Nationality updated.")} submit={data => ({
        kind: 'update_employment',
        employee_id: employee.id,
        expected_version: employee.version,
        nationality: text(data, 'nationality')
      })}>
        <SearchField name="nationality" label={t("Nationality")} value={employee.nationality} options={countryOptions} placeholder={t("Search a country…")} hint={t("Outside the EU, EEA and Switzerland, a titre de séjour becomes a required document.")} />
      </Form></div>}
      {cancellingHire && employee.status === 'preboarding' && <div className={ROW_FORM}><Form run={run} busy={busy} title={t("Cancel hire")} button={t("Cancel hire")} success={t("Hire cancelled. Employment closed, application withdrawn and commitments released.")} submit={data => ({
        kind: 'cancel_hire',
        employee_id: employee.id,
        expected_version: employee.version,
        rationale: text(data, 'rationale')
      })}>
        <Field name="rationale" label={t("Renunciation rationale")} type="textarea" required />
      </Form></div>}
    </EmpSection>
    {workspace.capabilities.recruit && <EmpSection title={t("Documents")} detail={ended
      ? t('Documents kept from this employment. Nothing is required any more.')
      : !employee.contract_type
        ? needsResidencePermit(employee.nationality)
          ? t('Required for this employment and a non-EU nationality. Identity and social-security files are stored in the HR-only Drive folder.')
          : t('Required for this employment. Identity and social-security files are stored in the HR-only Drive folder.')
        : needsResidencePermit(employee.nationality)
          ? t('Required for {contract} and a non-EU nationality. Identity and social-security files are stored in the HR-only Drive folder.', { contract: label(employee.contract_type) })
          : t('Required for {contract}. Identity and social-security files are stored in the HR-only Drive folder.', { contract: label(employee.contract_type) })}>
      {!ended && <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><Lock className="size-3.5" aria-hidden="true" /> {t("Visible to the employee, HR and admins")}</span>
        <span className="inline-flex items-center gap-1.5"><Eye className="size-3.5" aria-hidden="true" /> {t("Every view and download is logged")}</span>
      </div>}
      <DocumentsPanel
        owner={{ kind: 'person', id: employee.person_id }}
        title=""
        requirements={ended ? [] : [employee.contract_type, ...(needsResidencePermit(employee.nationality) ? ['non_eu'] : [])].filter(Boolean)}
        excludeTypeCodes={[...(freelance ? [] : COMPANY_DOC_TYPES), 'PAYSLIP']}
        hideFiledTypeCodes={['PAYSLIP']}
      />
    </EmpSection>}
    {workspace.capabilities.admin && <EmpSection title={t("Contracts & signatures")} detail={t("Contracts sent for e-signature through Youtrust. Signed copies are filed in Documents.")}>
      <PersonSignatures personId={employee.person_id} person={{ name: person.full_name, email: person.email }} />
    </EmpSection>}
    {workspace.capabilities.recruit && !freelance && <EmpSection title={t("Payslips")} detail={t("Silae payslips filed for this person, newest first.")}>
      <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/30 p-3.5">
        <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
        <div className="flex flex-col gap-0.5">
          <strong className="text-sm font-medium">{t("Visible to the employee, HR and admins")}</strong>
          <span className="text-[13px] text-muted-foreground">{t("Every view and download is logged against your name.")}</span>
        </div>
      </div>
      <PersonPayslips personId={employee.person_id} personName={person.full_name} onChanged={reload} />
    </EmpSection>}
    <EmpSection title={freelance ? t('Daily rate (TJM)') : t('Salary')} detail={freelance ? t('Dated daily-rate history. A new entry closes the previous one the day before it starts; freelance engagements and hires seed the first entry.') : t('Dated monthly salary history. A new entry closes the previous one the day before it starts; hiring seeds the first entry from the accepted offer.')}>
      {!salaries.length && <EmpEmpty>{freelance ? t('No daily rate recorded') : t('No salary recorded')}</EmpEmpty>}
      {!!salaries.length && <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
        {salaries.map(entry => {
          const editing = editingSalaryId === entry.id;
          return <li key={entry.id} className={ROW}>
            <div className={ROW_MAIN}>
              <span className={cn(ROW_TITLE, 'num')}>
                €{formatNumber((entry.rate_kind === 'daily' ? entry.daily_rate : entry.salary_monthly) ?? 0)} / {entry.rate_kind === 'daily' ? t('day') : t('month')}
              </span>
              <span className={ROW_META}>
                {entry.end_date ? t('{start} to {end}', { start: date(entry.start_date), end: date(entry.end_date) }) : t('{start} to ongoing', { start: date(entry.start_date) })}
                {entry.rationale ? ` · ${entry.rationale}` : ''}
              </span>
            </div>
            {!entry.end_date && <Tag tone="good">{t("Current")}</Tag>}
            {canEdit && <Button type="button" variant="ghost" size="xs" onClick={() => {
              setEditingSalaryId(editing ? '' : entry.id);
              setAddingSalary(false);
            }}>
              {editing ? t('Close') : t('Edit')}
            </Button>}
            {editing && canEdit && <div className={ROW_FORM}>
              <Form run={run} busy={busy} button={t("Save entry")} success={t("Entry updated.")} submit={data => ({
                kind: 'save_salary',
                employee_id: employee.id,
                salary_id: entry.id,
                expected_version: entry.version,
                rate_kind: entry.rate_kind,
                salary_monthly: entry.rate_kind === 'daily' ? undefined : number(data, 'salary_monthly'),
                daily_rate: entry.rate_kind === 'daily' ? number(data, 'daily_rate') : undefined,
                start_date: text(data, 'start_date'),
                end_date: nullable(data, 'end_date'),
                rationale: text(data, 'rationale')
              })}>
                <Field name={entry.rate_kind === 'daily' ? 'daily_rate' : 'salary_monthly'} label={entry.rate_kind === 'daily' ? t('Daily rate (TJM, €)') : t('Monthly salary (€)')} type="number" min={0} step="0.01" value={(entry.rate_kind === 'daily' ? entry.daily_rate : entry.salary_monthly) ?? undefined} required />
                <Field name="start_date" label={t("Effective from")} type="date" value={entry.start_date} required />
                <Field name="end_date" label={t("Effective until (empty = ongoing)")} type="date" value={entry.end_date} />
                <Field name="rationale" label={t("Change rationale")} type="textarea" required />
              </Form>
            </div>}
          </li>;
        })}
      </ul>}
      {canEdit && !addingSalary && <div>{assign(() => {
        setAddingSalary(true);
        setEditingSalaryId('');
      }, freelance ? t('Record rate change') : t('Record salary change'))}</div>}
      {canEdit && addingSalary && <div className={ROW_FORM}><Form run={run} busy={busy} button={t("Record change")} success={t("Change recorded.")} submit={data => ({
        kind: 'save_salary',
        employee_id: employee.id,
        rate_kind: freelance ? 'daily' : 'monthly',
        salary_monthly: freelance ? undefined : number(data, 'salary_monthly'),
        daily_rate: freelance ? number(data, 'daily_rate') : undefined,
        start_date: text(data, 'start_date'),
        rationale: text(data, 'rationale')
      })}>
        <Field name={freelance ? 'daily_rate' : 'salary_monthly'} label={freelance ? t('Daily rate (TJM, €)') : t('Monthly salary (€)')} type="number" min={0} step="0.01" required />
        <Field name="start_date" label={t("Effective from")} type="date" value={today()} required />
        <Field name="rationale" label={t("Rationale")} type="textarea" hint={t("Raise, correction, indexation. Recorded as audit evidence.")} />
      </Form></div>}
    </EmpSection>
    <EmpSection title={t("Journey checklist")} detail={tasks.length ? t('{done} of {total} complete. Required tasks are enforced when the journey closes.', { done: completeCount, total: tasks.length }) : t('Required tasks are enforced when the journey closes.')}>
      {!tasks.length && <EmpEmpty>{t("No tasks yet")}</EmpEmpty>}
      {!!tasks.length && <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
        {tasks.map(task => {
          const overdue = !task.completed_at && !!task.due_date && task.due_date < today();
          const completing = completingTaskId === task.id;
          const editing = editingTaskId === task.id;
          return <li key={task.id} className={ROW}>
            <TaskCheck done={!!task.completed_at} aria-label={task.completed_at ? t('{title}, completed', { title: task.title }) : t('Complete {title}', { title: task.title })} aria-expanded={completing} disabled={ended || !!task.completed_at} onClick={() => {
              setCompletingTaskId(completing ? '' : task.id);
              setEditingTaskId('');
            }} />
            <div className={ROW_MAIN}>
              <span className={cn(ROW_TITLE, task.completed_at && 'text-muted-foreground line-through decoration-foreground/30')}>
                {task.title}
              </span>
              <span className={ROW_META}>
                {label(task.phase)} · {task.assignee || t('Unassigned')} · {task.due_date ? t('Due {date}', { date: date(task.due_date) }) : t('No due date')}
                {task.dependency_id && ` · ${t('After {task}', { task: tasks.find(item => item.id === task.dependency_id)?.title ?? t('another task') })}`}
              </span>
              {task.evidence && <span className={ROW_META}>
                {task.evidence}
              </span>}
            </div>
            <span className="flex flex-wrap items-center gap-1.5">
              {task.required && <Tag>{t('Required')}</Tag>}
              <Tag tone={task.completed_at ? 'good' : overdue ? 'urgent' : 'quiet'}>
                {task.completed_at ? t('Complete||task') : overdue ? t('Overdue') : t('Open||status')}
              </Tag>
            </span>
            {!task.completed_at && canEdit && <Button type="button" variant="ghost" size="xs" onClick={() => {
              setEditingTaskId(editing ? '' : task.id);
              setCompletingTaskId('');
            }}>
              {editing ? t('Close') : t('Edit')}
            </Button>}
            {completing && canEdit && <div className={ROW_FORM}>
              <Form run={run} busy={busy} button={t("Complete task")} success={t("Task evidence recorded.")} submit={data => ({
                kind: 'complete_task',
                task_id: task.id,
                expected_version: task.version,
                evidence: text(data, 'evidence')
              })}>
                <Field name="evidence" label={t("Completion evidence")} value={task.evidence} required />
              </Form>
            </div>}
            {editing && canEdit && <div className={ROW_FORM}>
              <Form run={run} busy={busy} button={t("Save task changes")} success={t("Task ownership and schedule updated.")} submit={data => ({
                kind: 'save_task',
                employee_id: employee.id,
                task_id: task.id,
                expected_version: task.version,
                title: text(data, 'title'),
                phase: text(data, 'phase'),
                assignee: text(data, 'assignee'),
                due_date: nullable(data, 'due_date'),
                dependency_id: nullable(data, 'dependency_id'),
                required: checked(data, 'required'),
                evidence: text(data, 'evidence')
              })}>
                <Field name="title" label={t("Task title")} value={task.title} required />
                <Field name="phase" label={t("Phase")} value={task.phase} options={options(['preboarding', 'onboarding', 'probation'])} required />
                <Field name="assignee" label={t("Task owner")} value={task.assignee} required />
                <Field name="due_date" label={t("Due date")} type="date" value={task.due_date} />
                <Field name="dependency_id" label={t("Depends on task")} value={task.dependency_id} options={tasks.filter(item => item.id !== task.id).map(item => ({
                  value: item.id,
                  label: item.title
                }))} />
                <CheckField name="required" defaultChecked={task.required} className="self-end pb-2">
                  {t("Required before completion")}
                </CheckField>
                <Field name="evidence" label={t("Progress evidence")} type="textarea" value={task.evidence} />
              </Form>
            </div>}
          </li>;
        })}
      </ul>}
      {canEdit && <TaskComposer employee={employee} context={context} />}
      {canEdit && <AiPanel person={person} employee={employee} workspace={workspace} run={run} reload={reload} kind="onboarding_plan" bare cta={t("Draft plan with AI")} />}
    </EmpSection>
    <EmpSection title={t("Reviews")} detail={t("A held review records the outcome. Onboarding alone doesn't confirm probation.")}>
      {!reviews.length && <EmpEmpty action={!ended && <Button type="button" variant="outline" size="sm" onClick={() => setSchedulingReview(open => !open)}>
          {t('Schedule review')}
        </Button>}>{t("No reviews scheduled")}</EmpEmpty>}
      {!!reviews.length && <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
        {reviews.map(review => {
          const recording = recordingReviewId === review.id;
          return <li key={review.id} className={ROW}>
            <div className={ROW_MAIN}>
              <span className={ROW_TITLE}>
                {t('{kind} review', { kind: label(review.kind) })}
              </span>
              <span className={ROW_META}>
                {review.status === 'held' && review.held_at ? t('Held {date}', { date: date(review.held_at) }) : t('Due {date}', { date: date(review.due_date) })}
              </span>
              {review.status === 'held' && <span className={ROW_META}>
                {label(review.outcome)} · {review.rationale}
              </span>}
            </div>
            <Tag tone={review.status === 'held' ? 'good' : 'quiet'}>
              {label(review.status)}
            </Tag>
            {!ended && review.status !== 'held' && <Button type="button" variant="ghost" size="xs" onClick={() => setRecordingReviewId(recording ? '' : review.id)}>
              {recording ? t('Close') : t('Record outcome')}
            </Button>}
            {recording && review.status !== 'held' && !ended && <div className={ROW_FORM}>
              <Form run={run} busy={busy} button={t("Record held review")} success={t("Review decision recorded.")} submit={data => ({
                kind: 'record_review',
                review_id: review.id,
                expected_version: review.version,
                outcome: text(data, 'outcome'),
                rationale: text(data, 'rationale'),
                probation_end: nullable(data, 'probation_end')
              })}>
                <Field name="outcome" label={t("Outcome")} options={options(review.kind === 'probation' ? ['confirmed', 'extended', 'ended'] : ['met_expectations', 'exceeded_expectations', 'development_needed'])} required />
                <Field name="probation_end" label={t("New probation end, when extended")} type="date" />
                <Field name="rationale" label={t("Decision and evidence")} type="textarea" required />
              </Form>
            </div>}
          </li>;
        })}
      </ul>}
      {!!reviews.length && !ended && <div>
        <Button type="button" variant="outline" size="sm" onClick={() => setSchedulingReview(open => !open)}>
          {t('Schedule review')}
        </Button>
      </div>}
      {schedulingReview && !ended && <div className={ROW_FORM}><Form run={run} busy={busy} button={t("Schedule review")} success={t("Review scheduled.")} submit={data => ({
        kind: 'schedule_review',
        employee_id: employee.id,
        review_kind: text(data, 'review_kind'),
        due_date: text(data, 'due_date')
      })}>
        <Field name="review_kind" label={t("Review type")} value="probation" options={options(['probation', 'annual'])} required />
        <Field name="due_date" label={t("Due date")} type="date" value={employee.probation_end} required />
      </Form></div>}
    </EmpSection>
    <EmpSection title={exit ? t('Departure and handover') : t('Offboarding||section')} detail={t("Closes assignments and keeps the employment period on record.")}>
      {!exit && <>
        <EmpEmpty action={!ended && <Button type="button" variant="ghost" size="sm" onClick={() => setStartingExit(open => !open)}>
            {t("Start exit workflow →")}
          </Button>}>{t("No exit in progress")}</EmpEmpty>
        {startingExit && !ended && <div className={ROW_FORM}><Form run={run} busy={busy} button={t("Open offboarding")} success={t("Offboarding opened and employment state updated.")} submit={data => ({
          kind: 'open_exit',
          employee_id: employee.id,
          expected_version: employee.version,
          exit_kind: text(data, 'exit_kind'),
          exit_date: text(data, 'exit_date'),
          notice_end: nullable(data, 'notice_end'),
          rationale: text(data, 'rationale')
        })}>
          <Field name="exit_kind" label={t("Exit type")} options={options(['resignation', 'rupture_conventionnelle', 'dismissal', 'probation_end', 'cdd_end', 'internship_end'])} required />
          <Field name="exit_date" label={t("Exit date")} type="date" required />
          <Field name="notice_end" label={t("Notice end")} type="date" />
          <Field name="rationale" label={t("Reason")} type="textarea" required />
        </Form></div>}
      </>}
      {exit && <>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3 text-sm">
          <span>
            {label(exit.kind)} · {date(exit.exit_date)}
          </span>
          <Tag tone={exit.status === 'completed' ? 'good' : 'quiet'}>
            {label(exit.status)}
          </Tag>
        </div>
        {exit.status === 'completed' && <>
          <p className="m-0 text-sm whitespace-pre-wrap">
            {exit.handover_plan}
          </p>
          <p className={QUIET}>
            {exit.rehire_eligible === null ? t('Rehire not assessed') : exit.rehire_eligible ? t('Rehire eligible') : t('Rehire ineligible')} · {exit.rehire_rationale}
          </p>
        </>}
        {exit.status === 'open' && <>
          <Form key={`exit-${exit.id}`} run={run} busy={busy} title={t("Exit details")} button={t("Save exit details")} success={t("Exit details saved.")} submit={data => ({
            kind: 'save_exit',
            exit_id: exit.id,
            expected_version: exit.version,
            handover_plan: text(data, 'handover_plan'),
            successor: text(data, 'successor'),
            exit_interview: text(data, 'exit_interview'),
            rehire_eligible: text(data, 'rehire_eligible') === '' ? null : text(data, 'rehire_eligible') === 'yes',
            rehire_rationale: text(data, 'rehire_rationale')
          })}>
            <Field name="handover_plan" label={t("Handover plan")} type="textarea" value={exit.handover_plan} required />
            <Field name="successor" label={t("Handover recipient")} value={exit.successor} />
            <Field name="exit_interview" label={t("Exit interview notes")} type="textarea" value={exit.exit_interview} />
            <Field name="rehire_eligible" label={t("Rehire decision")} value={exit.rehire_eligible === null ? '' : exit.rehire_eligible ? 'yes' : 'no'} options={[{
              value: 'yes',
              label: t('Eligible')
            }, {
              value: 'no',
              label: t('Ineligible')
            }]} />
            <Field name="rehire_rationale" label={t("Rehire rationale")} type="textarea" value={exit.rehire_rationale} />
          </Form>
          <ul className="m-0 flex list-none flex-col divide-y divide-border border-t border-border p-0">
            {workspace.exitItems.filter(item => item.offboarding_id === exit.id).map(item => <li className={ROW} key={item.id}>
              {/* Status mark only: completing goes through the form below. */}
              <span className={cn('grid size-[22px] shrink-0 place-items-center rounded-full border', item.completed_at ? 'border-foreground bg-foreground text-background' : 'border-input text-transparent')} role="img" aria-label={item.completed_at ? t('{title}, completed', { title: item.title }) : t('{title}, open', { title: item.title })}>
                <Check className="size-3" aria-hidden="true" />
              </span>
              <div className={ROW_MAIN}>
                <span className={cn(ROW_TITLE, item.completed_at && 'text-muted-foreground line-through decoration-foreground/30')}>
                  {item.title}
                </span>
              </div>
              <Tag tone={item.completed_at ? 'good' : 'quiet'}>
                {item.completed_at ? t('Complete||task') : item.required ? t('Required') : t('Optional')}
              </Tag>
              {!item.completed_at && <div className={ROW_FORM}>
                <Form run={run} busy={busy} button={t("Complete exit task")} success={t("Exit task completed.")} submit={() => ({
                  kind: 'complete_exit_item',
                  item_id: item.id,
                  expected_version: item.version
                })}>
                  <p className={cn(QUIET, 'col-span-full')}>{t('Mark this task as done when completed.')}</p>
                </Form>
              </div>}
            </li>)}
          </ul>
          <Disclosure summary={t("Add an exit task")}>
            <Form run={run} busy={busy} button={t("Add exit task")} success={t("Exit task added.")} submit={data => ({
              kind: 'save_exit_item',
              exit_id: exit.id,
              title: text(data, 'title'),
              required: checked(data, 'required')
            })}>
              <Field name="title" label={t("Task")} required />
              <CheckField name="required" defaultChecked className="self-end pb-2">
                {t("Required before closing exit")}
              </CheckField>
            </Form>
          </Disclosure>
          <AiPanel person={person} employee={employee} workspace={workspace} run={run} reload={reload} kind="handover" bare cta={t("Draft handover")} />
          <p className={QUIET}>
            {t("Complete required tasks, record a handover and a rehire decision before closing. Existing assignments will end at the exit date.")}
          </p>
          <div>
            <Action run={run} disabled={busy} input={{
              kind: 'complete_exit',
              exit_id: exit.id,
              expected_version: exit.version
            }} success={t("Exit completed. Assignments ended and the person remains in Alumni.")}>{t("Complete exit")}</Action>
          </div>
        </>}
      </>}
    </EmpSection>
  </>;
}
/* Working days (Mon–Fri) inside a range, as ISO strings. Bounded so a
   malformed range can never spin the staffing panel. */
const workingDaysBetween = (from: string, to: string) => {
  const days: string[] = [];
  if (!from || !to || from > to) return days;
  const cursor = new Date(`${from}T12:00:00`);
  const last = new Date(`${to}T12:00:00`);
  for (let guard = 0; guard < 1500 && cursor <= last; guard += 1) {
    const weekday = cursor.getDay();
    if (weekday !== 0 && weekday !== 6) days.push(cursor.toISOString().slice(0, 10));
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
};
/* Group working days by calendar month, preserving order. */
/* Last calendar day of a `YYYY-MM` month, as an ISO date. */
const monthEnd = (key: string) => {
  const [year, month] = key.split('-').map(Number);
  return new Date(year, month, 0, 12).toISOString().slice(0, 10);
};
const monthsOf = (days: string[]) => {
  const buckets: { key: string; label: string; days: string[] }[] = [];
  for (const iso of days) {
    const key = iso.slice(0, 7);
    const bucket = buckets[buckets.length - 1];
    if (bucket && bucket.key === key) bucket.days.push(iso);
    else buckets.push({ key, label: formatDate(`${key}-01T12:00:00`, { month: 'short' }), days: [iso] });
  }
  return buckets;
};
const nextMonday = (from: string) => {
  const cursor = new Date(`${from}T12:00:00`);
  cursor.setDate(cursor.getDate() + ((8 - cursor.getDay()) % 7 || 7));
  return cursor.toISOString().slice(0, 10);
};
const amount = (value: number, currency: string) => new Intl.NumberFormat(locale, {
  style: 'currency',
  currency: currency || 'EUR',
  maximumFractionDigits: 0
}).format(value || 0);
/** Half-day precision reads better than a bare integer for 60% of 21 days. */
const halfDays = (value: number) => {
  const rounded = Math.round(value * 2) / 2;
  return rounded % 1 === 0 ? String(rounded) : rounded.toFixed(1);
};
const ALLOCATION_PRESETS = [20, 40, 50, 60, 80, 100];
const COMMITMENTS: { value: string; hint: string }[] = [
  { value: 'proposed', hint: t('Pencilled in. Does not consume capacity.') },
  { value: 'reserved', hint: t('Held for this project. Consumes capacity.') },
  { value: 'confirmed', hint: t('Signed off with the client. Consumes capacity.') },
  { value: 'active', hint: t('Already running. Cannot start in the future.') }
];
/** The draft an open panel is previewing, so the page metrics can show it. */
export type AssignDraft = { allocation: number; counts: boolean; start: string; end: string | null };
function BuilderStep({
  index,
  title,
  note,
  children
}: {
  index: number;
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return <section className="flex min-w-0 flex-col gap-3 border-b border-border pb-6 last:border-b-0 last:pb-0">
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <span className="num grid size-6 shrink-0 place-items-center rounded-full border border-input text-xs text-muted-foreground" aria-hidden="true">{index}</span>
      <h4 className="m-0 text-sm font-medium">{title}</h4>
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
    </div>
    {children}
  </section>;
}
/**
 * Staffing composer (reference: “Assign to project — employee”, Main.dc.html).
 *
 * Five numbered steps — project, pricing line, allocation, period,
 * commitment — and a preview that prices the draft and plots
 * the monthly load it would add, with the submit button as its last line. Every
 * rule the database enforces (project window, employment window, capacity) is
 * mirrored here so the panel refuses what `hr_command` would reject.
 */
export function AssignForm({
  employee,
  workspace,
  run,
  busy,
  onDraft
}: {
  employee: Employee;
  workspace: Workspace;
  run: RunCommand;
  busy: boolean;
  onDraft?: (draft: AssignDraft | null) => void;
}) {
  const projects = workspace.projects.filter(project => !['closed', 'cancelled', 'completed'].includes(project.status));
  const day = today();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '');
  const project = projects.find(item => item.id === projectId);
  // Régie projects staff people on a named TJM profile (pricing line), not
  // on the project as a whole — offer the contract's lines as targets.
  const profiles = project?.pricing_model === 'regie'
    ? storedPricingLines(project.tjm_profiles).filter(line => line.tjm > 0)
    : [];
  const [lineName, setLineName] = useState('');
  const line = profiles.find(item => item.name === lineName) ?? profiles[0];
  const [allocation, setAllocation] = useState(100);
  const [status, setStatus] = useState('confirmed');
  const [query, setQuery] = useState('');
  // hr_command rejects dates outside the project window ('Assignment dates
  // must fit the project window.'); mirror the rule in the pickers so only
  // valid days can be chosen, and re-check on submit as a last line of defence.
  const windowStart = project?.start_date ?? null;
  const windowEnd = project?.end_date ?? null;
  const bounds = [employee.start_date, windowStart].filter((value): value is string => !!value).sort();
  const startMin = bounds[bounds.length - 1];
  const firstDay = () => {
    let candidate = employee.start_date > day ? employee.start_date : day;
    if (windowStart && candidate < windowStart) candidate = windowStart;
    if (windowEnd && candidate > windowEnd) candidate = windowEnd;
    return candidate;
  };
  const [start, setStart] = useState(firstDay);
  const [end, setEnd] = useState(windowEnd ?? '');
  // An end date is mandatory whenever the project has one, so open-ended is
  // only offered on projects without a delivery end.
  const [openRequested, setOpenRequested] = useState(!windowEnd);
  const openEnded = openRequested && !windowEnd;
  const endDay = openEnded ? '' : end;
  const pickProject = (next: StaffingProject) => {
    setProjectId(next.id);
    setLineName('');
    setStart(current => {
      let candidate = current;
      if (next.start_date && candidate < next.start_date) candidate = next.start_date;
      if (next.end_date && candidate > next.end_date) candidate = next.end_date;
      return candidate;
    });
    setEnd(next.end_date ?? '');
    setOpenRequested(!next.end_date);
  };
  const matches = projects.filter(item => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    const client = workspace.clients.find(entry => entry.id === item.client_id)?.name ?? '';
    return `${item.title} ${client}`.toLowerCase().includes(needle);
  });
  const windowHint = [windowStart ? date(windowStart) : null, windowEnd ? date(windowEnd) : null].filter(Boolean).join(' → ');
  const outsideWindow = !!project && (
    (!!windowStart && start < windowStart)
    || (!!windowEnd && (!endDay || endDay > windowEnd))
    || (!!endDay && start > endDay)
  );
  const outsideEmployment = start < employee.start_date
    || (!!employee.planned_exit_date && (!endDay || endDay > employee.planned_exit_date));
  const counts = status !== 'proposed';
  // Preview arithmetic: working days in the period, the share of them this
  // allocation buys, and what that bills at the line's daily rate.
  const periodDays = outsideWindow ? [] : workingDaysBetween(start, endDay);
  const workDays = periodDays.length;
  const staffedDays = workDays * allocation / 100;
  const rate = line?.tjm ?? 0;
  const months = monthsOf(periodDays);
  const load = months.slice(0, 7).map(month => {
    const booked = month.days.reduce((sum, iso) => sum + (100 - available(workspace, employee, iso)), 0) / month.days.length;
    // A partial month buys fewer days, so scale the draft by the share of
    // that month's working days the period actually covers.
    const draft = counts ? allocation * month.days.length / Math.max(1, workingDaysBetween(`${month.key}-01`, monthEnd(month.key)).length) : 0;
    return { ...month, booked: Math.round(booked), draft: Math.round(draft) };
  });
  const clash = counts && periodDays.some(iso => available(workspace, employee, iso) < allocation);
  const invalid = !project || (profiles.length > 0 && !line) || !start || outsideWindow || outsideEmployment;
  const report = onDraft;
  useEffect(() => {
    if (!report) return;
    report({ allocation, counts, start, end: endDay || null });
    return () => report(null);
  }, [report, allocation, counts, start, endDay]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const errorRef = useRef<HTMLParagraphElement>(null);
  const retry = useRetryCommand();
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      if (outsideWindow) throw new Error(t('Assignment dates must fit the project window.'));
      if (outsideEmployment) throw new Error(t('Assignment dates must fit employment dates.'));
      await run(retry.prepare({
        kind: 'assign_project',
        employee_id: employee.id,
        project_id: project.id,
        // The pricing line names the role; without one the employment role does.
        position: line?.name || employee.role,
        pricing_line: line?.name ?? '',
        allocation_pct: allocation,
        start_date: start,
        end_date: endDay || null,
        status
      }), t('Dated assignment recorded. Capacity was checked before saving.'));
      retry.complete();
      setMessage(t('Dated assignment recorded. Capacity was checked before saving.'));
    } catch (failure) {
      setError(errorMessage(failure));
      requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      setSaving(false);
    }
  }
  const quiet = 'text-xs text-muted-foreground';
  return <form className="@container grid min-w-0" onSubmit={event => void onSubmit(event)}>
    <div className="grid min-w-0 items-start gap-6 @4xl:grid-cols-[minmax(0,1fr)_18rem]">
    <div className="flex min-w-0 flex-col gap-6">
      <BuilderStep index={1} title={t("Project")}>
        {projects.length > 4 && <InputGroup>
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput value={query} onChange={event => setQuery(event.target.value)} placeholder={t("Search a project or client…")} aria-label={t("Search projects")} />
        </InputGroup>}
        <div className="flex max-h-[19rem] flex-col gap-2 overflow-y-auto p-px">
          {matches.map(item => {
            const client = workspace.clients.find(entry => entry.id === item.client_id)?.name;
            const elapsed = item.start_date && item.end_date && item.end_date > item.start_date
              ? Math.max(0, Math.min(100, Math.round(100 * (new Date(`${day}T12:00:00`).getTime() - new Date(`${item.start_date}T12:00:00`).getTime()) / (new Date(`${item.end_date}T12:00:00`).getTime() - new Date(`${item.start_date}T12:00:00`).getTime()))))
              : null;
            const left = item.end_date ? workingDaysBetween(day > (item.start_date ?? day) ? day : item.start_date ?? day, item.end_date).length : null;
            const pressed = item.id === projectId;
            return <button type="button" key={item.id} className={CHOICE} aria-pressed={pressed} onClick={() => pickProject(item)}>
              <span className={cn('relative size-[18px] shrink-0 rounded-full border-[1.5px]', pressed ? 'border-foreground after:absolute after:inset-[3px] after:rounded-full after:bg-foreground' : 'border-input')} aria-hidden="true" />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-medium">{item.title}</span>
                  {client && <Badge variant="outline">{client}</Badge>}
                  <span className={quiet}>{label(item.pricing_model)} · {item.currency}</span>
                </span>
                <span className="flex min-w-0 items-center gap-3">
                  <span className={cn(quiet, 'shrink-0')}>{[item.start_date ? date(item.start_date) : null, item.end_date ? date(item.end_date) : t('open-ended')].filter(Boolean).join(' → ')}</span>
                  {elapsed !== null && <span className="h-1 max-w-56 flex-1 overflow-hidden rounded-full bg-foreground/15" aria-hidden="true"><span className="block h-full rounded-full bg-foreground/40" style={{ width: `${elapsed}%` }} /></span>}
                </span>
              </span>
              {left !== null && <span className="flex shrink-0 flex-col items-end">
                <strong className="num text-base font-normal">{left}</strong>
                <span className={cn(quiet, 'whitespace-nowrap')}>{t('working days left')}</span>
              </span>}
            </button>;
          })}
          {!matches.length && <p className={QUIET}>{projects.length ? t('No open project matches "{query}".', { query: query.trim() }) : t('No open project to staff on yet.')}</p>}
        </div>
      </BuilderStep>
      {profiles.length > 0 && <BuilderStep index={2} title={t("Pricing line")} note={t("The TJM profile this person is billed on")}>
        <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(13rem,1fr))]">
          {profiles.map(item => {
            const staffed = workspace.assignments.filter(assignment => assignment.project_id === projectId && assignment.pricing_line === item.name && !['completed', 'cancelled'].includes(assignment.status)).length;
            return <button type="button" key={item.name} className={CHOICE} aria-pressed={item.name === line?.name} onClick={() => setLineName(item.name)}>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <strong className="text-sm font-medium">{item.name}</strong>
                <span className={quiet}>{staffed ? t('{count} already staffed', { count: staffed }) : t('Nobody staffed yet')}</span>
              </span>
              <span className="num shrink-0 text-sm">{lineRateLabel(item.tjm, project?.currency ?? 'EUR')}</span>
            </button>;
          })}
        </div>
      </BuilderStep>}
      <BuilderStep index={profiles.length > 0 ? 3 : 2} title={t("Allocation")}>
        <div className="flex flex-wrap items-center gap-3">
          <ToggleGroup variant="outline" aria-label={t("Allocation presets")} value={[String(allocation)]} onValueChange={values => {
            const next = Number(values[0]);
            if (next) setAllocation(next);
          }} className="flex-wrap">
            {ALLOCATION_PRESETS.map(preset => <ToggleGroupItem key={preset} value={String(preset)} className="num">
              {preset}%
            </ToggleGroupItem>)}
          </ToggleGroup>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            {t("Custom")}
            <InputGroup className="w-24">
              <InputGroupInput type="number" min={1} max={100} step={1} value={allocation} aria-label={t("Allocation (%)")} className="num" onChange={event => setAllocation(Math.max(1, Math.min(100, Number(event.target.value) || 0)))} />
              <InputGroupAddon align="inline-end">%</InputGroupAddon>
            </InputGroup>
          </label>
        </div>
        <p className={QUIET}>
          {allocation === 100 ? t('Full time on this project. No capacity left for another.') : t('{here}% of the week here, {free}% free for other projects.', { here: allocation, free: 100 - allocation })}
        </p>
      </BuilderStep>
      <BuilderStep index={profiles.length > 0 ? 4 : 3} title={t("Period")} note={windowHint ? t('Project window: {window}', { window: windowHint }) : t('This project has no delivery dates yet.')}>
        <div className="grid gap-4 @xl:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-2">
            <span className="text-xs text-muted-foreground">{t("Starts")}</span>
            <DateField name="start_date" value={start} min={startMin} max={windowEnd ?? undefined} onChange={setStart} aria-label={t("Starts")} required />
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className={CHIP} onClick={() => setStart(day)}>{t('Today')}</button>
              <button type="button" className={CHIP} onClick={() => setStart(nextMonday(day))}>{t('Next Monday')}</button>
              {windowStart && <button type="button" className={CHIP} onClick={() => setStart(windowStart)}>{t('Project start')}</button>}
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <span className="text-xs text-muted-foreground">{t("Ends")}</span>
            <DateField name="end_date" value={endDay} min={start} max={windowEnd ?? undefined} onChange={value => { setEnd(value); setOpenRequested(false); }} aria-label={t("Ends, if known")} />
            <div className="flex flex-wrap gap-1.5">
              {windowEnd && <button type="button" className={CHIP} aria-pressed={end === windowEnd} onClick={() => { setEnd(windowEnd); setOpenRequested(false); }}>{t('Project end')}</button>}
              <button type="button" className={CHIP} aria-pressed={openEnded} disabled={!!windowEnd} title={windowEnd ? t('The project ends on a fixed date, so the assignment needs one too.') : undefined} onClick={() => { setOpenRequested(current => !current); setEnd(''); }}>{t('Open-ended')}</button>
            </div>
          </div>
        </div>
        {outsideWindow && <Alert variant="destructive" role="alert">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{windowHint ? t('These dates fall outside the project window ({window}). Move them inside, or extend the contract first.', { window: windowHint }) : t('These dates fall outside the project window. Move them inside, or extend the contract first.')}</AlertDescription>
        </Alert>}
        {!outsideWindow && outsideEmployment && <Alert variant="destructive" role="alert">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{t('These dates fall outside this employment period ({start} → {end}).', { start: date(employee.start_date), end: employee.planned_exit_date ? date(employee.planned_exit_date) : t('open-ended') })}</AlertDescription>
        </Alert>}
        {!outsideWindow && !outsideEmployment && <p className={QUIET}>
          {openEnded ? t('Open-ended. Capacity counts it until someone ends it.') : tn(workDays, '{count} working day in this period.', '{count} working days in this period.')}
        </p>}
      </BuilderStep>
      <BuilderStep index={profiles.length > 0 ? 5 : 4} title={t("Commitment")}>
        <div className="grid gap-2 @xl:grid-cols-2">
          {COMMITMENTS.map(item => <button type="button" key={item.value} className={cn(CHOICE, 'flex-col items-start gap-0.5')} aria-pressed={status === item.value} onClick={() => setStatus(item.value)}>
            <strong className="text-sm font-medium">{label(item.value)}</strong>
            <span className={quiet}>{item.hint}</span>
          </button>)}
        </div>
      </BuilderStep>
    </div>
    <aside className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-muted/30 p-4 @4xl:sticky @4xl:top-20" aria-label={t("Assignment preview")}>
      <div className="flex flex-col gap-1">
        <span className="label-mono">{t("Preview")}</span>
        <strong className="text-sm font-medium">{personName(workspace, employee.person_id)} → {project?.title ?? t('no project')}</strong>
        <span className={quiet}>{[line?.name, rate ? lineRateLabel(rate, project?.currency ?? 'EUR') : null, label(status)].filter(Boolean).join(' · ')}</span>
      </div>
      <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(8.5rem,1fr))]">
        <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-background p-3">
          <span className={quiet}>{t('Staffed days')}</span>
          <strong className="num text-xl font-normal">{openEnded || !workDays ? '—' : halfDays(staffedDays)}</strong>
          <span className={quiet}>{openEnded ? t('No end date yet') : t('{allocation}% × {days} working days', { allocation, days: workDays })}</span>
        </div>
        <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-background p-3">
          <span className={quiet}>{t('Billable value')}</span>
          <strong className="num text-xl font-normal break-words">{rate && !openEnded && workDays ? amount(staffedDays * rate, project?.currency ?? 'EUR') : '—'}</strong>
          <span className={quiet}>{rate ? t('If every day lands in the CRA') : t('No daily rate on this line')}</span>
        </div>
      </div>
      {load.length > 0 && <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="font-medium">{t("Load per month")}</span>
          <span className="text-muted-foreground">{months.length > load.length ? t('First {shown} of {total} months', { shown: load.length, total: months.length }) : tn(months.length, '{count} month', '{count} months')}</span>
        </div>
        <div className="relative flex h-24 items-end gap-1.5 border-t border-dashed border-input pt-2 pl-8" aria-hidden="true">
          <span className="num absolute top-0.5 left-0 text-[10px] leading-none text-muted-foreground">100%</span>
          {load.map(month => {
            const total = Math.min(100, month.booked + month.draft);
            return <span className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5" key={month.key}>
              <span className="flex w-full max-w-10 flex-col justify-start overflow-hidden rounded-t-md rounded-b-[2px] bg-foreground/20" style={{ height: `${Math.max(2, total)}%` }}>
                <span className="block w-full rounded-t-md bg-pivot" style={{ height: `${total ? Math.round(100 * Math.min(month.draft, total) / total) : 0}%` }} />
              </span>
              <span className="text-[11px] text-muted-foreground">{month.label}</span>
            </span>;
          })}
        </div>
        <span className={quiet}>
          {clash ? t('Some days are already booked. The save will be refused above 100%.') : counts ? t('Shaded is already booked, bright is this draft.') : t('Proposed work is not counted against capacity.')}
        </span>
      </div>}
      {error && <ErrorText errorRef={errorRef}>{error}</ErrorText>}
      {message && <p role="status" className={QUIET}>{message}</p>}
      <div className="flex flex-col gap-1.5">
        <Button type="submit" className="w-full" disabled={busy || saving || invalid}>
          {saving ? t('Saving…') : t('Create assignment')}
        </Button>
        <span className={cn(quiet, 'text-center')}>
          {invalid ? t('Pick a project and a period inside its window.') : t('It shows on the CRA from {date}.', { date: date(start) })}
        </span>
      </div>
    </aside>
    </div>
  </form>;
}
function Assignments({
  person,
  context: {
    workspace,
    run,
    busy,
    reload,
    openProject
  }
}: {
  person: Person;
  context: RecordContext;
}) {
  const periods = workspace.employees.filter(employee => employee.person_id === person.id);
  const live = periods.filter(employee => employee.status !== 'ended');
  // Offboarding closes the door to new project work (mirrors hr_command).
  const assignable = live.filter(employee => employee.status === 'preboarding' || employee.status === 'active');
  const day = today();
  const assignments = workspace.assignments
    .filter(assignment => periods.some(employee => employee.id === assignment.employee_id))
    .sort((a, b) => b.start_date.localeCompare(a.start_date));
  const open = assignments.filter(assignment => !['completed', 'cancelled'].includes(assignment.status));
  const history = assignments.filter(assignment => ['completed', 'cancelled'].includes(assignment.status));
  const [filter, setFilter] = useState<'all' | 'completed' | 'cancelled'>('all');
  const [assignOpen, setAssignOpen] = useState(false);
  // The open panel reports its draft so the capacity meter can show where
  // this assignment would land before it is saved.
  const [draft, setDraft] = useState<AssignDraft | null>(null);
  const filtered = history.filter(assignment => filter === 'all' || (filter === 'cancelled') === (assignment.status === 'cancelled'));
  const bookedToday = open
    .filter(assignment => assignment.start_date <= day && (!assignment.end_date || assignment.end_date >= day))
    .reduce((sum, assignment) => sum + assignment.allocation_pct, 0);
  const availableToday = Math.max(0, 100 - bookedToday);
  const draftToday = draft && draft.counts && draft.start <= day && (!draft.end || draft.end >= day) ? draft.allocation : 0;
  const bookedPreview = Math.min(100, bookedToday + draftToday);
  const projectCount = new Set(assignments.map(assignment => assignment.project_id)).size;
  const daysOnProjects = assignments.reduce((sum, assignment) => sum + spanDays(assignment, day), 0);
  const nextAvailability = live
    .map(employee => nextFree(workspace, employee, day))
    .filter(slot => slot !== null)
    .sort((a, b) => a.day.localeCompare(b.day))[0] ?? null;
  const availability = useYearAvailability(live, assignments);
  const filters: { key: 'all' | 'completed' | 'cancelled'; label: string; count: number }[] = [{
    key: 'all',
    label: t('All'),
    count: history.length
  }, {
    key: 'completed',
    label: t('Completed'),
    count: history.filter(assignment => assignment.status === 'completed').length
  }, {
    key: 'cancelled',
    label: t('Cancelled'),
    count: history.filter(assignment => assignment.status === 'cancelled').length
  }];
  const projectTitle = (id: string) => workspace.projects.find(project => project.id === id)?.title ?? t('Project');
  const { highlight } = useAssistant();
  return <>
    <Card role="region" aria-label={t("Staffing overview")}>
      <CardContent>
        <div className="grid grid-cols-1 gap-x-6 gap-y-6 @lg:grid-cols-2 @4xl:grid-cols-[1.4fr_1fr_1fr_1.4fr]">
          <Stat size="sm" className="min-w-0">
            <StatLabel>{t("Booked today")}</StatLabel>
            <StatValue className="flex flex-wrap items-baseline gap-x-2">
              <span>{bookedToday}%</span>
              {!!draftToday && <span className="text-sm text-muted-foreground">{t("→ {percent}% with this draft", { percent: bookedPreview })}</span>}
            </StatValue>
            <div className="relative mt-1 h-1.5 overflow-hidden rounded-full bg-foreground/15" aria-hidden="true">
              {!!draftToday && <span className="absolute inset-y-0 left-0 rounded-full bg-foreground/35" style={{
                width: `${bookedPreview}%`
              }} />}
              <span className="absolute inset-y-0 left-0 rounded-full bg-foreground" style={{
                width: `${Math.min(100, bookedToday)}%`
              }} />
            </div>
            <StatSource>{t("{percent}% available", { percent: availableToday })}</StatSource>
          </Stat>
          <Stat size="sm" className="min-w-0">
            <StatLabel>{t("Next availability")}</StatLabel>
            <StatValue>{nextAvailability ? date(nextAvailability.day) : '—'}</StatValue>
            <StatSource>{nextAvailability?.after ? t('After {task}', { task: nextAvailability.after }) : nextAvailability ? t('Open capacity') : live.length ? t('Fully booked') : t('Not employed')}</StatSource>
          </Stat>
          <Stat size="sm" className="min-w-0">
            <StatLabel>{t("Days on projects")}</StatLabel>
            <StatValue>{daysOnProjects}</StatValue>
            <StatSource>{tn(projectCount, 'Across {count} project', 'Across {count} projects')}</StatSource>
          </Stat>
          <Stat size="sm" className="min-w-0">
            <StatLabel>{t("Available this year")}</StatLabel>
            <StatValue>{availability.ready ? fmtDays(availability.availableDays) : '…'}</StatValue>
            <StatSource>
              {availability.error ? t('CRA unavailable: {error}', { error: availability.error }) : availability.ready ? t('{open} open days − {project} project − {cp} CP − {rtt} RTT · usable for internal', { open: fmtDays(availability.openDays), project: fmtDays(availability.projectDays), cp: fmtDays(availability.paidLeaveDays), rtt: fmtDays(availability.rttDays) }) : t('Reading the CRA…')}
            </StatSource>
          </Stat>
        </div>
      </CardContent>
    </Card>
    <section className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 font-heading text-lg leading-tight font-medium tracking-[-0.02em]">{t("Active assignments")}</h2>
        {!!assignable.length && !assignOpen && <Button type="button" aria-expanded={assignOpen} onClick={() => setAssignOpen(true)}>
          <Plus data-icon="inline-start" aria-hidden="true" /> {t("Assign to project")}
        </Button>}
      </div>
      {assignOpen && assignable.map(employee => <Card key={employee.id}>
        <CardHeader>
          <CardHeading level={3}>{t("New assignment · {role}", { role: employee.role })}</CardHeading>
          <CardDescription>{t("Staff {name} on a project's pricing line. Dates must fit the project window.", { name: person.full_name.split(' ')[0] })}</CardDescription>
          <CardAction>
            <Button type="button" variant="ghost" size="sm" onClick={() => { setAssignOpen(false); setDraft(null); }}>{t('Cancel')}</Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <AssignForm employee={employee} workspace={workspace} run={run} busy={busy} onDraft={setDraft} />
        </CardContent>
      </Card>)}
      {open.map(assignment => <AssignmentCard key={assignment.id} highlighted={assignment.employee_id === highlight} assignment={assignment} workspace={workspace} run={run} busy={busy} openProject={openProject} />)}
      {!open.length && <Empty>{t("No active assignment. Use \"Assign to project\" above to commit this person to a project.")}</Empty>}
    </section>
    <Section title={t("Past assignments")} detail={t("Ended and cancelled periods, including repeats.")}>
      {!!history.length && <ToggleGroup aria-label={t("Filter history")} className="self-start" value={[filter]} onValueChange={values => {
      if (values[0]) setFilter(values[0] as typeof filter);
    }}>
      {filters.map(item => <ToggleGroupItem key={item.key} value={item.key} size="sm" className="gap-1.5">
        {item.label}
        {' '}
        <span className="num text-xs text-muted-foreground">{item.count}</span>
      </ToggleGroupItem>)}
    </ToggleGroup>}
      {!!filtered.length && <Card size="sm" className="py-0">
        <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
          {filtered.map(assignment => <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3" key={assignment.id}>
            <div className="flex min-w-0 flex-col gap-1">
              <h3 className="m-0 text-sm font-medium">
                {openProject ? <button type="button" className="cursor-pointer text-left underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" onClick={() => openProject(assignment.project_id)} title={t("Open project in Sales")}>{projectTitle(assignment.project_id)}</button> : projectTitle(assignment.project_id)}
              </h3>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
                {assignment.pricing_line
                  ? <Badge variant="outline">{assignment.pricing_line}</Badge>
                  : <span>{assignment.position}</span>}
                <span>{t("{percent}% allocation", { percent: assignment.allocation_pct })}</span>
                <span>{date(assignment.start_date)} → {assignment.end_date ? date(assignment.end_date) : t('open-ended')}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{durationLabel(assignment, day)}</span>
              <Tag tone={assignment.status === 'cancelled' ? 'quiet' : ''}>
                {label(assignment.status)}
              </Tag>
            </div>
          </li>)}
        </ul>
      </Card>}
      {!filtered.length && <Empty>{history.length ? t('Nothing matches this filter.') : t('None yet. Assignments move here once they end or are cancelled.')}</Empty>}
    </Section>
    {!!live.length && <AiPanel person={person} employee={live[0]} workspace={workspace} run={run} reload={reload} kind="staffing_match" />}
  </>;
}
const spanDays = (assignment: Assignment, day: string) => Math.max(0, Math.round((new Date(`${assignment.end_date ?? day}T12:00:00`).getTime() - new Date(`${assignment.start_date}T12:00:00`).getTime()) / 86400000));
/* Earliest day the employee has any capacity again, and the project that
   still blocks that day (mirrors the availability rule used for staffing). */
const nextFree = (workspace: Workspace, employee: Employee, from: string) => {
  const activeOn = (day: string) => workspace.assignments.filter(assignment => assignment.employee_id === employee.id && ['reserved', 'confirmed', 'active', 'completed'].includes(assignment.status) && assignment.start_date <= day && (!assignment.end_date || assignment.end_date >= day));
  for (let offset = 0; offset < 1095; offset += 1) {
    const day = new Date(new Date(`${from}T12:00:00`).getTime() + offset * 86400000).toISOString().slice(0, 10);
    if (day < employee.start_date) continue;
    if (employee.end_date && day > employee.end_date) break;
    if (employee.planned_exit_date && day > employee.planned_exit_date) break;
    const blocking = activeOn(day);
    if (blocking.reduce((sum, assignment) => sum + assignment.allocation_pct, 0) < 100) {
      const last = blocking.sort((a, b) => (b.end_date ?? '9999').localeCompare(a.end_date ?? '9999'))[0];
      return {
        day,
        after: last ? workspace.projects.find(project => project.id === last.project_id)?.title : undefined
      };
    }
  }
  return null;
};
const durationLabel = (assignment: Assignment, day: string) => {
  const days = spanDays(assignment, day);
  if (assignment.status === 'cancelled') return t('Never started');
  return days >= 45 ? t('{count} months||duration', { count: formatNumber(Math.round(days / 30.4 * 10) / 10) }) : tn(days, '{count} day', '{count} days');
};
function AssignmentCard({
  assignment,
  highlighted,
  workspace,
  run,
  busy,
  openProject
}: {
  assignment: Assignment;
  highlighted?: boolean;
  workspace: Workspace;
  run: RunCommand;
  busy: boolean;
  openProject?: (projectId: string) => void;
}) {
  const day = today();
  const project = workspace.projects.find(item => item.id === assignment.project_id);
  const employee = workspace.employees.find(item => item.id === assignment.employee_id);
  // During offboarding the assignment is already capped at the exit date; it
  // can still be ended earlier, but no longer edited.
  const exitDate = employee && employee.status !== 'preboarding' && employee.status !== 'active' ? employee.planned_exit_date ?? employee.end_date : null;
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState(false);
  const overdue = !!assignment.end_date && assignment.end_date < day && !['completed', 'cancelled'].includes(assignment.status);
  const overdueDays = overdue ? Math.max(1, Math.round((new Date(`${day}T12:00:00`).getTime() - new Date(`${assignment.end_date}T12:00:00`).getTime()) / 86400000)) : 0;
  const startTime = new Date(`${assignment.start_date}T12:00:00`).getTime();
  const todayTime = new Date(`${day}T12:00:00`).getTime();
  const endTime = assignment.end_date ? new Date(`${assignment.end_date}T12:00:00`).getTime() : null;
  const started = assignment.start_date <= day;
  const dayMs = 86400000;
  const plannedDays = endTime !== null ? Math.max(1, Math.round((endTime - startTime) / dayMs)) : 0;
  const elapsedDays = Math.max(0, Math.round((todayTime - startTime) / dayMs));
  const limePct = endTime === null ? 0 : overdue
    ? Math.max(0, Math.min(100, Math.round(100 * plannedDays / Math.max(1, elapsedDays))))
    : Math.max(0, Math.min(100, Math.round(100 * Math.min(elapsedDays, plannedDays) / plannedDays)));
  return <Card size="sm" className={highlighted ? 'bg-pivot/5 shadow-[inset_2px_0_0_var(--pivot)]' : undefined}>
    <CardHeader>
      <CardHeading level={3} className="flex min-w-0 flex-wrap items-center gap-2">
        {project && openProject ? <button type="button" className="cursor-pointer text-left underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" onClick={() => openProject(project.id)} title={t("Open project in Sales")}>{project.title}</button> : project?.title ?? t('Project')}
        <Badge variant="secondary">{label(assignment.status)}</Badge>
        {overdue && <Badge variant="destructive">{t("End overdue")}</Badge>}
      </CardHeading>
      <CardDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {assignment.pricing_line
          ? <Badge variant="outline">{assignment.pricing_line}</Badge>
          : <span>{assignment.position}</span>}
        <span aria-hidden="true">·</span>
        <span>{assignment.allocation_pct}%</span>
        <span aria-hidden="true">·</span>
        <span>{date(assignment.start_date)} → {assignment.end_date ? date(assignment.end_date) : t('open-ended')}</span>
      </CardDescription>
      <div className="flex flex-wrap gap-2 pt-1">
        {!exitDate && <Button type="button" variant="outline" size="sm" aria-expanded={editing} onClick={() => { setEditing(current => !current); setClosing(false); }}>
          {editing ? t('Close') : t('Edit…')}
        </Button>}
        <Button type="button" variant="outline" size="sm" aria-expanded={closing} onClick={() => { setClosing(current => !current); setEditing(false); }}>
          {closing ? t('Close') : t('End or cancel…')}
        </Button>
      </div>
    </CardHeader>
    {(endTime !== null || overdue || exitDate || editing || closing) && <CardContent className="flex flex-col gap-4">
      {endTime !== null && <div className="flex flex-col gap-2">
        <div className="relative h-1.5 rounded-full bg-foreground/15" aria-hidden="true">
          <span className="absolute inset-y-0 left-0 rounded-full bg-foreground/35" style={{ width: `${limePct}%` }} />
          <span className="absolute -top-1 h-3.5 w-0.5 -translate-x-1/2 rounded-[1px] bg-foreground" style={{ left: `${limePct}%` }} />
        </div>
        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>{started ? t('Started {date}||assignment', { date: date(assignment.start_date) }) : t('Starts {date}', { date: date(assignment.start_date) })}</span>
          <span className={cn('text-foreground', overdue && 'text-destructive')}>{overdue ? t('Planned end passed') : t('{percent}% elapsed', { percent: limePct })}</span>
          <span>{assignment.end_date ? t('Planned end {date}', { date: date(assignment.end_date) }) : t('Open-ended')}</span>
        </div>
      </div>}
      {overdue && <Alert variant="warning">
        <AlertCircle aria-hidden="true" />
        <AlertDescription>{tNode('Planned end passed {ago} and no ending has been recorded. End the assignment below or agree a new end date with the client.', { ago: <strong>{tn(overdueDays, '{count} day ago', '{count} days ago')}</strong> })}</AlertDescription>
      </Alert>}
      {exitDate && <Alert variant="warning">
        <AlertCircle aria-hidden="true" />
        <AlertDescription>{tNode('Offboarding in progress: this assignment ends with the employment on {date}.', { date: <strong>{date(exitDate)}</strong> })}</AlertDescription>
      </Alert>}
      {editing && <AssignmentEdit assignment={assignment} workspace={workspace} day={day} run={run} busy={busy} onClose={() => setEditing(false)} />}
      {closing && <AssignmentClose assignment={assignment} day={day} run={run} busy={busy} onClose={() => setClosing(false)} />}
    </CardContent>}
  </Card>;
}
/** Panel body shared by the edit and close forms under an assignment card. */
function PanelShell({ title, aside, summary, error, children, actions }: { title: string; aside?: ReactNode; summary: ReactNode; error: string; children: ReactNode; actions: ReactNode }) {
  return <div className="@container flex flex-col gap-4 border-t border-border pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="m-0 text-sm font-medium">{title}</h4>
      {aside}
    </div>
    {children}
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
      <span className="mr-auto min-w-0 basis-56 text-[13px] text-muted-foreground">{summary}</span>
      {actions}
    </div>
    {error && <ErrorText>{error}</ErrorText>}
  </div>;
}
function AssignmentEdit({
  assignment,
  workspace,
  day,
  run,
  busy,
  onClose
}: {
  assignment: Assignment;
  workspace: Workspace;
  day: string;
  run: RunCommand;
  busy: boolean;
  onClose: () => void;
}) {
  const employee = workspace.employees.find(item => item.id === assignment.employee_id);
  const project = workspace.projects.find(item => item.id === assignment.project_id);
  const profiles = project?.pricing_model === 'regie'
    ? storedPricingLines(project.tjm_profiles).filter(line => line.tjm > 0)
    : [];
  const [pricingLine, setPricingLine] = useState(assignment.pricing_line);
  const [allocation, setAllocation] = useState(String(assignment.allocation_pct));
  const [status, setStatus] = useState<'proposed' | 'reserved' | 'confirmed' | 'active'>(assignment.status as 'proposed' | 'reserved' | 'confirmed' | 'active');
  const [startDate, setStartDate] = useState(assignment.start_date);
  const [endDate, setEndDate] = useState(assignment.end_date ?? '');
  const [rationale, setRationale] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Mirror the hr_command rules so invalid saves never leave the panel.
  const cannotPropose = assignment.status !== 'proposed' && assignment.start_date <= day;
  const bounds = [employee?.start_date, project?.start_date].filter((value): value is string => !!value).sort();
  const startMin = bounds.length ? bounds[bounds.length - 1] : undefined;
  const windowEnd = project?.end_date ?? null;
  const plannedExit = employee?.planned_exit_date ?? null;
  const endMax = [windowEnd, plannedExit].filter((value): value is string => !!value).sort()[0] ?? undefined;
  const allocationNum = Number(allocation);
  const allocationValid = Number.isInteger(allocationNum) && allocationNum >= 1 && allocationNum <= 100;
  const startValid = !!startDate && (!startMin || startDate >= startMin);
  const endRequired = !!windowEnd;
  const endValid = endRequired
    ? !!endDate && endDate >= startDate && (!!endMax && endDate <= endMax)
    : !endDate || (endDate >= startDate && (!endMax || endDate <= endMax));
  const activeFuture = status === 'active' && startDate > day;
  const changed = pricingLine !== assignment.pricing_line
    || allocationNum !== assignment.allocation_pct
    || status !== assignment.status
    || startDate !== assignment.start_date
    || (endDate || null) !== (assignment.end_date ?? null);
  const ready = !!rationale.trim() && allocationValid && startValid && endValid && !activeFuture && changed;
  const summary = activeFuture
    ? t('Active assignments cannot start in the future.')
    : !changed
      ? t('Adjust a field to save.')
      : !rationale.trim()
        ? t('A change rationale is required.')
        : !startValid || !endValid
          ? t('Dates must fit the project window and employment period.')
          : t('Saves {role} · {percent}% · {status} · {start} → {end}', { role: assignment.position || t('role'), percent: allocationNum, status: label(status), start: date(startDate), end: endDate ? date(endDate) : t('open-ended') });
  async function submit() {
    if (!ready || saving) return;
    setSaving(true);
    setError('');
    try {
      await run({
        kind: 'update_assignment',
        assignment_id: assignment.id,
        expected_version: assignment.version,
        position: assignment.position,
        pricing_line: pricingLine,
        allocation_pct: allocationNum,
        start_date: startDate,
        end_date: endDate || null,
        status,
        rationale: rationale.trim()
      }, t('Assignment updated with history preserved.'));
      onClose();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }
  const id = (field: string) => `edit-${assignment.id}-${field}`;
  return <PanelShell title={t("Edit this assignment")} aside={project && <small className="text-xs text-muted-foreground">{project.title}{windowEnd ? ` · ${t('ends {date}', { date: date(windowEnd) })}` : ''}</small>} summary={summary} error={error} actions={<>
    <Button type="button" variant="outline" disabled={saving} onClick={onClose}>{t('Cancel')}</Button>
    <Button type="button" disabled={!ready || busy || saving} onClick={() => void submit()}>
      {saving ? t('Saving…') : t('Save changes')}
    </Button>
  </>}>
    <div className="grid gap-4 @lg:grid-cols-2">
      {profiles.length > 0 && <UiField className="gap-1.5">
        <FieldLabel htmlFor={id('line')}>{t('Pricing line')}</FieldLabel>
        <NativeSelect id={id('line')} className="w-full" value={pricingLine} onChange={event => setPricingLine(event.target.value)}>
          <NativeSelectOption value="">{t("Whole project")}</NativeSelectOption>
          {assignment.pricing_line && !profiles.some(line => line.name === assignment.pricing_line) && <NativeSelectOption value={assignment.pricing_line}>{t('{line} (removed line)', { line: assignment.pricing_line })}</NativeSelectOption>}
          {profiles.map(line => <NativeSelectOption key={line.name} value={line.name}>{`${line.name} · ${lineRateLabel(line.tjm, project?.currency ?? 'EUR')}`}</NativeSelectOption>)}
        </NativeSelect>
        <FieldDescription className="text-xs">{t("The TJM profile this assignment bills against.")}</FieldDescription>
      </UiField>}
      <UiField className="gap-1.5">
        <FieldLabel htmlFor={id('allocation')}>{t('Allocation (%)')}</FieldLabel>
        <Input id={id('allocation')} type="number" min={1} max={100} value={allocation} onChange={event => setAllocation(event.target.value)} />
      </UiField>
      <UiField className="gap-1.5">
        <FieldLabel htmlFor={id('status')}>{t('Commitment')}</FieldLabel>
        <NativeSelect id={id('status')} className="w-full" value={status} onChange={event => setStatus(event.target.value as typeof status)}>
          {(['proposed', 'reserved', 'confirmed', 'active'] as const).filter(item => !(cannotPropose && item === 'proposed')).map(item => <NativeSelectOption key={item} value={item}>{label(item)}</NativeSelectOption>)}
        </NativeSelect>
        {cannotPropose && <FieldDescription className="text-xs">{t("Started commitments cannot return to proposed.")}</FieldDescription>}
      </UiField>
      <UiField className="gap-1.5">
        <FieldLabel>{t("Starts")}</FieldLabel>
        <DateField value={startDate} min={startMin} max={endMax} onChange={setStartDate} aria-label={t("Starts")} required />
        {startMin && <FieldDescription className="text-xs">{t("No earlier than {date}.", { date: date(startMin) })}</FieldDescription>}
      </UiField>
      <UiField className="gap-1.5">
        <FieldLabel>{endRequired ? t('Ends') : t('Ends, if known')}</FieldLabel>
        <DateField value={endDate} min={startDate} max={endMax} onChange={setEndDate} aria-label={t("Ends")} required={endRequired} />
        {windowEnd
          ? <FieldDescription className="text-xs">{t("The project ends {date}; an end date is required.", { date: date(windowEnd) })}</FieldDescription>
          : <FieldDescription className="text-xs">{t("Leave empty for open-ended. Capacity is still checked against overlapping commitments.")}</FieldDescription>}
      </UiField>
      <UiField className="gap-1.5 @lg:col-span-2">
        <FieldLabel htmlFor={id('rationale')}>{t('Change rationale')}</FieldLabel>
        <Textarea id={id('rationale')} className="min-h-16" placeholder={t("Why is this changing?")} maxLength={5000} value={rationale} onChange={event => setRationale(event.target.value)} />
      </UiField>
    </div>
  </PanelShell>;
}
const ASSIGN_REASONS = ['Mission completed', 'Ended early by client', 'Consultant left', 'Replaced', 'Other'];
/** Display labels for the closing reasons (the recorded rationale keeps the English value). */
const ASSIGN_REASON_LABELS: Record<string, string> = {
  'Mission completed': t('Mission completed'),
  'Ended early by client': t('Ended early by client'),
  'Consultant left': t('Consultant left'),
  Replaced: t('Replaced||reason'),
  Other: t('Other'),
};
function AssignmentClose({
  assignment,
  day,
  run,
  busy,
  onClose
}: {
  assignment: Assignment;
  day: string;
  run: RunCommand;
  busy: boolean;
  onClose: () => void;
}) {
  const cancellable = assignment.status === 'proposed' || assignment.start_date > day;
  const [mode, setMode] = useState<'end' | 'cancel'>(cancellable ? 'cancel' : 'end');
  const [when, setWhen] = useState<'planned' | 'today' | 'custom'>(assignment.end_date ? 'planned' : 'today');
  const [customDate, setCustomDate] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const isEnd = mode === 'end';
  // The recorded end must sit inside the assignment window and never in the
  // future; a passed planned end further caps it (mirrors the hr_command rule).
  const lastAllowedDay = assignment.end_date && assignment.end_date < day ? assignment.end_date : day;
  const endDate = when === 'custom' ? customDate : when === 'planned' ? assignment.end_date ?? '' : day;
  const dateValid = !!endDate && endDate >= assignment.start_date && endDate <= lastAllowedDay;
  const ready = !!reason && (isEnd ? dateValid : cancellable);
  const summary = !isEnd
    ? cancellable
      ? reason ? t('Cancels the {date} start · {reason}', { date: date(assignment.start_date), reason: ASSIGN_REASON_LABELS[reason] ?? reason }) : t('Pick a reason to continue')
      : t('Not available for started assignments')
    : reason ? t('Ends {date} · {reason}', { date: date(endDate), reason: ASSIGN_REASON_LABELS[reason] ?? reason }) : t('Pick a reason to continue');
  const reasonField = <div className="flex min-w-0 flex-col gap-2">
    <span className="text-sm font-medium" id={`reason-${assignment.id}`}>{t('Reason')}</span>
    <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby={`reason-${assignment.id}`}>
      {ASSIGN_REASONS.map(item => <button key={item} type="button" className={CHIP} aria-pressed={reason === item} onClick={() => setReason(item)}>
        {ASSIGN_REASON_LABELS[item] ?? item}
      </button>)}
    </div>
    <Textarea className="min-h-16" aria-label={t("Note")} placeholder={t("Add a note (optional)")} maxLength={5000} value={note} onChange={event => setNote(event.target.value)} />
  </div>;
  async function submit() {
    if (!ready || saving) return;
    setSaving(true);
    setError('');
    try {
      await run({
        kind: 'end_assignment',
        assignment_id: assignment.id,
        expected_version: assignment.version,
        end_date: isEnd ? endDate : assignment.end_date ?? assignment.start_date,
        rationale: note.trim() ? `${reason}: ${note.trim()}` : reason,
        cancel: !isEnd
      }, isEnd ? t('Assignment ended with history preserved.') : t('Assignment cancelled with history preserved.'));
      onClose();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }
  const whenChoice = 'flex cursor-pointer flex-col items-start gap-0.5 rounded-lg border border-border bg-background px-3 py-2 text-left transition-colors hover:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-pressed:border-foreground aria-pressed:ring-1 aria-pressed:ring-foreground';
  return <PanelShell title={t("Close this assignment")} aside={<ToggleGroup aria-label={t("Close mode")} value={[mode]} onValueChange={values => {
    if (values[0]) setMode(values[0] as 'end' | 'cancel');
  }}>
      <ToggleGroupItem value="end" size="sm">{t("End||verb")}</ToggleGroupItem>
      <ToggleGroupItem value="cancel" size="sm">{t("Cancel")}</ToggleGroupItem>
    </ToggleGroup>} summary={summary} error={error} actions={<>
    <Button type="button" variant="outline" disabled={saving} onClick={onClose}>{t('Discard')}</Button>
    <Button type="button" variant={isEnd ? 'default' : 'destructive'} disabled={!ready || busy || saving} onClick={() => void submit()}>
      {saving ? t('Saving…') : isEnd ? t('End assignment') : t('Cancel assignment')}
    </Button>
  </>}>
    {isEnd && <div className="grid gap-5 @lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-2">
        <span className="text-sm font-medium">{t("Actual end date")}</span>
        <div className="flex flex-wrap gap-2">
          {assignment.end_date && <button type="button" className={whenChoice} aria-pressed={when === 'planned'} onClick={() => { setWhen('planned'); setCustomDate(''); }}>
            <strong className="text-sm font-medium">{date(assignment.end_date)}</strong>
            <small className="text-xs text-muted-foreground">{t("Planned end")}</small>
          </button>}
          <button type="button" className={whenChoice} aria-pressed={when === 'today'} onClick={() => { setWhen('today'); setCustomDate(''); }}>
            <strong className="text-sm font-medium">{date(day)}</strong>
            <small className="text-xs text-muted-foreground">{t("Today")}</small>
          </button>
        </div>
        <DateField value={customDate} min={assignment.start_date} max={lastAllowedDay} placeholder={t("Custom date")} aria-label={t("Custom end date")} onChange={value => { setWhen(value ? 'custom' : 'today'); setCustomDate(value); }} />
      </div>
      {reasonField}
    </div>}
    {!isEnd && cancellable && reasonField}
    {!isEnd && !cancellable && <p className={QUIET}>
      {t('Cancelling removes an assignment that never started. This one started on {date}, so it can only be ended.', { date: date(assignment.start_date) })}
    </p>}
  </PanelShell>;
}
function PersonCra({
  person,
  context,
  reloadSignal
}: {
  person: Person;
  context: RecordContext;
  reloadSignal: number;
}) {
  const employees = context.workspace.employees.filter(employee => employee.person_id === person.id).sort((a, b) => b.start_date.localeCompare(a.start_date));
  const preferred = employees.find(employee => employee.status !== 'ended') ?? employees[0];
  const [selected, setSelected] = useState(preferred?.id ?? '');
  const current = employees.find(employee => employee.id === selected) ?? preferred;
  if (!current) return <Empty>{t("No employment period yet. The monthly CRA starts with an employment record.")}</Empty>;
  return <>
    {employees.length > 1 && <UiField className="max-w-xl gap-1.5">
      <FieldLabel htmlFor={`cra-period-${person.id}`}>{t('Employment period')}</FieldLabel>
      <NativeSelect id={`cra-period-${person.id}`} className="w-full" value={current.id} onChange={event => setSelected(event.target.value)}>
        {employees.map(employee => <NativeSelectOption value={employee.id} key={employee.id}>{employee.role} · {date(employee.start_date)}{employee.end_date && ` ${t('to {date}', { date: date(employee.end_date) })}`} · {label(employee.status)}</NativeSelectOption>)}
      </NativeSelect>
    </UiField>}
    <CraScreen audience="admin" draftOwner={context.actorEmail} fixedEmployeeId={current.id} basePath={`/hr/people/${person.id}/cra`} reloadSignal={reloadSignal} />
  </>;
}
function History({
  person,
  context: {
    workspace,
    run,
    busy
  }
}: {
  person: Person;
  context: RecordContext;
}) {
  const events = workspace.events.filter(event => event.person_id === person.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return <>
    <Card>
      <CardContent>
        <Form run={run} busy={busy} title={t("Add an activity note")} button={t("Add note")} success={t("Activity recorded. Recruitment stage aging is unchanged.")} reset submit={data => ({
          kind: 'add_note',
          person_id: person.id,
          rationale: text(data, 'rationale')
        })}>
          <Field name="rationale" label={t("Note")} type="textarea" required />
        </Form>
      </CardContent>
    </Card>
    <Section title={t("Complete lifecycle timeline")}>
      {events.length ? <ol className="m-0 flex list-none flex-col p-0">
        {events.map(event => <li key={event.id} className="relative flex flex-col gap-1 border-l border-border pb-6 pl-5 last:pb-0 before:absolute before:top-1.5 before:-left-[5px] before:size-2.5 before:rounded-full before:border before:border-foreground before:bg-background">
          <strong className="text-sm font-medium">
            {label(event.kind)}
            {event.next_state && ` · ${label(event.next_state)}`}
          </strong>
          <small className="text-xs text-muted-foreground">{formatDateTime(event.created_at)} · {event.actor_email}{event.application_id ? ` · ${t('Application')}` : event.employee_id ? ` · ${t('Employment')}` : ''}</small>
          {event.rationale && <p className="m-0 text-sm whitespace-pre-wrap">
            {event.rationale}
          </p>}
        </li>)}
      </ol> : <Empty>{t('No activity yet.')}</Empty>}
    </Section>
  </>;
}
const aiTitles: Record<SuggestionKind, string> = {
  interview_prep: t('Prepare an interview'),
  profile_summary: t('Summarize the profile'),
  onboarding_plan: t('Draft an onboarding plan'),
  staffing_match: t('Explore project fit'),
  handover: t('Draft a handover'),
  alumni_reconnect: t('Draft an alumni reconnection'),
  job_description: t('Draft a job description')
};
export function AiPanel({
  person,
  application,
  employee,
  workspace,
  run,
  reload,
  kind,
  bare = false,
  cta
}: {
  person: Person;
  application?: Application;
  employee?: Employee;
  workspace: Workspace;
  run: RunCommand;
  reload: () => Promise<void>;
  kind: AssistanceRequest['kind'];
  /** Borderless variant for the Employment sections. */
  bare?: boolean;
  /** Button label in bare mode. */
  cta?: string;
}) {
  const {
    session
  } = useSession();
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const suggestions = workspace.suggestions.filter(suggestion => suggestion.kind === kind && suggestion.person_id === person.id && (!application || suggestion.application_id === application.id) && (!employee || suggestion.employee_id === employee.id)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  async function generate() {
    setGenerating(true);
    setError('');
    try {
      const token = await session?.getToken({
        template: 'supabase'
      });
      if (!token) throw new Error(t('Sign in again to generate a suggestion.'));
      await generateSuggestion({
        token,
        person_id: person.id,
        kind,
        ...(application ? {
          application_id: application.id
        } : {}),
        ...(employee ? {
          employee_id: employee.id
        } : {})
      });
      await reload();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setGenerating(false);
    }
  }
  const head = <div className="flex flex-wrap items-start justify-between gap-3">
    <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
      <h3 className="m-0 flex items-center gap-2 text-sm font-medium">
        <Sparkles className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        {aiTitles[kind]}
      </h3>
      {!bare && <p className={cn(QUIET, 'text-xs')}>{t("AI uses this record's permitted evidence. Review the sources and edit the draft before applying it.")}</p>}
    </div>
    <Button type="button" variant={bare ? 'ghost' : 'outline'} size="sm" disabled={generating} onClick={() => void generate()}>
      {generating ? t('Preparing draft…') : cta ?? t('Generate draft')}
    </Button>
  </div>;
  const body = <>
    {error && <ErrorText>
      {error}
    </ErrorText>}
    {suggestions.slice(0, 3).map(suggestion => {
      const parsed = assistancePayloadSchema.safeParse(suggestion.payload);
      const sources = z.array(assistanceSourceSchema).safeParse(suggestion.sources);
      if (!parsed.success) return <p role="alert" className="m-0 text-[13px] text-destructive" key={suggestion.id}>{t('This suggestion has an unsupported format and cannot be applied.')}</p>;
      const payload = parsed.data;
      const targetVersion = person.version;
      const stale = suggestion.status === 'stale' || suggestion.input_version !== targetVersion || !sources.success || sources.data.some(source => {
        const records = source.type === 'person' ? workspace.people : source.type === 'application' ? workspace.applications : source.type === 'employee' ? workspace.employees : source.type === 'opportunity' ? workspace.opportunities : source.type === 'task' ? workspace.tasks : source.type === 'assignment' ? workspace.assignments : source.type === 'project' ? workspace.projects : [];
        const record = records.find(item => item.id === source.id);
        return !record || record.version !== source.version;
      });
      return <div key={suggestion.id} className="flex flex-col gap-3 border-t border-border pt-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Tag tone={stale ? 'urgent' : suggestion.status === 'accepted' ? 'good' : 'quiet'}>
            {stale ? t('Source changed. Generate a fresh draft.') : label(suggestion.status)}
          </Tag>
          <small className="text-xs text-muted-foreground">{suggestion.model} · {date(suggestion.created_at)}</small>
        </div>
        <p className="m-0">
          {payload.summary}
        </p>
        <ol className="m-0 flex list-decimal flex-col gap-2.5 pl-5">
          {payload.items.map((item, index) => <li key={index} className="pl-1">
            <strong className="font-medium">
              {item.title}
            </strong>
            <p className="m-0 mt-0.5">
              {item.detail}
            </p>
            <span className="text-xs text-muted-foreground">
              {item.source_ids.map(id => sourceDescription(workspace, id)).join(' · ') || t('No specific source cited')}
            </span>
          </li>)}
        </ol>
        {sources.success && <div className="text-xs text-muted-foreground">{t('Sources: {list}', { list: sources.data.map(source => t('{source} (version {version})', { source: sourceDescription(workspace, source.id), version: source.version })).join(' · ') })}</div>}
        {suggestion.status === 'draft' && <div className="flex flex-wrap items-start gap-2">
          <Action run={run} disabled={stale} input={{
            kind: 'review_suggestion',
            suggestion_id: suggestion.id,
            status: 'accepted'
          }} success={t("Suggestion reviewed. No employment or hiring decision was changed.")}>{t("Accept as reviewed draft")}</Action>
          <Action run={run} input={{
            kind: 'review_suggestion',
            suggestion_id: suggestion.id,
            status: 'dismissed'
          }} success={t("Suggestion dismissed.")}>{t("Dismiss")}</Action>
        </div>}
        {kind === 'onboarding_plan' && suggestion.status === 'accepted' && !stale && employee && <Disclosure summary={t("Review and add an individual task")}>
          <Form run={run} button={t("Add reviewed task")} success={t("Reviewed task added to the plan.")} submit={data => ({
            kind: 'save_task',
            employee_id: employee.id,
            title: text(data, 'title'),
            phase: text(data, 'phase'),
            assignee: text(data, 'assignee'),
            due_date: nullable(data, 'due_date'),
            required: checked(data, 'required'),
            evidence: ''
          })}>
            <Field name="title" label={t("Task title")} options={payload.items.map(item => ({
              value: item.title,
              label: item.title
            }))} required />
            <Field name="phase" label={t("Phase")} options={options(['preboarding', 'onboarding', 'probation'])} value="onboarding" required />
            <Field name="assignee" label={t("Owner email")} type="email" required />
            <Field name="due_date" label={t("Due date")} type="date" required />
            <CheckField name="required" className="self-end pb-2">{t("Required before completion")}</CheckField>
          </Form>
        </Disclosure>}
        {kind === 'handover' && suggestion.status === 'accepted' && !stale && employee && <p className="m-0 flex items-center gap-1.5 text-xs text-muted-foreground"><AlertCircle className="size-3.5" aria-hidden="true" /> {t("Copy and edit the draft in Exit details. Saving it is a separate action.")}</p>}
      </div>;
    })}
    {!suggestions.length && <p className={cn(QUIET, 'text-xs')}>{t('No draft generated for this context yet.')}</p>}
  </>;
  if (bare) return <section className="flex flex-col gap-3 rounded-lg border border-dashed border-border p-4">
    {head}
    {body}
  </section>;
  return <Card size="sm" className="border-dashed">
    <CardContent className="flex flex-col gap-3">
      {head}
      {body}
    </CardContent>
  </Card>;
}
function sourceDescription(workspace: Workspace, id: string) {
  const person = workspace.people.find(item => item.id === id);
  if (person) return person.full_name;
  const employee = workspace.employees.find(item => item.id === id);
  if (employee) return t('{role} employment', { role: employee.role });
  const application = workspace.applications.find(item => item.id === id);
  if (application) return workspace.opportunities.find(item => item.id === application.opportunity_id)?.title ?? t('Application');
  const project = workspace.projects.find(item => item.id === id);
  if (project) return project.title;
  const interview = workspace.interviews.find(item => item.id === id);
  if (interview) return t('{kind} interview', { kind: label(interview.kind) });
  const task = workspace.tasks.find(item => item.id === id);
  if (task) return task.title;
  const exit = workspace.exits.find(item => item.id === id);
  if (exit) return t('Exit {date}', { date: date(exit.exit_date) });
  const assignment = workspace.assignments.find(item => item.id === id);
  if (assignment) return t('{project} assignment', { project: workspace.projects.find(item => item.id === assignment.project_id)?.title ?? t('Project') });
  return t('Record {id}', { id: id.slice(0, 8) });
}
