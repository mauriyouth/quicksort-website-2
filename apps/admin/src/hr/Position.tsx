import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Archive, ArchiveRestore, ArrowLeft, ChevronDown, Plus, Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Card,
  CardContent,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@quicksort-sas/ui';
import { slugify } from '@quicksort/hr-db/validation';
import { t, tn } from '@quicksort/i18n';
import { cn } from 'cn';
import { AddCandidate } from './AddCandidate';
import { ApplicationBoard, type PageContext } from './ApplicationBoard';
import type { CommandResult, JobPost, Opportunity, PositionStatus } from './domain';
import { personName } from './PersonWorkspace';
import { CONTRACT_TYPES, POSITIONS_LIST, canAddCandidates, positionStatusLabel, positionUrl, type PositionTab } from './positions';
import { Empty, Field, Form, PersonLink, SearchMultiField, Section, Tag, ViewTabs, date, label, nullable, text } from './ui';

/** The position page tabs, in order. A new tab is one more entry (and its panel below). */
export const POSITION_TABS: { value: PositionTab; title: string }[] = [
  { value: 'pipeline', title: t('Pipeline') },
  { value: 'post', title: t('Job post') },
  { value: 'details', title: t('Details') },
];
const STATUSES: PositionStatus[] = ['draft', 'open', 'filled', 'closed'];

/** Details of a position: who and why we hire. The title comes from the job post once there is one. */
export function RequisitionForm({
  opportunity,
  onSaved,
  onDirtyChange,
  context: { workspace, run, busy, actorEmail }
}: {
  opportunity?: Opportunity;
  onSaved?: (result: CommandResult | void) => void;
  onDirtyChange?: (dirty: boolean) => void;
  context: PageContext;
}) {
  const job = workspace.jobs.find(item => item.id === opportunity?.job_id);
  const save: typeof run = async (input, success) => {
    const result = await run(input, success);
    onSaved?.(result);
    return result;
  };
  return <Form run={save} busy={busy} onDirtyChange={onDirtyChange} button={t('Save details')} choices={opportunity ? undefined : [
    { value: 'draft', label: t('Save as draft') },
    { value: 'open', label: t('Create and open') },
  ]} success={opportunity ? t('Position updated.') : t('Position created.')} submit={data => ({
    // Every stored field is sent, so saving never clears one.
    ...(opportunity
      ? { kind: 'update_requisition', opportunity_id: opportunity.id, expected_version: opportunity.version }
      : { kind: 'create_requisition', status: text(data, 'choice') === 'open' ? 'open' : 'draft' }),
    title: job?.title ?? text(data, 'title'),
    hiring_mode: text(data, 'hiring_mode'),
    skill_family: text(data, 'skill_family'),
    owner_email: text(data, 'owner_email'),
    project_id: nullable(data, 'project_id'),
    client_ids: data.getAll('client_ids').map(String),
    client_need: text(data, 'client_need'),
    target_tjm: text(data, 'target_tjm') ? Number(text(data, 'target_tjm')) : null,
    justification: text(data, 'justification')
  })}>
    {job ? <p className="col-span-full m-0 text-[13px] text-muted-foreground">{t('The title comes from the job post “{title}”.', { title: job.title })}</p> : <Field name="title" label={t('Position title')} value={opportunity?.title} required />}
    <Field name="hiring_mode" label={t('Hiring mode')} value={opportunity?.hiring_mode ?? 'sur_mission'} options={[
      { value: 'sur_mission', label: t('For a client mission') },
      { value: 'sur_profil', label: t('Ahead of demand') }
    ]} required />
    <Field name="skill_family" label={t('Skill family')} value={opportunity?.skill_family} />
    <Field name="owner_email" label={t('Hiring owner')} type="email" value={opportunity?.owner_email ?? actorEmail} required />
    <Field name="project_id" label={t('Staffing project')} options={workspace.projects.map(project => ({ value: project.id, label: project.title }))} value={opportunity?.project_id} />
    <SearchMultiField name="client_ids" label={t('Linked clients')} values={opportunity?.client_ids ?? []} options={workspace.clients.map(client => ({ value: client.id, label: client.name }))} placeholder={t('Search clients…')} hint={t('Search and add one or several clients behind this position.')} />
    <Field name="target_tjm" label={t('Target daily rate (TJM)')} type="number" min={0} step="1" value={opportunity?.target_tjm} />
    <Field name="client_need" label={t('Client need')} type="textarea" value={opportunity?.client_need} />
    <Field name="justification" label={t('Commercial hiring justification')} type="textarea" value={opportunity?.justification} hint={t('For a profile hire, explain the pipeline demand and expected staffing.')} />
  </Form>;
}

/** The public job post of a position. Saving never publishes: the website switch does. */
function JobPostForm({ opportunity, job, onDirtyChange, context: { run, busy } }: { opportunity: Opportunity; job?: JobPost; onDirtyChange: (dirty: boolean) => void; context: PageContext }) {
  return <Form run={run} busy={busy} onDirtyChange={onDirtyChange} button={t('Save job post')} success={job ? t('Job post saved.') : t('Job post saved. Turn on “On the website” to publish it.')} submit={data => ({
    kind: 'save_position_post',
    opportunity_id: opportunity.id,
    expected_version: opportunity.version,
    title: text(data, 'title'),
    slug: slugify(text(data, 'slug')),
    department: text(data, 'department'),
    location: text(data, 'location'),
    employment_type: text(data, 'employment_type'),
    description: text(data, 'description'),
    linkedin_url: text(data, 'linkedin_url')
  })}>
    <Field name="title" label={t('Job title')} value={job?.title ?? opportunity.title} maxLength={200} required />
    <Field name="slug" label={t('URL slug')} value={job?.slug ?? slugify(opportunity.title)} required hint={t('Lowercase words joined by hyphens, e.g. senior-ai-engineer.')} />
    <Field name="department" label={t('Department')} value={job?.department ?? 'Engineering'} required />
    <Field name="location" label={t('Location')} value={job?.location ?? 'Paris, France'} required />
    <Field name="employment_type" label={t('Contract type')} value={job?.employment_type ?? 'Permanent (CDI)'} options={CONTRACT_TYPES} required />
    <Field name="linkedin_url" label={t('LinkedIn application URL')} type="url" value={job?.linkedin_url} required />
    <Field name="description" label={t('Job description')} type="textarea" rows={8} maxLength={20000} value={job?.description} required />
  </Form>;
}

function BackLink() {
  return <Link to={POSITIONS_LIST} className="inline-flex w-fit items-center gap-1.5 text-[13px] text-muted-foreground no-underline hover:text-foreground"><ArrowLeft className="size-3.5" aria-hidden="true" />{t('Recruiting · Positions')}</Link>;
}
const heading = 'm-0 font-heading text-[28px] leading-none font-medium tracking-[-0.02em]';

/** /hr/recruiting/positions/<id>[/post|/details]: one position, its pipeline, job post and details. */
export function PositionPage({
  positionId,
  tab,
  context
}: {
  positionId: string;
  tab: PositionTab;
  context: PageContext;
}) {
  const navigate = useNavigate();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [adding, setAdding] = useState(false);
  // Unsaved edits on the post or details tab. A status or website change reloads
  // the position and remounts its forms, so those controls wait for a save.
  const [dirty, setDirty] = useState(false);
  const { workspace, run, busy, open } = context;
  if (positionId === 'new') return <div className="flex min-w-0 flex-col gap-6">
    <header className="flex flex-col gap-4 border-b border-border pb-5">
      <BackLink />
      <h1 className={heading}>{t('New position')}</h1>
    </header>
    <Card size="sm">
      <CardContent>
        <RequisitionForm context={context} onSaved={result => {
          if (result?.opportunity_id) navigate(positionUrl(result.opportunity_id, 'post'), { replace: true });
        }} />
      </CardContent>
    </Card>
  </div>;
  const opportunity = workspace.opportunities.find(item => item.id === positionId);
  if (!opportunity) return <div className="flex min-w-0 flex-col gap-6">
    <BackLink />
    <Empty>{t('This position no longer exists. It may have been deleted.')}</Empty>
  </div>;
  const applications = workspace.applications.filter(application => application.opportunity_id === opportunity.id);
  const active = applications.filter(application => application.status === 'active');
  const past = applications.filter(application => application.status !== 'active').sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const job = workspace.jobs.find(item => item.id === opportunity.job_id);
  const archived = !!opportunity.archived_at;
  const versioned = { opportunity_id: opportunity.id, expected_version: opportunity.version };
  const quiet = (promise: Promise<unknown>) => void promise.catch(() => {});
  const setStatus = (status: PositionStatus) => {
    if (status !== opportunity.status) quiet(run({ kind: 'set_position_status', ...versioned, status }, t('Position marked {status}.', { status: positionStatusLabel(status) })));
  };
  const setPublished = (published: boolean) => quiet(run({ kind: 'set_position_published', ...versioned, published }, published ? t('The job post is on the website.') : t('The job post is off the website.')));
  const archive = () => quiet(run({ kind: 'archive_requisition', ...versioned }, t('Position archived.')));
  const restore = () => quiet(run({ kind: 'restore_requisition', ...versioned }, t('Position restored.')));
  const remove = () => quiet(run({ kind: 'delete_requisition', ...versioned }, t('Position “{title}” deleted.', { title: opportunity.title })).then(() => navigate(POSITIONS_LIST, { replace: true })));
  const archiveBlocked = active.length > 0;
  const deleteBlocked = applications.length > 0;
  const published = !!job?.published;
  // Why the post cannot go on the website (taking it off is always allowed).
  const offReason = archived ? t('Restore the position first.') : opportunity.status !== 'open' ? t('Only an open position can be on the website.') : !job ? t('Write the job post first.') : '';
  // Why no candidate can be added (the database takes applications on open positions only).
  const addReason = archived ? t('Restore the position first.') : !canAddCandidates(opportunity) ? t('Only an open position takes new candidates.') : '';
  const dirtyReason = dirty ? t('Save or discard your changes first.') : '';
  const websiteReason = dirtyReason || (!published ? offReason : '');
  const addButton = <Button variant="pivot" disabled={busy || !!addReason} onClick={() => setAdding(true)}><Plus aria-hidden="true" /> {t('Add candidate')}</Button>;
  const statusMenu = <DropdownMenu>
    <DropdownMenuTrigger render={<Button variant="outline" size="sm" disabled={busy || dirty} aria-label={t('Status: {status}', { status: positionStatusLabel(opportunity.status) })} />}>
      <span aria-hidden="true" className={cn('size-2 rounded-full', opportunity.status === 'open' ? 'bg-success' : 'bg-muted-foreground/50')} />
      {positionStatusLabel(opportunity.status)}
      <ChevronDown aria-hidden="true" />
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" className="w-48">
      <DropdownMenuGroup>
        <DropdownMenuLabel>{t('Position status')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={opportunity.status} onValueChange={value => setStatus(value as PositionStatus)}>
          {/* A position that had candidates cannot go back to draft. */}
          {STATUSES.map(status => <DropdownMenuRadioItem key={status} value={status} disabled={status === 'draft' && applications.length > 0}>{positionStatusLabel(status)}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>
    </DropdownMenuContent>
  </DropdownMenu>;
  const website = <span className="inline-flex items-center gap-2 text-[13px]">
    <Switch size="sm" aria-label={t('On the website')} checked={published} disabled={busy || !!websiteReason} onCheckedChange={value => setPublished(value === true)} />
    <span aria-hidden="true" className={cn(!published && 'text-muted-foreground')}>{t('On the website')}</span>
  </span>;
  return <div className="flex min-w-0 flex-col gap-6">
    <header className="flex flex-col gap-4">
      <BackLink />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className={heading}>{opportunity.title}</h1>
            {archived ? <Tag tone="quiet">{t('Archived||hr need')}</Tag> : dirtyReason ? <Tooltip>
              <TooltipTrigger render={<span tabIndex={0} className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring" />}>{statusMenu}</TooltipTrigger>
              <TooltipContent>{dirtyReason}</TooltipContent>
            </Tooltip> : statusMenu}
            {websiteReason ? <Tooltip>
              <TooltipTrigger render={<span tabIndex={0} className="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />}>{website}</TooltipTrigger>
              <TooltipContent>{websiteReason}</TooltipContent>
            </Tooltip> : website}
          </div>
          <p className="m-0 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
            <span>{opportunity.hiring_mode === 'sur_mission' ? t('Client mission') : t('Ahead of demand')}</span>
            <span aria-hidden="true">·</span>
            <span>{opportunity.owner_email || t('Unassigned')}</span>
            <span aria-hidden="true">·</span>
            <span>{tn(applications.length, '{active} active of {count} application', '{active} active of {count} applications', { active: active.length })}</span>
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <div className="flex flex-wrap gap-2">
            {addReason ? <Tooltip>
              <TooltipTrigger render={<span tabIndex={0} className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring" />}>{addButton}</TooltipTrigger>
              <TooltipContent>{addReason}</TooltipContent>
            </Tooltip> : addButton}
            {archived ? <Button variant="outline" disabled={busy} onClick={restore}><ArchiveRestore aria-hidden="true" /> {t('Restore')}</Button> : <Button variant="outline" disabled={busy || archiveBlocked} onClick={archive}><Archive aria-hidden="true" /> {t('Archive')}</Button>}
            <Button variant="destructive" disabled={busy || deleteBlocked} onClick={() => setConfirmDelete(true)}><Trash2 aria-hidden="true" /> {t('Delete')}</Button>
          </div>
          {(deleteBlocked || (!archived && archiveBlocked)) && <p className="m-0 max-w-sm text-right text-xs text-muted-foreground">
            {!archived && archiveBlocked ? `${tn(active.length, 'Close its {count} active application to archive it.', 'Close its {count} active applications to archive it.')} ` : ''}
            {deleteBlocked ? t('Positions with applications can only be archived, so candidate history is kept.') : ''}
          </p>}
        </div>
      </div>
    </header>
    <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('Delete “{title}”?', { title: opportunity.title })}</AlertDialogTitle>
          <AlertDialogDescription>{t('The position and its job post are deleted for good. Linked clients are kept. To hide it but keep it, archive it instead.')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => {
            setConfirmDelete(false);
            remove();
          }}>{t('Delete')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    {adding && <AddCandidate context={context} positionId={opportunity.id} close={() => setAdding(false)} />}
    {archived && <p className="m-0 rounded-lg border border-border bg-muted/50 px-4 py-3 text-[13px] text-muted-foreground">{t('Archived on {date}. It is hidden from the recruiting board, off the website and takes no new candidates. Restore it to edit it.', { date: date(opportunity.archived_at) })}</p>}
    {(opportunity.status === 'filled' || opportunity.status === 'closed') && active.length > 0 && <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-muted/50 px-4 py-3 text-[13px]">
      {tn(active.length, '{count} candidate is still in this pipeline', '{count} candidates are still in this pipeline')}
      <Link to={positionUrl(opportunity.id)} className="font-medium text-foreground underline underline-offset-4">{t('Review them')}</Link>
    </p>}
    <ViewTabs label={t('Position views')} value={tab} onChange={value => navigate(positionUrl(opportunity.id, value as PositionTab))} items={POSITION_TABS.map(item => item.value === 'pipeline' ? { ...item, count: active.length } : item)} />
    {tab === 'pipeline' && <>
      {active.length ? <ApplicationBoard context={context} applications={applications} showPositionFilter={false} /> : <Empty>
        {addReason ? `${t('No candidates in this pipeline.')} ${addReason}` : t('No candidates in this pipeline yet. Use “Add candidate” to add someone you know or a new CV.')}
      </Empty>}
      {past.length > 0 && <Section title={t('Past candidates')}>
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Candidate')}</TableHead>
                <TableHead>{t('Stage')}</TableHead>
                <TableHead>{t('Status')}</TableHead>
                <TableHead>{t('Applied')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {past.map(application => <TableRow key={application.id}>
                <TableCell className="h-auto py-3">
                  <PersonLink personId={application.person_id} name={personName(workspace, application.person_id)} detail={workspace.people.find(person => person.id === application.person_id)?.headline} open={() => open(application.person_id, application.id)} />
                </TableCell>
                <TableCell>{label(application.stage)}</TableCell>
                <TableCell><Tag tone={application.status === 'hired' ? 'good' : 'quiet'}>{label(application.status)}</Tag></TableCell>
                <TableCell>{date(application.created_at)}</TableCell>
              </TableRow>)}
            </TableBody>
          </Table>
        </Card>
      </Section>}
    </>}
    {tab === 'post' && <Card size="sm">
      <CardContent>
        {archived ? <Empty>{t('Restore the position to edit its job post.')}</Empty> : <JobPostForm key={opportunity.version} opportunity={opportunity} job={job} onDirtyChange={setDirty} context={context} />}
      </CardContent>
    </Card>}
    {tab === 'details' && <Card size="sm">
      <CardContent>
        {archived ? <Empty>{t('Restore the position to edit its details.')}</Empty> : <RequisitionForm key={opportunity.version} opportunity={opportunity} onDirtyChange={setDirty} context={context} />}
      </CardContent>
    </Card>}
  </div>;
}
