/**
 * Repairs (BR-CARE-01, FSD §6.7) and household contacts. Pure. Emergency wording is plain and never
 * humorous (CONTRIBUTING.md copy rule). Anyone can report, volunteer or move an issue on: equal say.
 */
import { stripImageMetadata } from "@/domain/ai/receipt";
import { MAX_BILL_BYTES } from "@/domain/finance/attachments";
import { sniffFileType } from "@/domain/vault";
import { CARD_NUMBER_MESSAGE, ID_NUMBER_MESSAGE, containsCardNumber, containsIdNumber } from "@/lib/sensitive";

export const ISSUE_CATEGORIES = [
  { category: "plumbing", label: "Plumbing" },
  { category: "electrical", label: "Electrical" },
  { category: "appliance", label: "Appliance" },
  { category: "internet", label: "Internet" },
  { category: "furniture", label: "Furniture" },
  { category: "pest", label: "Pests" },
  { category: "structural", label: "Walls, doors, windows" },
  { category: "security", label: "Locks and security" },
  { category: "other", label: "Other" },
] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number]["category"];

export const SEVERITIES = [
  { severity: "low", label: "Low", hint: "Whenever someone gets to it" },
  { severity: "medium", label: "Medium", hint: "This week" },
  { severity: "high", label: "High", hint: "Today or tomorrow" },
  { severity: "urgent", label: "Urgent", hint: "Now: everyone is told at once" },
] as const;
export type Severity = (typeof SEVERITIES)[number]["severity"];

export const ISSUE_STATUSES = [
  { status: "open", label: "Open" },
  { status: "in_progress", label: "Being fixed" },
  { status: "resolved", label: "Fixed" },
  { status: "closed", label: "Closed" },
  { status: "wont_fix", label: "Not fixing" },
] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number]["status"];

export const categoryLabel = (c: string) => ISSUE_CATEGORIES.find((x) => x.category === c)?.label ?? "Other";
export const severityLabel = (s: string) => SEVERITIES.find((x) => x.severity === s)?.label ?? s;
export const statusLabel = (s: string) => ISSUE_STATUSES.find((x) => x.status === s)?.label ?? s;

/** Same wording wherever it appears. Not a joke, not an alert to anyone outside the flat. */
export const EMERGENCY_BANNER = "If anyone is in danger, call 112 now. This app does not alert emergency services.";

export function needsEmergencyBanner(category: string, severity: string): boolean {
  return severity === "urgent" || ((category === "electrical" || category === "security") && severity === "high");
}

type Result<T, F extends string> = { ok: true } & T | { ok: false; field: F; message: string };

const sensitive = (t: string) =>
  containsCardNumber(t) ? CARD_NUMBER_MESSAGE : containsIdNumber(t) ? ID_NUMBER_MESSAGE : null;

export interface IssueDraft {
  title: string;
  category: IssueCategory;
  severity: Severity;
  details: string | null;
}

export function buildIssue(input: {
  title: string;
  category: string;
  severity: string;
  details: string;
}): Result<{ issue: IssueDraft }, "title" | "category" | "severity" | "details"> {
  const title = input.title.trim();
  if (title.length < 3 || title.length > 120)
    return { ok: false, field: "title", message: "Describe it in 3 to 120 characters." };
  if (sensitive(title)) return { ok: false, field: "title", message: sensitive(title)! };
  if (!ISSUE_CATEGORIES.some((c) => c.category === input.category))
    return { ok: false, field: "category", message: "Choose what kind of problem it is." };
  if (!SEVERITIES.some((s) => s.severity === input.severity))
    return { ok: false, field: "severity", message: "Choose how soon it needs fixing." };
  const details = input.details.trim();
  if (details.length > 1000) return { ok: false, field: "details", message: "Keep the details under 1,000 characters." };
  if (sensitive(details)) return { ok: false, field: "details", message: sensitive(details)! };
  return {
    ok: true,
    issue: {
      title,
      category: input.category as IssueCategory,
      severity: input.severity as Severity,
      details: details || null,
    },
  };
}

/** The status machine (FSD §6.7). `closed` is reached only by time, never chosen. The database enforces the same. */
const MOVES: Record<IssueStatus, IssueStatus[]> = {
  open: ["in_progress", "resolved", "wont_fix"],
  in_progress: ["open", "resolved", "wont_fix"],
  resolved: ["open"],
  closed: [],
  wont_fix: [],
};
export const nextSteps = (from: IssueStatus): IssueStatus[] => MOVES[from];
export const canMoveTo = (from: IssueStatus, to: IssueStatus) => MOVES[from].includes(to);

export const CLOSE_AFTER_DAYS = 7;

/** A fixed issue closes itself 7 days later; reading it is enough, no job needed. */
export function effectiveStatus(issue: { status: IssueStatus; resolvedAt: string | null }, now: Date): IssueStatus {
  if (issue.status === "resolved" && issue.resolvedAt) {
    const closesAt = new Date(issue.resolvedAt).getTime() + CLOSE_AFTER_DAYS * 86_400_000;
    if (now.getTime() >= closesAt) return "closed";
  }
  return issue.status;
}

// ── Contacts ─────────────────────────────────────────────────────────────────
export const CONTACT_KINDS = [
  { kind: "building", label: "Building or security" },
  { kind: "landlord", label: "Landlord or agent" },
  { kind: "plumber", label: "Plumber" },
  { kind: "electrician", label: "Electrician" },
  { kind: "appliance", label: "Appliance service" },
  { kind: "utility", label: "Gas, power or internet" },
  { kind: "medical", label: "Doctor or hospital" },
  { kind: "other", label: "Other" },
] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number]["kind"];
export const contactKindLabel = (k: string) => CONTACT_KINDS.find((c) => c.kind === k)?.label ?? "Other";

export interface ContactDraft {
  name: string;
  kind: ContactKind;
  phone: string;
  note: string | null;
}

/** Phone: a short service number (3–5 digits) or a full number, stored without spaces. */
/**
 * A number as typed or pasted on a phone, reduced to digits and a leading plus. Contacts apps and WhatsApp
 * paste numbers with invisible direction marks, non-breaking spaces, full-width characters or dashes; those go.
 * Letters and other symbols stay, so the check that follows still refuses them.
 */
export function normalisePhone(raw: string): string {
  return raw.normalize("NFKC").replace(/[\s\p{Cf}()\-.\u2010-\u2015\u2212]/gu, "");
}

export function buildContact(input: {
  name: string;
  kind: string;
  phone: string;
  note: string;
}): Result<{ contact: ContactDraft }, "name" | "kind" | "phone" | "note"> {
  const name = input.name.trim();
  if (name.length < 1 || name.length > 60) return { ok: false, field: "name", message: "Give it a name up to 60 characters." };
  if (sensitive(name)) return { ok: false, field: "name", message: sensitive(name)! };
  if (!CONTACT_KINDS.some((c) => c.kind === input.kind)) return { ok: false, field: "kind", message: "Choose what kind of contact it is." };
  const phone = normalisePhone(input.phone);
  if (!/^(\+?\d{10,14}|\d{3,5})$/.test(phone))
    return { ok: false, field: "phone", message: "Enter a phone number, like +91 98765 43210 or 1906." };
  const note = input.note.trim();
  if (note.length > 200) return { ok: false, field: "note", message: "Keep the note under 200 characters." };
  if (sensitive(note)) return { ok: false, field: "note", message: sensitive(note)! };
  return { ok: true, contact: { name, kind: input.kind as ContactKind, phone, note: note || null } };
}

/** National numbers in India (not household data). 112 is the single emergency number (ERSS). */
export const EMERGENCY_NUMBERS = [
  { number: "112", label: "Emergency (police, fire, ambulance)" },
  { number: "101", label: "Fire" },
  { number: "102", label: "Ambulance" },
  { number: "108", label: "Emergency ambulance (most states)" },
  { number: "1906", label: "LPG gas leak" },
] as const;

/** Photos on a repair issue (FSD §6.7): up to three, JPEG or PNG only, location and camera data stripped. */
export const MAX_ISSUE_PHOTOS = 3;
export const ISSUE_PHOTO_ACCEPT = "image/jpeg,image/png";

export function prepareIssuePhoto(
  bytes: Uint8Array,
): { ok: true; mime: "image/jpeg" | "image/png"; bytes: Uint8Array } | { ok: false; message: string } {
  if (bytes.length === 0) return { ok: false, message: "That file is empty." };
  if (bytes.length > MAX_BILL_BYTES) return { ok: false, message: "Photos can be up to 10 MB." };
  const t = sniffFileType(bytes.subarray(0, 32));
  if (!t || (t.mime !== "image/jpeg" && t.mime !== "image/png")) return { ok: false, message: "Only a photo: JPEG or PNG." };
  return { ok: true, mime: t.mime, bytes: stripImageMetadata(bytes, t.mime) };
}
