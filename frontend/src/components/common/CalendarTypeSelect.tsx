import { useCallback, useEffect, useState } from "react";
import { Plus, X, Check } from "lucide-react";
import { toast } from "sonner";
import axiosInstance from "../../config/ApiClient";
import { getErrorMessage } from "../../lib/getErrorMessage";

export interface ICalendarTypeOption {
  _id?: string;
  slug: string;
  name: string;
  color: string;
  category?: "event" | "holiday" | "both";
  builtIn?: boolean;
}

export const BUILTIN_EVENT_TYPES: ICalendarTypeOption[] = [
  { slug: "company_event", name: "Company Event", color: "#8b5cf6", builtIn: true },
  { slug: "staff_training", name: "Staff Training", color: "#3b82f6", builtIn: true },
  { slug: "meeting", name: "Meeting", color: "#f59e0b", builtIn: true },
  { slug: "other", name: "Other", color: "#64748b", builtIn: true },
];

export const BUILTIN_HOLIDAY_TYPES: ICalendarTypeOption[] = [
  { slug: "holiday", name: "General Holiday", color: "#ef4444", builtIn: true },
];

const PRESET_COLORS = [
  "#ef4444",
  "#f59e0b",
  "#10b981",
  "#14b8a6",
  "#0ea5e9",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#28469e",
];

interface CalendarTypeSelectProps {
  category: "event" | "holiday";
  value: string;
  onChange: (opt: { slug: string; name: string; color: string }) => void;
  label?: string;
  required?: boolean;
}

/** Dynamic Type dropdown with inline "+ Add Type" creator (name + custom color). */
export default function CalendarTypeSelect({
  category,
  value,
  onChange,
  label = "Type",
  required = false,
}: CalendarTypeSelectProps) {
  const [customTypes, setCustomTypes] = useState<ICalendarTypeOption[]>([]);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(PRESET_COLORS[4]);
  const [saving, setSaving] = useState(false);

  const builtIn = category === "event" ? BUILTIN_EVENT_TYPES : BUILTIN_HOLIDAY_TYPES;

  const fetchCustomTypes = useCallback(async () => {
    try {
      const res = (await axiosInstance.get("/company-settings/calendar-types", {
        params: { category },
      })) as unknown as { data: ICalendarTypeOption[] };
      setCustomTypes(res.data || []);
    } catch {
      // silent
    }
  }, [category]);

  useEffect(() => {
    void fetchCustomTypes();
  }, [fetchCustomTypes]);

  const allOptions: ICalendarTypeOption[] = [
    ...builtIn,
    ...customTypes.filter((c) => !builtIn.some((b) => b.slug === c.slug)),
  ];

  const selected = allOptions.find((o) => o.slug === value) || allOptions[0];

  const handleSelect = (slug: string) => {
    const found = allOptions.find((o) => o.slug === slug);
    if (found) {
      onChange({ slug: found.slug, name: found.name, color: found.color });
    } else {
      onChange({ slug, name: slug, color: "#28469e" });
    }
  };

  const handleCreateType = async () => {
    if (!newName.trim() || newName.trim().length < 2) {
      toast.error("Type name must be at least 2 characters");
      return;
    }
    try {
      setSaving(true);
      const res = (await axiosInstance.post("/company-settings/calendar-types", {
        name: newName.trim(),
        category,
        color: newColor,
      })) as unknown as { data: ICalendarTypeOption };

      const created = res.data;
      setCustomTypes((prev) => [...prev, created]);
      onChange({ slug: created.slug, name: created.name, color: created.color });
      setNewName("");
      setAdding(false);
      toast.success(`Type "${created.name}" added`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to create type"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="block text-sm font-medium text-slate-700">
          {label}{required && !label.includes("*") ? " *" : ""}
        </label>
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="text-xs font-semibold text-primary hover:underline flex items-center gap-0.5"
        >
          {adding ? <><X size={12} /> Cancel</> : <><Plus size={12} /> Add Type</>}
        </button>
      </div>

      <div className="flex items-center gap-2">
        <span
          className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/10"
          style={{ backgroundColor: selected?.color || "#28469e" }}
          title={selected?.color}
        />
        <select
          value={value}
          onChange={(e) => handleSelect(e.target.value)}
          className="w-full border border-border rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-primary bg-white"
        >
          {allOptions.map((opt) => (
            <option key={opt.slug} value={opt.slug}>
              {opt.name}
            </option>
          ))}
        </select>
      </div>

      {adding && (
        <div className="rounded-xl border border-primary/25 bg-secondary/30 p-3 space-y-2.5">
          <div className="flex gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={category === "holiday" ? "e.g. Birthday Leave, Regional" : "e.g. Workshop, Townhall"}
              className="flex-1 border border-border rounded-lg px-3 py-1.5 text-xs bg-white outline-none focus:border-primary"
            />
            <input
              type="color"
              value={newColor}
              onChange={(e) => setNewColor(e.target.value)}
              aria-label="Custom color"
              className="w-9 h-8 rounded-lg border border-border bg-white cursor-pointer p-0.5"
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewColor(c)}
                  aria-label={`Select color ${c}`}
                  className="w-5 h-5 rounded-full flex items-center justify-center border border-black/10 transition-transform hover:scale-110"
                  style={{ backgroundColor: c }}
                >
                  {newColor.toLowerCase() === c.toLowerCase() && <Check size={11} className="text-white" />}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleCreateType}
              disabled={saving}
              className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary-hover disabled:opacity-50"
            >
              {saving ? "Adding..." : "Save Type"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
