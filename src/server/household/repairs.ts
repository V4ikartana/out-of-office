import "server-only";
import { cache } from "react";
import type { ContactKind, IssueCategory, IssueStatus, Severity } from "@/domain/repairs";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** Repairs and household contacts. RLS limits both to the resident's own household. */

export interface Issue {
  id: string;
  title: string;
  category: IssueCategory;
  severity: Severity;
  details: string | null;
  status: IssueStatus;
  volunteerId: string | null;
  contactId: string | null;
  resolution: string | null;
  wontFixReason: string | null;
  expenseId: string | null;
  reportedBy: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface Contact {
  id: string;
  name: string;
  kind: ContactKind;
  phone: string;
  note: string | null;
  archived: boolean;
}

const ISSUE_COLUMNS =
  "id, title, category, severity, details, status, volunteer_id, contact_id, resolution, wont_fix_reason, expense_id, reported_by, created_at, resolved_at";

function toIssue(r: Record<string, unknown>): Issue {
  return {
    id: r.id as string,
    title: r.title as string,
    category: r.category as IssueCategory,
    severity: r.severity as Severity,
    details: (r.details as string | null) ?? null,
    status: r.status as IssueStatus,
    volunteerId: (r.volunteer_id as string | null) ?? null,
    contactId: (r.contact_id as string | null) ?? null,
    resolution: (r.resolution as string | null) ?? null,
    wontFixReason: (r.wont_fix_reason as string | null) ?? null,
    expenseId: (r.expense_id as string | null) ?? null,
    reportedBy: (r.reported_by as string | null) ?? null,
    createdAt: r.created_at as string,
    resolvedAt: (r.resolved_at as string | null) ?? null,
  };
}

export const repairIssues = cache(async (householdId: string): Promise<Issue[]> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("repair_issues")
    .select(ISSUE_COLUMNS)
    .eq("household_id", householdId)
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) throw new Error(`Could not load repairs: ${error.message}`);
  return (data ?? []).map(toIssue);
});

export async function repairIssue(householdId: string, id: string): Promise<Issue | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("repair_issues")
    .select(ISSUE_COLUMNS)
    .eq("household_id", householdId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not load the repair: ${error.message}`);
  return data ? toIssue(data) : null;
}

export const householdContacts = cache(async (householdId: string): Promise<Contact[]> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("household_contacts")
    .select("id, name, kind, phone, note, archived_at")
    .eq("household_id", householdId)
    .order("created_at");
  if (error) throw new Error(`Could not load contacts: ${error.message}`);
  return (data ?? []).map((c) => ({
    id: c.id as string,
    name: c.name as string,
    kind: c.kind as ContactKind,
    phone: c.phone as string,
    note: (c.note as string | null) ?? null,
    archived: c.archived_at !== null,
  }));
});

/** Photos on one repair issue that finished uploading (D-045). */
export async function issuePhotos(issueId: string): Promise<{ id: string; uploadedBy: string }[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("issue_photos")
    .select("id, uploaded_by")
    .eq("issue_id", issueId)
    .eq("status", "available")
    .order("created_at");
  if (error) throw new Error(`Could not load issue photos: ${error.message}`);
  return (data ?? []).map((r) => ({ id: r.id as string, uploadedBy: r.uploaded_by as string }));
}
