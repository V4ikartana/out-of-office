import "server-only";
import { cache } from "react";
import type { AssetCategory, AssetCondition, AssetLocation, AssetStatus, DispositionType, Owner } from "@/domain/assets";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** The asset registry. RLS limits it to the resident's household; every resident sees every asset. */

export interface Asset {
  id: string;
  name: string;
  category: AssetCategory;
  costPaise: number | null;
  purchaseDate: string | null;
  warrantyUntil: string | null;
  condition: AssetCondition;
  location: AssetLocation;
  status: AssetStatus;
  notes: string | null;
  dispositionType: DispositionType | null;
  dispositionDate: string | null;
  proceedsPaise: number | null;
  proceedsHolder: string | null;
  owners: Owner[];
  /** The shared expense it was bought on, if recorded from one (D-072). */
  sourceExpenseId: string | null;
  /** A household-wide vault document holding the warranty (D-072). */
  warrantyDocId: string | null;
}

export const householdAssets = cache(async (householdId: string): Promise<Asset[]> => {
  const supabase = await createSupabaseServerClient();
  const [assets, owners] = await Promise.all([
    supabase
      .from("assets")
      .select(
        "id, name, category, purchase_cost_paise, purchase_date, warranty_until, condition, location, status, notes, disposition_type, disposition_date, proceeds_paise, proceeds_holder, source_expense_id, warranty_doc_id",
      )
      .eq("household_id", householdId)
      .order("created_at"),
    supabase.from("asset_owners").select("asset_id, user_id, share_bp").eq("household_id", householdId),
  ]);
  if (assets.error) throw new Error(`Could not load assets: ${assets.error.message}`);
  if (owners.error) throw new Error(`Could not load asset owners: ${owners.error.message}`);
  return (assets.data ?? []).map((a) => ({
    id: a.id as string,
    name: a.name as string,
    category: a.category as AssetCategory,
    costPaise: a.purchase_cost_paise === null ? null : Number(a.purchase_cost_paise),
    purchaseDate: (a.purchase_date as string | null) ?? null,
    warrantyUntil: (a.warranty_until as string | null) ?? null,
    condition: a.condition as AssetCondition,
    location: a.location as AssetLocation,
    status: a.status as AssetStatus,
    notes: (a.notes as string | null) ?? null,
    dispositionType: (a.disposition_type as DispositionType | null) ?? null,
    dispositionDate: (a.disposition_date as string | null) ?? null,
    proceedsPaise: a.proceeds_paise === null ? null : Number(a.proceeds_paise),
    proceedsHolder: (a.proceeds_holder as string | null) ?? null,
    sourceExpenseId: (a.source_expense_id as string | null) ?? null,
    warrantyDocId: (a.warranty_doc_id as string | null) ?? null,
    owners: (owners.data ?? [])
      .filter((o) => o.asset_id === a.id)
      .map((o) => ({ userId: o.user_id as string, shareBp: Number(o.share_bp) }))
      .sort((x, y) => y.shareBp - x.shareBp),
  }));
});
