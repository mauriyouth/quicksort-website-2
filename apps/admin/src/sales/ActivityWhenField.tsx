import { Input } from "@quicksort-sas/ui";
import { t } from "@quicksort/i18n";
import { DateField } from "../DateField";
import { whenParts, type ActivityWhen } from "./activity-time";

/**
 * Date and time of an activity, past or planned. `null` means untouched: the
 * fields show the current time and the activity is stamped on submit.
 */
export function ActivityWhenField({
  value,
  onChange,
}: {
  value: ActivityWhen | null;
  onChange: (value: ActivityWhen) => void;
}) {
  const shown = value ?? whenParts(new Date());
  return (
    <div role="group" aria-label={t("Activity date and time")} className="flex items-center gap-1.5 [&_.date-field-trigger]:h-8 [&_.date-field-trigger]:text-xs">
      <div className="w-42">
        <DateField required value={shown.date} onChange={(date) => onChange({ ...shown, date })} aria-label={t("Activity date")} />
      </div>
      <Input
        type="time"
        required
        value={shown.time}
        onChange={(e) => onChange({ ...shown, time: e.target.value })}
        aria-label={t("Activity time")}
        className="h-8 w-24 px-2 text-xs"
      />
    </div>
  );
}
