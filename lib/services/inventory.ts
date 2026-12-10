import { transaction } from "@/lib/db";
import type { Session } from "@/lib/types";
import { ServiceError } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { d } from "@/lib/money";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type AdjustStockInput = {
  variantId: string;
  // Positive increases stock, negative decreases it.
  quantity: number;
  movementType?: "adjustment" | "purchase" | "return";
  notes?: string;
};

export async function adjustStock(session: Session, input: AdjustStockInput) {
  const delta = d(input.quantity);
  if (delta.isZero()) throw new ServiceError("Enter a non-zero stock adjustment quantity.", 400);
  const movementType = input.movementType ?? "adjustment";
  if (!["adjustment", "purchase", "return"].includes(movementType)) {
    throw new ServiceError("Select a valid stock movement type.", 400);
  }

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("rpc_adjust_stock", {
      p_variant_id: input.variantId,
      p_movement_type: movementType,
      p_quantity: Number(delta.toFixed(3)),
      p_notes: input.notes || null,
    });
    if (error) {
      const status = /not found/i.test(error.message) ? 404 : /available/i.test(error.message) ? 409 : 400;
      throw new ServiceError(error.message, status);
    }
    return { stockQuantity: String(data?.stockQuantity ?? "0.000") };
  }

  return transaction(async (tx) => {
    const rows = await tx.query<{
      id: string;
      stock_quantity: string;
      size: string;
      colour: string;
      article_number: string;
      name: string;
    }>(
      `select v.id, v.stock_quantity, v.size, v.colour, p.article_number, p.name
         from product_variants v
         join products p on p.id = v.product_id
        where v.id=$1 and v.company_id=$2 limit 1 for update of v`,
      [input.variantId, session.companyId],
    );
    const variant = rows[0];
    if (!variant) throw new ServiceError("Product variant not found.", 404);

    const current = d(variant.stock_quantity);
    const next = current.plus(delta);
    if (next.isNegative() && !session.settings.allow_negative_stock) {
      throw new ServiceError(
        `Only ${current.toFixed(0)} units are available for ${variant.article_number} / ${variant.size}. Enable negative stock in Settings to override.`,
        409,
      );
    }

    await tx.query(
      `update product_variants set stock_quantity=$3, updated_at=now() where id=$1 and company_id=$2`,
      [input.variantId, session.companyId, next.toFixed(3)],
    );
    await tx.query(
      `insert into stock_movements
        (company_id, variant_id, movement_type, quantity, balance_after, reference_type, notes, created_by)
       values ($1,$2,$3,$4,$5,'manual',$6,$7)`,
      [
        session.companyId,
        input.variantId,
        movementType,
        delta.toFixed(3),
        next.toFixed(3),
        input.notes || `Manual ${movementType}`,
        session.user.id,
      ],
    );

    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: "inventory.adjusted",
      entityType: "product_variant",
      entityId: input.variantId,
      details: {
        article: variant.article_number,
        size: variant.size,
        colour: variant.colour,
        from: current.toFixed(3),
        to: next.toFixed(3),
        movementType,
      },
    });

    return { stockQuantity: next.toFixed(3) };
  });
}
