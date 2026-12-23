"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { EXPENSE_CATEGORIES, parseRupees } from "@/domain/finance";
import { istToday } from "@/lib/dates";
import { containsCardNumber } from "@/lib/sensitive";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

const back = (q: string) => redirect(`/finance/me?${q}#private`);

/** A private expense (D-060): only you see it; it never touches the shared ledger. */
export async function addPrivateExpense(form: FormData): Promise<void> {
  const me = await requireMember();
  const title = String(form.get("title") ?? "").trim();
  const notes = String(form.get("notes") ?? "").trim();
  const category = String(form.get("category") ?? "other");
  const date = String(form.get("date") ?? "");
  if (!title || title.length > 80) back("perror=title");
  if (notes.length > 280) back("perror=notes");
  if (containsCardNumber(title) || containsCardNumber(notes)) back("perror=card");
  if (!EXPENSE_CATEGORIES.some((c) => c.slug === category)) back("perror=category");
  if (!z.iso.date().safeParse(date).success || date > istToday(new Date())) back("perror=date");
  let paise = 0;
  try {
    paise = parseRupees(String(form.get("amount") ?? ""));
  } catch {
    back("perror=amount");
  }
  if (paise <= 0) back("perror=amount");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("add_private_expense", {
    p_household: me.householdId,
    p_title: title,
    p_category: category,
    p_date: date,
    p_amount: paise,
    p_notes: notes || null,
  });
  back(error ? "perror=failed" : `padded=1&month=${date.slice(0, 7)}`);
}

export async function deletePrivateExpense(form: FormData): Promise<void> {
  await requireMember();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) back("perror=failed");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("delete_private_expense", { p_id: id.data });
  back(error ? "perror=failed" : "pdeleted=1");
}
