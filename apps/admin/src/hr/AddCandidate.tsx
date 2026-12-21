import { useState } from 'react';
import { useSession } from '@clerk/react';
import { UserPlus } from 'lucide-react';
import { errorMessage } from '@quicksort/hr-db';
import { t } from '@quicksort/i18n';
import { cn } from 'cn';
import { Button, Field as UiField, FieldLabel, NativeSelect, NativeSelectOption, RadioGroup, RadioGroupItem } from '@quicksort-sas/ui';
import type { PageContext } from './ApplicationBoard';
import type { Opportunity, Person } from './domain';
import { Intake } from './Intake';
import { canAddCandidates } from './positions';
import { copyCv } from './recruitmentCv';
import { Dialog, Empty, SearchBox, Tag, label } from './ui';

const SOURCES = ['rediscovery', 'referral', 'linkedin', 'career_site', 'job_board', 'spontaneous', 'other'];

/**
 * Starts an application. From a position (`positionId`): search everyone not
 * currently employed and pick one, or add a new person from a CV. From the
 * talent pool (`personId`): pick one of the open positions.
 */
export function AddCandidate({
  context,
  positionId,
  personId,
  close
}: {
  context: PageContext;
  positionId?: string;
  /** The person to add, when there is no position yet (talent pool). */
  personId?: string;
  close: () => void;
}) {
  const { workspace, run, busy, open, actorEmail } = context;
  const { session } = useSession();
  const position = workspace.opportunities.find(item => item.id === positionId);
  const fixedPerson = workspace.people.find(item => item.id === personId);
  const active = workspace.applications.filter(application => application.status === 'active');
  const employed = new Set(workspace.employees.filter(employee => employee.status !== 'ended').map(employee => employee.person_id));
  // From the talent pool: a person can't hold two active applications for the same position.
  const positions = workspace.opportunities.filter(opportunity => canAddCandidates(opportunity) && !active.some(application => application.person_id === personId && application.opportunity_id === opportunity.id));
  const [query, setQuery] = useState('');
  const [pickedPerson, setPickedPerson] = useState('');
  const [pickedPosition, setPickedPosition] = useState(positions[0]?.id ?? '');
  const [source, setSource] = useState('rediscovery');
  const [intake, setIntake] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState<{ personId: string; applicationId: string; text: string } | null>(null);

  const needle = query.trim().toLowerCase();
  const people = workspace.people
    .filter(item => !employed.has(item.id) && (!needle || `${item.full_name} ${item.headline} ${item.skills} ${item.location}`.toLowerCase().includes(needle)))
    .sort((a, b) => a.full_name.localeCompare(b.full_name, undefined, { sensitivity: 'base' }));
  // Only a pick the search still shows can be added.
  const person = fixedPerson ?? people.find(item => item.id === pickedPerson);
  const target = position ?? positions.find(item => item.id === pickedPosition);
  async function add(person: Person, target: Opportunity) {
    setSaving(true);
    setError('');
    try {
      const result = await run({ kind: 'create_application', person_id: person.id, opportunity_id: target.id, source }, t('{name} added to "{title}".', { name: person.full_name, title: target.title }));
      const applicationId = result?.application_id ?? '';
      // Best-effort: copy the person's filed CV into <year>/<position> on Drive.
      const copied = await copyCv(() => session?.getToken({ template: 'supabase' }) ?? Promise.resolve(null), { personId: person.id, personName: person.full_name, position: { title: target.title, openedAt: target.created_at } });
      if (copied) setWarning({ personId: person.id, applicationId, text: copied });
      else {
        close();
        // From a position the new card shows in its pipeline; from the talent pool open the application.
        if (!position) open(person.id, applicationId || undefined);
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  const title = intake ? t('New person||hr') : position ? t('Add a candidate to “{title}”', { title: position.title }) : t('Add {name} to a position', { name: fixedPerson?.full_name ?? '' });
  if (warning) return <Dialog title={title} close={close}>
    <p role="status" className="m-0 text-sm">{warning.applicationId ? t('The application was created. {warning}', { warning: warning.text }) : warning.text}</p>
    <div className="flex justify-end gap-2">
      <Button variant="outline" onClick={close}>{t('Close')}</Button>
      {warning.applicationId && <Button onClick={() => {
        close();
        open(warning.personId, warning.applicationId);
      }}>{t('Open the application')}</Button>}
    </div>
  </Dialog>;
  if (intake && position) return <Dialog title={title} close={close}>
    <Intake actorEmail={actorEmail} run={run} busy={busy} positions={[position]} positionId={position.id} onAdded={text => {
      if (text) setWarning({ personId: '', applicationId: '', text });
      else close();
    }} />
  </Dialog>;

  const actions = (disabled: boolean, button: string) => <>
    <UiField className="gap-1.5">
      <FieldLabel htmlFor="add-candidate-source">{t('Source')}</FieldLabel>
      <NativeSelect id="add-candidate-source" className="w-full" value={source} onChange={event => setSource(event.target.value)}>
        {SOURCES.map(value => <NativeSelectOption key={value} value={value}>{label(value)}</NativeSelectOption>)}
      </NativeSelect>
    </UiField>
    {error && <p role="alert" className="m-0 text-[13px] text-destructive">{error}</p>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      {position ? <Button variant="ghost" disabled={saving} onClick={() => setIntake(true)}><UserPlus aria-hidden="true" /> {t('New person||hr')}</Button> : <span />}
      <div className="flex gap-2">
        <Button variant="outline" disabled={saving} onClick={close}>{t('Cancel')}</Button>
        <Button disabled={disabled || saving || busy} onClick={() => person && target && void add(person, target)}>{saving ? t('Adding…') : button}</Button>
      </div>
    </div>
  </>;

  if (!position) return <Dialog title={title} close={close}>
    {positions.length ? <>
      <UiField className="gap-1.5">
        <FieldLabel htmlFor="add-candidate-position">{t('Position')}</FieldLabel>
        <NativeSelect id="add-candidate-position" className="w-full" value={pickedPosition} onChange={event => setPickedPosition(event.target.value)}>
          {positions.map(opportunity => <NativeSelectOption key={opportunity.id} value={opportunity.id}>{opportunity.title}</NativeSelectOption>)}
        </NativeSelect>
      </UiField>
      {actions(!pickedPosition, t('Create application'))}
    </> : <>
      <Empty>{t('No open position takes this person. Open a position first.')}</Empty>
      <div className="flex justify-end"><Button variant="outline" onClick={close}>{t('Close')}</Button></div>
    </>}
  </Dialog>;

  return <Dialog title={title} close={close}>
    <div className="flex flex-col gap-3">
      <SearchBox className="sm:w-full" value={query} change={setQuery} placeholder={t('Search by name, headline, skill or location')} />
      {people.length ? <RadioGroup aria-label={t('People')} value={pickedPerson} onValueChange={value => setPickedPerson(String(value))} className="max-h-80 gap-0 overflow-y-auto rounded-lg border border-border">
        {people.map(item => {
          const mine = active.filter(application => application.person_id === item.id);
          const here = mine.some(application => application.opportunity_id === position.id);
          const elsewhere = mine.map(application => workspace.opportunities.find(opportunity => opportunity.id === application.opportunity_id)?.title).filter(Boolean).join(', ');
          return <label key={item.id} className={cn('flex items-center gap-3 border-b border-border px-3 py-2.5 last:border-b-0', here ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-muted/50', pickedPerson === item.id && 'bg-muted')}>
            <RadioGroupItem value={item.id} disabled={here} aria-labelledby={`add-candidate-${item.id}`} aria-describedby={here || elsewhere ? `add-candidate-${item.id}-status` : undefined} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span id={`add-candidate-${item.id}`} className={cn('truncate text-sm font-medium', here && 'text-muted-foreground')}>{item.full_name}</span>
              {(item.headline || item.location) && <span className="truncate text-[13px] text-muted-foreground">{[item.headline, item.location].filter(Boolean).join(' · ')}</span>}
            </span>
            {(here || elsewhere) && <span id={`add-candidate-${item.id}-status`} className="shrink-0"><Tag tone="quiet">{here ? t('Already in this pipeline') : t('In process: {title}', { title: elsewhere })}</Tag></span>}
          </label>;
        })}
      </RadioGroup> : <Empty>{needle ? t('Nobody matches this search. Add a new person from their CV instead.') : t('Nobody to add yet. Add a new person from their CV.')}</Empty>}
    </div>
    {actions(!person, t('Add to the pipeline'))}
  </Dialog>;
}
