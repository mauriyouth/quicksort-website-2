import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { Badge, Button, ButtonGroup, Card, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@quicksort-sas/ui';
import { errorMessage } from '@quicksort/hr-db';
import { formatDate, t, tn } from '@quicksort/i18n';
import { EmptyState, PageAlerts, PageHeading, linkButton } from '../ui';
import { Section, ViewTabs } from '../hr/ui';
import { loadTeamMonth, unvalidateMonth, validateMonth } from './data';
import { currentMonth, monthSchema, shiftMonth } from './domain';
import { fmtDays } from './balances';
import { byAttention, countStates, monthPath, teamCras, type CraState, type TeamCra, type TeamRow } from './team';

/**
 * HR → CRA: every consultant's CRA for one month, and the admin/HR sign-off
 * that unlocks invoicing (spec 2026-12-22-cra-validation-design.md).
 * The HR Overview shows the current month through CraOverviewPanel.
 */

const LEAVE = new Set(['paid_leave', 'rtt', 'unpaid_leave']);
const localToday = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const monthTitle = (month: string) => formatDate(`${month}-01T12:00:00`, { month: 'long', year: 'numeric' });
const personCra = (cra: TeamCra, month: string) => `/hr/people/${cra.person_id}/cra/${month.slice(0, 4)}/${month.slice(5, 7)}`;

/** One month of team CRAs, with validate / reopen that reload the month afterwards. */
function useTeamMonth(month: string) {
  const [rows, setRows] = useState<TeamRow[] | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let live = true;
    setError('');
    loadTeamMonth(month).then(data => { if (live) setRows(data); }, failure => { if (live) setError(errorMessage(failure)); });
    return () => { live = false; };
  }, [month, reload]);
  const cras = useMemo(() => rows ? teamCras(rows, month, localToday()) : null, [rows, month]);
  const act = useCallback(async (key: string, work: () => Promise<string>) => {
    setBusy(key); setError(''); setMessage('');
    try { setMessage(await work()); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(null); setReload(value => value + 1); }
  }, []);
  const validate = (cra: TeamCra) => act(cra.employee_id, async () => {
    await validateMonth({ employeeId: cra.employee_id, month, version: cra.version });
    return t('{name}’s CRA is validated.', { name: cra.full_name });
  });
  const reopen = (cra: TeamCra) => act(cra.employee_id, async () => {
    await unvalidateMonth({ employeeId: cra.employee_id, month });
    return t('{name}’s CRA is open again.', { name: cra.full_name });
  });
  const validateAll = (list: TeamCra[]) => act('all', async () => {
    for (const cra of list) await validateMonth({ employeeId: cra.employee_id, month, version: cra.version });
    return tn(list.length, '{count} CRA validated.', '{count} CRAs validated.');
  });
  return { cras, error, message, busy, validate, reopen, validateAll };
}

function stateLabel(cra: TeamCra) {
  if (cra.state === 'missing') return t('Missing||cra');
  if (cra.state === 'in_progress') return t('In progress||cra');
  if (cra.state === 'complete') return t('Complete');
  return t('Validated');
}
export function CraStateBadge({ cra }: { cra: TeamCra }) {
  const variant = cra.state === 'validated' ? 'success' : cra.state === 'missing' ? 'destructive' : cra.state === 'in_progress' ? 'warning' : 'secondary';
  return <Badge variant={variant}>{cra.state === 'validated' && <Check data-icon="inline-start" aria-hidden="true" />}{stateLabel(cra)}</Badge>;
}
function stateDetail(cra: TeamCra) {
  if (cra.state === 'validated') return cra.validated_at ? t('By {who} on {date}', { who: cra.validated_by ?? t('migration'), date: formatDate(cra.validated_at, { day: 'numeric', month: 'short' }) }) : '';
  if (cra.unfilled) return tn(cra.unfilled, '{count} day unfilled', '{count} days unfilled');
  return cra.state === 'complete' ? t('To validate') : '';
}

/** Route /hr/cra/:year/:month. Bare /hr/cra opens the previous month, like Invoicing. */
export function TeamCraPage() {
  const { year = '', month: mm = '' } = useParams();
  const month = `${year}-${mm}`;
  if (!year) return <Navigate to={monthPath(shiftMonth(currentMonth(), -1))} replace />;
  // Old /hr/cra/<employee id>/… links: the person's CRA now lives on their page.
  if (!monthSchema.safeParse(month).success) return <Navigate to="/hr/people" replace />;
  return <TeamCraMonth key={month} month={month} />;
}

type Filter = 'all' | 'to_validate' | 'validated' | 'missing';
function TeamCraMonth({ month }: { month: string }) {
  const navigate = useNavigate();
  const { cras, error, message, busy, validate, reopen, validateAll } = useTeamMonth(month);
  const [filter, setFilter] = useState<Filter>('all');
  const counts = cras ? countStates(cras) : null;
  const complete = cras?.filter(cra => cra.state === 'complete') ?? [];
  const keep: Record<Filter, (state: CraState) => boolean> = {
    all: () => true,
    to_validate: state => state === 'complete' || state === 'in_progress',
    validated: state => state === 'validated',
    missing: state => state === 'missing',
  };
  const shown = (cras ?? []).filter(cra => keep[filter](cra.state)).sort(byAttention);
  const go = (delta: number) => navigate(monthPath(shiftMonth(month, delta)));
  return <div className="@container flex flex-col gap-6">
    <PageHeading title={t('CRA')} action={<Button disabled={!complete.length || busy !== null} onClick={() => void validateAll(complete)}>
      <Check data-icon="inline-start" aria-hidden="true" />{t('Validate all complete ({count})', { count: complete.length })}
    </Button>}>
      {t('Every consultant’s timesheet for the month. A CRA is invoiced only once an admin or HR has validated it; validating locks it for the consultant.')}
    </PageHeading>
    <PageAlerts error={error} />
    {message && <p role="status" className="m-0 text-sm text-muted-foreground">{message}</p>}
    <div className="flex flex-wrap items-center gap-3">
      <ButtonGroup aria-label={t('CRA month')}>
        <Button variant="outline" size="icon" aria-label={t('Previous month')} onClick={() => go(-1)}><ChevronLeft /></Button>
        <span className="flex h-9 min-w-40 items-center justify-center border-y border-border px-3 text-sm font-medium capitalize">{monthTitle(month)}</span>
        <Button variant="outline" size="icon" aria-label={t('Next month')} onClick={() => go(1)}><ChevronRight /></Button>
      </ButtonGroup>
    </div>
    <ViewTabs label={t('CRA status')} value={filter} onChange={value => setFilter(value as Filter)} items={[
      { value: 'all', title: t('All'), count: cras?.length },
      { value: 'to_validate', title: t('To validate'), count: counts ? counts.complete + counts.in_progress : undefined },
      { value: 'validated', title: t('Validated'), count: counts?.validated },
      { value: 'missing', title: t('Missing||cra'), count: counts?.missing },
    ]} />
    {!cras && !error && <p role="status" className="m-0 text-sm text-muted-foreground">{t('Loading CRA…')}</p>}
    {cras && !shown.length && <EmptyState title={cras.length ? t('Nobody in this view') : t('Nobody was employed this month')} />}
    {shown.length > 0 && <Card className="py-0">
      <Table aria-label={t('CRA {month}', { month: monthTitle(month) })}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('Consultant')}</TableHead>
            <TableHead>{t('Projects')}</TableHead>
            <TableHead>{t('Leave')}</TableHead>
            <TableHead>{t('Status')}</TableHead>
            <TableHead><span className="sr-only">{t('Actions')}</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map(cra => {
            const leave = cra.entries.filter(entry => LEAVE.has(entry.status)).reduce((sum, entry) => sum + (entry.part === 'full' ? 1 : 0.5), 0);
            return <TableRow key={cra.employee_id}>
              <TableCell className="h-auto py-3">
                <Link to={personCra(cra, month)} className="font-medium underline-offset-4 hover:underline">{cra.full_name}</Link>
                {cra.role && <small className="mt-1 block text-xs text-muted-foreground">{cra.role}</small>}
              </TableCell>
              <TableCell className="whitespace-normal text-sm">
                {cra.projects.length ? cra.projects.map(project => <span key={project.project_id} className="block">{project.client_name} · {t('{days} d', { days: fmtDays(project.days) })}</span>) : <span className="text-muted-foreground">—</span>}
              </TableCell>
              <TableCell className="num text-sm">{leave ? t('{days} d', { days: fmtDays(leave) }) : '—'}</TableCell>
              <TableCell className="h-auto py-3">
                <CraStateBadge cra={cra} />
                {stateDetail(cra) && <small className="mt-1 block text-xs text-muted-foreground">{stateDetail(cra)}</small>}
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-1.5">
                  <Link to={personCra(cra, month)} className={linkButton({ variant: 'outline', size: 'sm' })}>{t('Open')}</Link>
                  {cra.state === 'validated'
                    ? <Button variant="outline" size="sm" disabled={busy !== null || cra.invoiced} title={cra.invoiced ? t('Invoiced: the CRA stays validated.') : undefined} onClick={() => void reopen(cra)}>{t('Reopen')}</Button>
                    : cra.state !== 'missing' && <Button size="sm" disabled={busy !== null} onClick={() => void validate(cra)}>{busy === cra.employee_id ? t('Validating…') : t('Validate')}</Button>}
                </div>
              </TableCell>
            </TableRow>;
          })}
        </TableBody>
      </Table>
    </Card>}
  </div>;
}

/** HR Overview: the current month at a glance; the ones still to sign off first. */
export function CraOverviewPanel() {
  const month = currentMonth();
  const { cras, error, busy, validate } = useTeamMonth(month);
  const counts = cras ? countStates(cras) : null;
  const pending = (cras ?? []).filter(cra => cra.state !== 'validated').sort(byAttention);
  return <Section title={t('CRA · {month}', { month: monthTitle(month) })}
    detail={counts ? t('{validated} validated · {complete} to validate · {progress} in progress · {missing} missing', { validated: counts.validated, complete: counts.complete, progress: counts.in_progress, missing: counts.missing }) : undefined}
    action={<Link to={monthPath(month)} className={linkButton({ variant: 'outline', size: 'sm' })}>{t('Open the CRA page')}</Link>}>
    <PageAlerts error={error} />
    {!cras && !error && <p role="status" className="m-0 text-sm text-muted-foreground">{t('Loading CRA…')}</p>}
    {cras && !pending.length && <EmptyState title={cras.length ? t('Every CRA for {month} is validated.', { month: monthTitle(month) }) : t('Nobody was employed this month')} />}
    {pending.length > 0 && <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
      {pending.slice(0, 8).map(cra => <div key={cra.employee_id} className="flex items-center justify-between gap-4 px-4 py-3">
        <div className="flex min-w-0 flex-col gap-1">
          <strong className="truncate text-sm font-medium">{cra.full_name}</strong>
          <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"><CraStateBadge cra={cra} />{stateDetail(cra)}</span>
        </div>
        {cra.state === 'complete'
          ? <Button size="sm" disabled={busy !== null} onClick={() => void validate(cra)}>{busy === cra.employee_id ? t('Validating…') : t('Validate')}</Button>
          : <Link to={personCra(cra, month)} className={linkButton({ variant: 'outline', size: 'sm' })}>{t('Open')}</Link>}
      </div>)}
      {pending.length > 8 && <Link to={monthPath(month)} className="block px-4 py-2.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">{t('See all {count} on the CRA page', { count: pending.length })}</Link>}
    </div>}
  </Section>;
}
