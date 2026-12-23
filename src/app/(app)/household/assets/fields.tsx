/** Form fields shared by the add and edit screens. Server-safe. */
import { ASSET_CATEGORIES, CONDITIONS, LOCATIONS } from "@/domain/assets";
import { inputClass } from "@/app/(app)/finance/rent/ui";

export const ASSET_ERRORS: Record<string, string> = {
  name: "Name it in up to 80 characters, with no ID or card numbers.",
  category: "Choose a category.",
  cost: "Enter the price in rupees, like 18,500.",
  purchaseDate: "The purchase date can't be in the future.",
  warrantyUntil: "The warranty ends after it was bought.",
  condition: "Choose its condition.",
  location: "Choose where it is.",
  notes: "Keep notes under 500 characters, with no ID or card numbers.",
  holder: "Choose who has the sale money.",
  proceeds: "Enter what it sold for, in rupees.",
  type: "Choose what happened to it.",
  date: "Choose a date in the last year, not in the future.",
  open: "There's already an open proposal for this asset. Answer or withdraw that one first.",
  former: "A former resident owns part of this, so it can't be changed in the app.",
  same: "Those are already the owners.",
  owners: "Owners' shares must be above 0% and add up to exactly 100%.",
  failed: "That didn't save. Please try again.",
};


export interface AssetDefaults {
  name: string;
  category: string;
  cost: string;
  purchaseDate: string;
  warrantyUntil: string;
  condition: string;
  location: string;
  notes: string;
}

export function DetailFields({ d, today }: { d: AssetDefaults; today: string }) {
  return (
    <>
      <label className="flex flex-col gap-1 text-sm">
        Name
        <input name="name" required maxLength={80} defaultValue={d.name} className={inputClass} placeholder="Fridge" />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <Select name="category" label="Category" value={d.category} options={ASSET_CATEGORIES.map((c) => [c.category, c.label])} />
        <Select name="condition" label="Condition" value={d.condition} options={CONDITIONS.map((c) => [c.condition, c.label])} />
      </div>
      <Select name="location" label="Where it is" value={d.location} options={LOCATIONS.map((l) => [l.location, l.label])} />
      <label className="flex flex-col gap-1 text-sm">
        Price paid (optional)
        <input name="cost" inputMode="decimal" maxLength={15} defaultValue={d.cost} className={inputClass} placeholder="₹" />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-sm">
          Bought on
          <input type="date" name="purchaseDate" max={today} defaultValue={d.purchaseDate} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Warranty until
          <input type="date" name="warrantyUntil" defaultValue={d.warrantyUntil} className={inputClass} />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Notes (optional)
        <input name="notes" maxLength={500} defaultValue={d.notes} className={inputClass} />
      </label>
    </>
  );
}

function Select({ name, label, value, options }: { name: string; label: string; value: string; options: [string, string][] }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <select name={name} defaultValue={value} className={inputClass}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

/** One share box per current resident; blank means they own none of it. */
export function OwnerFields({ residents, shares }: { residents: { userId: string; name: string }[]; shares: Record<string, string> }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm">Who owns it (shares must add up to 100%)</legend>
      {residents.map((r) => (
        <label key={r.userId} className="flex items-center justify-between gap-3 text-sm">
          <span>{r.name}</span>
          <span className="flex items-center gap-1">
            <input
              name={`share_${r.userId}`}
              inputMode="decimal"
              maxLength={6}
              defaultValue={shares[r.userId] ?? ""}
              className={`${inputClass} w-24 text-right`}
              aria-label={r.name === "You" ? "Your share in percent" : `${r.name}'s share in percent`}
            />
            %
          </span>
        </label>
      ))}
    </fieldset>
  );
}
