"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buildAsset, buildDisposal, buildOwners, proceedsShares } from "@/domain/assets";
import { istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { householdAssets } from "@/server/household/assets";
import { createSupabaseServerClient } from "@/server/supabase/server";

const id = z.uuid();
const week = () => new Date(Date.now() + 7 * 86_400_000).toISOString();

function details(form: FormData) {
  return buildAsset(
    {
      name: String(form.get("name") ?? "").slice(0, 200),
      category: String(form.get("category") ?? ""),
      cost: String(form.get("cost") ?? "").slice(0, 20),
      purchaseDate: String(form.get("purchaseDate") ?? "").slice(0, 10),
      warrantyUntil: String(form.get("warrantyUntil") ?? "").slice(0, 10),
      condition: String(form.get("condition") ?? ""),
      location: String(form.get("location") ?? ""),
      notes: String(form.get("notes") ?? "").slice(0, 1000),
    },
    { today: istToday(new Date()) },
  );
}

const rpcAsset = (a: Extract<ReturnType<typeof buildAsset>, { ok: true }>["asset"], status = "active") => ({
  name: a.name,
  category: a.category,
  cost_paise: a.costPaise,
  purchase_date: a.purchaseDate,
  warranty_until: a.warrantyUntil,
  condition: a.condition,
  location: a.location,
  notes: a.notes,
  status,
});

/** Owners come as share_<userId> fields; blank means not an owner. */
async function ownersFrom(form: FormData, householdId: string) {
  const members = activeResidents(await householdResidents(householdId)).map((r) => r.userId);
  const input = members
    .map((userId) => ({ userId, percent: String(form.get(`share_${userId}`) ?? "").trim() }))
    .filter((o) => o.percent && o.percent !== "0");
  return { members, result: buildOwners(input, members) };
}

export async function addAsset(form: FormData): Promise<void> {
  const me = await requireMember();
  const expense = id.safeParse(form.get("expenseId") || undefined);
  const again = (error: string) => `/household/assets/new?error=${error}${expense.success ? `&expense=${expense.data}` : ""}`;
  const d = details(form);
  if (!d.ok) redirect(again(d.field));
  const { result } = await ownersFrom(form, me.householdId);
  if (!result.ok) redirect(again("owners"));
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .rpc("add_asset", {
      p_household: me.householdId,
      p_asset: { ...rpcAsset((d as Extract<typeof d, { ok: true }>).asset), expense_id: expense.success ? expense.data : null },
      p_owners: (result as Extract<typeof result, { ok: true }>).owners.map((o) => ({ user_id: o.userId, share_bp: o.shareBp })),
      p_expires_at: week(),
    })
    .single<{ asset_id: string; proposal_id: string | null }>();
  if (error) redirect(again("failed"));
  redirect(`/household/assets/${data.asset_id}?${data.proposal_id ? "pending=1" : "added=1"}`);
}

export async function saveAssetDetails(form: FormData): Promise<void> {
  const me = await requireMember();
  const a = id.safeParse(form.get("assetId"));
  if (!a.success) redirect("/household/assets");
  const d = details(form);
  if (!d.ok) redirect(`/household/assets/${a.data}?error=${d.field}#details`);
  const status = form.get("status") === "for_replacement" ? "for_replacement" : "active";
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_asset_details", {
    p_household: me.householdId,
    p_id: a.data,
    p_asset: rpcAsset((d as Extract<typeof d, { ok: true }>).asset, status),
  });
  redirect(`/household/assets/${a.data}?${error ? "error=failed" : "saved=1"}`);
}

const friendly = (m: string) =>
  /already an open/.test(m) ? "open" : /former resident/.test(m) ? "former" : /already the owners/.test(m) ? "same" : "failed";

export async function proposeOwners(form: FormData): Promise<void> {
  const me = await requireMember();
  const a = id.safeParse(form.get("assetId"));
  if (!a.success) redirect("/household/assets");
  const { result } = await ownersFrom(form, me.householdId);
  if (!result.ok) redirect(`/household/assets/${a.data}?error=owners#owners`);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("propose_asset_change", {
    p_household: me.householdId,
    p_payload: {
      asset_id: a.data,
      change: "owners",
      owners: (result as Extract<typeof result, { ok: true }>).owners.map((o) => ({ user_id: o.userId, share_bp: o.shareBp })),
    },
    p_note: null,
    p_expires_at: week(),
  });
  if (error) redirect(`/household/assets/${a.data}?error=${friendly(error.message)}`);
  redirect(`/household/decisions/${data as string}`);
}

export async function proposeDisposal(form: FormData): Promise<void> {
  const me = await requireMember();
  const a = id.safeParse(form.get("assetId"));
  if (!a.success) redirect("/household/assets");
  const members = activeResidents(await householdResidents(me.householdId)).map((r) => r.userId);
  const d = buildDisposal(
    {
      type: String(form.get("type") ?? ""),
      date: String(form.get("date") ?? ""),
      proceeds: String(form.get("proceeds") ?? "").slice(0, 20),
      holderId: String(form.get("holderId") ?? ""),
    },
    { today: istToday(new Date()), members },
  );
  if (!d.ok) redirect(`/household/assets/${a.data}?error=${d.field}#retire`);
  const disposal = (d as Extract<typeof d, { ok: true }>).disposal;
  const asset = (await householdAssets(me.householdId)).find((x) => x.id === a.data);
  if (!asset) redirect("/household/assets");
  // D-003 split of the sale money; the database checks it against the shares (FSD-ASSET-01-AC3).
  const shares =
    disposal.proceedsPaise > 0
      ? [...proceedsShares(asset.id, disposal.proceedsPaise, asset.owners)].map(([user_id, share_paise]) => ({ user_id, share_paise }))
      : [];
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("propose_asset_change", {
    p_household: me.householdId,
    p_payload: {
      asset_id: asset.id,
      change: "disposal",
      type: disposal.type,
      date: disposal.date,
      proceeds_paise: disposal.proceedsPaise,
      holder_id: disposal.holderId,
      shares,
    },
    p_note: null,
    p_expires_at: week(),
  });
  if (error) redirect(`/household/assets/${asset.id}?error=${friendly(error.message)}`);
  redirect(`/household/decisions/${data as string}`);
}

/** Link or clear the warranty document (D-072): household-wide vault documents only. */
export async function setWarrantyDoc(form: FormData): Promise<void> {
  await requireMember();
  const asset = id.safeParse(form.get("assetId"));
  if (!asset.success) redirect("/household/assets");
  const raw = String(form.get("docId") ?? "");
  const doc = raw ? id.safeParse(raw) : null;
  if (doc && !doc.success) redirect(`/household/assets/${asset.data}?error=failed`);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_asset_warranty_doc", { p_asset: asset.data, p_doc: doc?.success ? doc.data : null });
  redirect(`/household/assets/${asset.data}?${error ? "error=failed" : "saved=1"}`);
}
