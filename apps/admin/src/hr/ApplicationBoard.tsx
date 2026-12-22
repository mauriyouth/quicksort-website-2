import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BriefcaseBusiness, Clock3 } from 'lucide-react';
import { errorMessage } from '@quicksort/hr-db';
import { cn } from 'cn';
import { t, tn } from '@quicksort/i18n';
import { NativeSelect, NativeSelectOption } from '@quicksort-sas/ui';
import { rankApplications } from './data';
import type { Application, ApplicationStage, Workspace } from './domain';
import { personName, stages, type RecordContext } from './PersonWorkspace';
import { positionUrl } from './positions';
import { SearchBox, avatarClass, initials, label, withParam } from './ui';

export type OpenPerson = (personId: string, applicationId?: string, employeeId?: string) => void;
export type PageContext = RecordContext & {
  open: OpenPerson;
};
/** Card order inside each stage column of the recruiting board (?sort=). */
type BoardSort = 'custom' | 'newest' | 'oldest' | 'stale' | 'moved' | 'name';
const BOARD_SORTS: Record<BoardSort, { title: string; compare: (workspace: Workspace) => (a: Application, b: Application) => number }> = {
  // Hand-set by dragging cards; cards never placed by hand follow, newest first.
  custom: { title: t('Custom order'), compare: () => (a, b) => (a.board_rank ?? Infinity) - (b.board_rank ?? Infinity) || b.created_at.localeCompare(a.created_at) },
  newest: { title: t('Newest applications'), compare: () => (a, b) => b.created_at.localeCompare(a.created_at) },
  oldest: { title: t('Oldest applications'), compare: () => (a, b) => a.created_at.localeCompare(b.created_at) },
  stale: { title: t('Longest in stage'), compare: () => (a, b) => a.stage_entered_at.localeCompare(b.stage_entered_at) },
  moved: { title: t('Recently moved'), compare: () => (a, b) => b.stage_entered_at.localeCompare(a.stage_entered_at) },
  name: { title: t('Name A–Z'), compare: workspace => (a, b) => personName(workspace, a.person_id).localeCompare(personName(workspace, b.person_id), undefined, { sensitivity: 'base' }) }
};
/**
 * The drag-and-drop stage board of active applications, with sort and search.
 * The Board tab shows every position (grouped, with a position filter);
 * a position's Pipeline tab passes only its own applications.
 */
export function ApplicationBoard({
  context,
  applications,
  showPositionFilter
}: {
  context: PageContext;
  applications: Application[];
  showPositionFilter: boolean;
}) {
  const {
    workspace,
    run,
    open,
    reload
  } = context;
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useState('');
  const [opportunityId, setOpportunityId] = useState('');
  const [overStage, setOverStage] = useState<ApplicationStage | ''>('');
  const [dragId, setDragId] = useState('');
  // Card under the pointer while dragging, and which half: the drop lands above or below it.
  const [dropAt, setDropAt] = useState<{ id: string; after: boolean } | null>(null);
  // Ranks just set by a drop, shown until the reload brings them back from the database.
  const [rankOverride, setRankOverride] = useState<Record<string, number>>({});
  const [orderError, setOrderError] = useState('');
  const openNeeds = workspace.opportunities.filter(opportunity => !opportunity.archived_at);
  const sortParam = new URLSearchParams(location.search).get('sort') ?? '';
  const sort: BoardSort = sortParam in BOARD_SORTS ? sortParam as BoardSort : 'custom';
  const shown = applications.map(application => application.id in rankOverride ? { ...application, board_rank: rankOverride[application.id] } : application).filter(application => application.status === 'active' && (!opportunityId || application.opportunity_id === opportunityId) && `${personName(workspace, application.person_id)} ${workspace.people.find(person => person.id === application.person_id)?.skills ?? ''}`.toLowerCase().includes(query.toLowerCase())).sort(BOARD_SORTS[sort].compare(workspace));
  /** Drops the dragged card above or below another one: moves stage first when needed, then saves the group's order. */
  const place = async (applicationId: string, target: Application, after: boolean, group: Application[]) => {
    const application = workspace.applications.find(item => item.id === applicationId);
    if (!application || application.id === target.id) return;
    setOrderError('');
    const ordered = group.map(item => item.id).filter(id => id !== application.id);
    ordered.splice(ordered.indexOf(target.id) + (after ? 1 : 0), 0, application.id);
    setRankOverride(Object.fromEntries(ordered.map((id, index) => [id, index + 1])));
    if (sort !== 'custom') navigate(withParam('sort', ''), { replace: true });
    try {
      if (application.stage !== target.stage) await run({
        kind: 'move_application',
        application_id: application.id,
        expected_version: application.version,
        to_stage: target.stage
      }, t('{name} moved to {stage}.', { name: personName(workspace, application.person_id), stage: label(target.stage) }));
      await rankApplications(ordered);
      await reload();
    } catch (failure) {
      // A failed stage move already reports itself through run.
      if (application.stage === target.stage) setOrderError(t('The new order could not be saved. {error}', { error: errorMessage(failure) }));
    } finally {
      setRankOverride({});
    }
  };
  // Grouped by position only on the all-positions board with no filter.
  const grouped = showPositionFilter && !opportunityId;
  return <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SearchBox value={query} change={setQuery} placeholder={t('Search applications by person or skill')} />
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <NativeSelect aria-label={t('Sort candidates')} className="w-full sm:w-52" value={sort} onChange={event => navigate(withParam('sort', event.target.value === 'custom' ? '' : event.target.value), { replace: true })}>
            {(Object.keys(BOARD_SORTS) as BoardSort[]).map(key => <NativeSelectOption key={key} value={key}>
              {BOARD_SORTS[key].title}
            </NativeSelectOption>)}
          </NativeSelect>
          {showPositionFilter && <NativeSelect aria-label={t('Hiring need')} className="w-full sm:w-64" value={opportunityId} onChange={event => setOpportunityId(event.target.value)}>
            <NativeSelectOption value="">{t('All hiring needs')}</NativeSelectOption>
            {openNeeds.map(opportunity => <NativeSelectOption key={opportunity.id} value={opportunity.id}>
              {opportunity.title}
            </NativeSelectOption>)}
          </NativeSelect>}
        </div>
      </div>
      <div className="group/board flex items-stretch gap-2.5 overflow-x-auto pb-3" aria-label={t('Recruitment stage board')} data-dragging={dragId ? '' : undefined}>
        {stages.map(stage => {
          const stageApplications = shown.filter(application => application.stage === stage);
          const empty = stageApplications.length === 0;
          const slim = empty && !dragId;
          const over = overStage === stage;
          return <section key={stage} className={cn('flex min-h-[360px] flex-col gap-2.5 rounded-xl border border-border bg-muted/50 p-3 transition-[flex-basis,max-width,background-color,border-color] duration-300 ease-out motion-reduce:transition-none', slim ? 'max-w-[148px] flex-[0_0_148px]' : 'max-w-[340px] flex-[1_0_260px]', over && 'border-faint bg-accent')} onDragOver={event => {
            if (event.dataTransfer.types.includes('text/plain')) {
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              setOverStage(stage);
            }
          }} onDragLeave={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOverStage(current => current === stage ? '' : current);
          }} onDrop={event => {
            event.preventDefault();
            setOverStage('');
            setDragId('');
            setDropAt(null);
            const applicationId = event.dataTransfer.getData('text/plain');
            const application = workspace.applications.find(item => item.id === applicationId);
            if (application && application.stage !== stage) void run({
              kind: 'move_application',
              application_id: application.id,
              expected_version: application.version,
              to_stage: stage
            }, t('{name} moved to {stage}.', { name: personName(workspace, application.person_id), stage: label(stage) })).catch(() => {});
          }}>
            <h3 className="m-0 flex min-h-11 items-start justify-between gap-2 px-1 pt-1 text-[13px] leading-snug font-medium">
              {label(stage)}
              <span className="num text-xs font-normal text-muted-foreground">
                {stageApplications.length}
              </span>
            </h3>
            {(!grouped ? [{ key: opportunityId, title: '', items: stageApplications }] : [...openNeeds.map(opportunity => ({ key: opportunity.id, title: opportunity.title, items: stageApplications.filter(application => application.opportunity_id === opportunity.id) })), {
              key: '',
              title: t('Hiring need'),
              items: stageApplications.filter(application => !openNeeds.some(opportunity => opportunity.id === application.opportunity_id))
            }]).filter(group => group.items.length).map(group => <div key={group.key} className="flex flex-col gap-2.5" role="group" aria-label={group.title || undefined}>
              {group.title && <h4 className="m-0 flex items-baseline justify-between gap-2 px-1 pt-1 text-xs font-medium text-muted-foreground">
                {group.key ? <button type="button" className="min-w-0 cursor-pointer truncate rounded-sm text-left underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring" title={t('Open position · {title}', { title: group.title })} onClick={() => navigate(positionUrl(group.key))}>{group.title}</button> : <span className="truncate">{group.title}</span>}
                <span className="num font-normal">{group.items.length}</span>
              </h4>}
              {group.items.map(application => {
              const person = workspace.people.find(item => item.id === application.person_id);
              const opportunity = workspace.opportunities.find(item => item.id === application.opportunity_id);
              const age = Math.max(0, Math.floor((Date.now() - new Date(application.stage_entered_at).getTime()) / 86400000));
              const openRecord = () => open(application.person_id, application.id);
              return <div className="relative flex cursor-grab flex-col gap-3 rounded-lg border border-border bg-card p-3.5 text-card-foreground transition-[border-color,opacity] duration-150 outline-none before:pointer-events-none before:absolute before:inset-x-0 before:hidden before:h-0.5 before:rounded-full before:bg-ring before:content-[''] hover:border-faint focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing data-dragging:opacity-40 data-[drop=after]:before:-bottom-[6px] data-[drop=after]:before:block data-[drop=before]:before:-top-[6px] data-[drop=before]:before:block" key={application.id} tabIndex={0} data-dragging={dragId === application.id ? '' : undefined} data-drop={dropAt?.id === application.id && dragId !== application.id ? dropAt.after ? 'after' : 'before' : undefined} draggable onDragStart={event => {
                event.dataTransfer.setData('text/plain', application.id);
                event.dataTransfer.effectAllowed = 'move';
                setDragId(application.id);
              }} onDragEnd={() => {
                setDragId('');
                setOverStage('');
                setDropAt(null);
              }} onDragOver={event => {
                if (!event.dataTransfer.types.includes('text/plain')) return;
                const box = event.currentTarget.getBoundingClientRect();
                const after = event.clientY > box.top + box.height / 2;
                setDropAt(current => current?.id === application.id && current.after === after ? current : { id: application.id, after });
              }} onDragLeave={event => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropAt(current => current?.id === application.id ? null : current);
              }} onDrop={event => {
                event.preventDefault();
                event.stopPropagation();
                const after = dropAt?.id === application.id ? dropAt.after : false;
                setOverStage('');
                setDragId('');
                setDropAt(null);
                void place(event.dataTransfer.getData('text/plain'), application, after, group.items);
              }} onClick={openRecord} onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  openRecord();
                }
              }}>
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className={cn(avatarClass, 'size-8')} aria-hidden="true">
                    {initials(person?.full_name ?? t('Unknown person'))}
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-sm font-medium">
                      {person?.full_name ?? t('Unknown person')}
                    </strong>
                    {showPositionFilter && opportunityId && <small className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {opportunity?.title ?? t('Hiring need')}
                    </small>}
                  </span>
                </div>
                {(() => {
                  // Current position from the CV (no end month), else the newest one.
                  const position = person?.experience.find(item => !item.end) ?? [...(person?.experience ?? [])].sort((a, b) => b.start.localeCompare(a.start))[0];
                  const role = position ? [position.title, position.company].filter(Boolean).join(' · ') : '';
                  return role ? <p className="m-0 flex min-w-0 items-center gap-1.5 text-xs text-foreground/80" title={role}>
                    <BriefcaseBusiness className="size-3 flex-none" aria-hidden="true" />
                    <span className="truncate">{position?.end ? t('Previously {role}', { role }) : role}</span>
                  </p> : null;
                })()}
                {person?.headline && <p className="m-0 line-clamp-2 text-xs leading-normal text-muted-foreground" title={person.headline}>
                  {person.headline}
                </p>}
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1"><Clock3 className="size-3" aria-hidden="true" />{tn(age, '{count} day in stage', '{count} days in stage')} · {label(application.source)}</span>
                </div>
              </div>;
            })}
            </div>)}
            {empty && <div className={cn('flex min-h-14 items-center justify-center rounded-lg border border-dashed border-border px-2 py-3.5 text-center text-xs text-muted-foreground group-data-dragging/board:border-faint', slim ? 'flex-none' : 'flex-1', over && 'text-foreground')}>
              {dragId ? over ? t('Release to move here') : t('Drop here') : slim ? t('Empty') : t('No candidates')}
            </div>}
          </section>;
        })}
      </div>
      {orderError && <p className="m-0 text-xs text-destructive" role="alert">{orderError}</p>}
      <p className="m-0 text-xs text-muted-foreground">{t('Drag a candidate above or below another to set their order, onto another stage to move them, or click a card to open the full record.')}</p>
  </>;
}
