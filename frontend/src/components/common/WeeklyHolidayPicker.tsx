const WEEKDAYS = [
  { key: "sunday", short: "Sun" },
  { key: "monday", short: "Mon" },
  { key: "tuesday", short: "Tue" },
  { key: "wednesday", short: "Wed" },
  { key: "thursday", short: "Thu" },
  { key: "friday", short: "Fri" },
  { key: "saturday", short: "Sat" },
] as const;

interface IWeeklyHolidayPickerProps {
  value: string[] | null;
  onChange: (next: string[] | null) => void;
  disabled?: boolean;
}

/**
 * Reusable selector for per-employee weekly holidays (`null` = inherit company default, `string[]` = custom days).
 */
export default function WeeklyHolidayPicker({ value, onChange, disabled }: IWeeklyHolidayPickerProps) {
  const isCustom = Array.isArray(value);

  const toggleDay = (day: string) => {
    if (disabled) return;
    const current = Array.isArray(value) ? value : [];
    const next = current.includes(day) ? current.filter((d) => d !== day) : [...current, day];
    onChange(next);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="block text-sm font-medium text-slate-700">Weekly Holiday</span>
        <div className="inline-flex rounded-lg border border-border bg-slate-50 p-0.5 text-[11px]">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(null)}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
              !isCustom ? "bg-primary text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Company Default
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              if (!isCustom) onChange([]);
            }}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
              isCustom ? "bg-primary text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Custom
          </button>
        </div>
      </div>

      {isCustom ? (
        <div className="space-y-1.5">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Employee custom weekly holidays">
            {WEEKDAYS.map((d) => {
              const active = value.includes(d.key);
              return (
                <button
                  key={d.key}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => toggleDay(d.key)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    active
                      ? "bg-primary text-white border-primary"
                      : "bg-white text-slate-600 border-border hover:bg-slate-50"
                  } disabled:opacity-50`}
                >
                  {d.short}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-400">
            {value.length === 0
              ? "No weekly off selected (employee can check in all 7 days)."
              : `Weekly off: ${value.map((d) => d.charAt(0).toUpperCase() + d.slice(1)).join(", ")}`}
          </p>
        </div>
      ) : (
        <p className="text-[11px] text-slate-400">Uses the default weekly holidays configured in Settings.</p>
      )}
    </div>
  );
}
