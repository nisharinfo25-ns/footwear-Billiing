import { transaction } from "@/lib/db";
import type { Session } from "@/lib/types";
import type { z } from "zod";
import type { productInputSchema } from "@/lib/schemas";
import { ServiceError } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { d } from "@/lib/money";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ProductInput = z.infer<typeof productInputSchema>;

export async function saveProduct(session: Session, input: ProductInput) {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    let productId = input.id || null;

    if (productId) {
      const { data: existing } = await supabase
        .from("products")
        .select("id")
        .eq("id", productId)
        .eq("company_id", session.companyId)
        .limit(1)
        .maybeSingle();
      if (!existing) throw new ServiceError("Product not found.", 404);
    }

    const { data: dupRows } = await supabase
      .from("products")
      .select("id")
      .eq("company_id", session.companyId)
      .ilike("article_number", input.articleNumber.trim())
      .limit(5);
    const duplicate = (dupRows ?? []).find((r) => r.id !== (productId ?? ""));
    if (duplicate) {
      throw new ServiceError(`Article number "${input.articleNumber}" already exists.`, 409);
    }

    const rowData = {
      company_id: session.companyId,
      name: input.name.trim(),
      article_number: input.articleNumber.trim(),
      brand: input.brand || null,
      category: input.category || null,
      size_range: input.sizeRange || null,
      colour: input.colour || null,
      hsn_code: input.hsnCode,
      mrp: Number(d(input.mrp).toFixed(2)),
      purchase_rate: Number(d(input.purchaseRate ?? 0).toFixed(2)),
      wholesale_rate: Number(d(input.wholesaleRate).toFixed(2)),
      gst_rate: Number(d(input.gstRate).toFixed(2)),
      unit: input.unit || "pairs",
      low_stock_level:
        input.lowStockLevel === null || input.lowStockLevel === undefined
          ? null
          : Number(d(input.lowStockLevel).toFixed(3)),
      notes: input.notes || null,
      active: input.active,
    };

    if (productId) {
      const { error } = await supabase
        .from("products")
        .update(rowData)
        .eq("id", productId)
        .eq("company_id", session.companyId);
      if (error) throw new ServiceError(error.message, 400);
    } else {
      const { data: inserted, error } = await supabase
        .from("products")
        .insert({ ...rowData, opening_stock: 0 })
        .select("id")
        .single();
      if (error || !inserted) throw new ServiceError(error?.message ?? "Could not save product.", 400);
      productId = inserted.id;
    }

    const incoming = input.variants.length
      ? input.variants
      : [
          {
            size: input.sizeRange || "",
            colour: input.colour || "",
            sku: input.articleNumber,
            mrp: null,
            purchaseRate: null,
            wholesaleRate: null,
            gstRate: null,
            openingStock: input.openingStock || 0,
            lowStockLevel: null,
            active: true,
            id: null,
          },
        ];

    let totalOpening = 0;

    for (const variant of incoming) {
      let variantId = variant.id || null;

      if (variantId) {
        const { data: existingVar } = await supabase
          .from("product_variants")
          .select("id")
          .eq("id", variantId)
          .eq("product_id", productId)
          .eq("company_id", session.companyId)
          .limit(1)
          .maybeSingle();
        if (!existingVar) throw new ServiceError("Product variant not found.", 404);

        const { error: varUpdErr } = await supabase
          .from("product_variants")
          .update({
            size: variant.size || "",
            colour: variant.colour || "",
            sku: variant.sku || null,
            mrp: variant.mrp === null || variant.mrp === undefined ? null : Number(d(variant.mrp).toFixed(2)),
            purchase_rate:
              variant.purchaseRate === null || variant.purchaseRate === undefined
                ? null
                : Number(d(variant.purchaseRate).toFixed(2)),
            wholesale_rate:
              variant.wholesaleRate === null || variant.wholesaleRate === undefined
                ? null
                : Number(d(variant.wholesaleRate).toFixed(2)),
            gst_rate:
              variant.gstRate === null || variant.gstRate === undefined
                ? null
                : Number(d(variant.gstRate).toFixed(2)),
            low_stock_level:
              variant.lowStockLevel === null || variant.lowStockLevel === undefined
                ? null
                : Number(d(variant.lowStockLevel).toFixed(3)),
            active: variant.active ?? true,
          })
          .eq("id", variantId);
        if (varUpdErr) throw new ServiceError(varUpdErr.message, 400);
        continue;
      }

      const { data: dupVar } = await supabase
        .from("product_variants")
        .select("id")
        .eq("product_id", productId)
        .ilike("size", variant.size || "")
        .ilike("colour", variant.colour || "")
        .limit(1);
      if (dupVar && dupVar.length > 0) {
        throw new ServiceError(
          `Variant with size "${variant.size || "-"}" and colour "${variant.colour || "-"}" already exists for this article.`,
          409,
        );
      }

      const opening = d(variant.openingStock || 0);
      totalOpening += opening.toNumber();

      const { data: insertedVar, error: varInsErr } = await supabase
        .from("product_variants")
        .insert({
          company_id: session.companyId,
          product_id: productId,
          size: variant.size || "",
          colour: variant.colour || "",
          sku: variant.sku || null,
          mrp: variant.mrp === null || variant.mrp === undefined ? null : Number(d(variant.mrp).toFixed(2)),
          purchase_rate:
            variant.purchaseRate === null || variant.purchaseRate === undefined
              ? null
              : Number(d(variant.purchaseRate).toFixed(2)),
          wholesale_rate:
            variant.wholesaleRate === null || variant.wholesaleRate === undefined
              ? null
              : Number(d(variant.wholesaleRate).toFixed(2)),
          gst_rate:
            variant.gstRate === null || variant.gstRate === undefined
              ? null
              : Number(d(variant.gstRate).toFixed(2)),
          opening_stock: Number(opening.toFixed(3)),
          stock_quantity: Number(opening.toFixed(3)),
          low_stock_level:
            variant.lowStockLevel === null || variant.lowStockLevel === undefined
              ? null
              : Number(d(variant.lowStockLevel).toFixed(3)),
          active: variant.active ?? true,
        })
        .select("id")
        .single();
      if (varInsErr || !insertedVar) {
        throw new ServiceError(varInsErr?.message ?? "Could not save product variant.", 400);
      }
      variantId = insertedVar.id;

      if (opening.greaterThan(0)) {
        await supabase.from("stock_movements").insert({
          company_id: session.companyId,
          variant_id: variantId,
          movement_type: "opening",
          quantity: Number(opening.toFixed(3)),
          balance_after: Number(opening.toFixed(3)),
          reference_type: "opening",
          notes: "Opening stock",
          created_by: session.user.id,
        });
      }
    }

    if (!input.id && productId) {
      await supabase
        .from("products")
        .update({ opening_stock: Number(d(totalOpening).toFixed(3)) })
        .eq("id", productId);
    }

    // Register / update product_size_series so billing search immediately sees the full series
    try {
      const byColour = new Map<string, string[]>();
      for (const v of incoming) {
        const c = (v.colour || input.colour || "").trim();
        const sz = (v.size || "").trim();
        if (!sz) continue;
        const list = byColour.get(c) ?? [];
        if (!list.includes(sz)) list.push(sz);
        byColour.set(c, list);
      }
      for (const [colourVal, sizesArr] of byColour.entries()) {
        const sortedSizes = [...sizesArr].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
        let seriesLabel = (input.sizeRange || "").trim();
        if (!seriesLabel) {
          const nums = sortedSizes.map(Number).filter(Number.isFinite);
          if (nums.length > 1 && nums[nums.length - 1] - nums[0] === nums.length - 1) {
            seriesLabel = `${nums[0]}*${nums[nums.length - 1]}`;
          } else {
            seriesLabel = sortedSizes.join(",");
          }
        }
        const { data: existingSeries } = await supabase
          .from("product_size_series")
          .select("id")
          .eq("company_id", session.companyId)
          .eq("product_id", productId!)
          .ilike("colour", colourVal)
          .ilike("size_series", seriesLabel)
          .limit(1)
          .maybeSingle();
        if (existingSeries?.id) {
          await supabase
            .from("product_size_series")
            .update({
              article_number: input.articleNumber.trim(),
              product_name: input.name.trim(),
              sizes: sortedSizes,
              purchase_rate: Number(d(input.purchaseRate ?? 0).toFixed(2)),
              selling_price: Number(d(input.wholesaleRate).toFixed(2)),
              mrp: Number(d(input.mrp).toFixed(2)),
              active: input.active ?? true,
            })
            .eq("id", existingSeries.id);
        } else {
          await supabase.from("product_size_series").insert({
            company_id: session.companyId,
            product_id: productId!,
            article_number: input.articleNumber.trim(),
            product_name: input.name.trim(),
            colour: colourVal,
            size_series: seriesLabel,
            sizes: sortedSizes,
            purchase_rate: Number(d(input.purchaseRate ?? 0).toFixed(2)),
            selling_price: Number(d(input.wholesaleRate).toFixed(2)),
            mrp: Number(d(input.mrp).toFixed(2)),
            active: input.active ?? true,
          });
        }
      }
    } catch {
      /* Ignore if product_size_series is not yet migrated */
    }

    await supabase.from("audit_logs").insert({
      company_id: session.companyId,
      actor_id: session.user.id,
      actor_name: session.user.name,
      action: input.id ? "product.updated" : "product.created",
      entity_type: "product",
      entity_id: productId,
      details: { name: input.name, articleNumber: input.articleNumber },
    });

    return { id: productId! };
  }

  return transaction(async (tx) => {
    let productId = input.id || null;

    if (productId) {
      const rows = await tx.query<{ id: string }>(
        `select id from products where id=$1 and company_id=$2 limit 1`,
        [productId, session.companyId],
      );
      if (!rows[0]) throw new ServiceError("Product not found.", 404);
    }

    const duplicate = await tx.query<{ id: string }>(
      `select id from products where company_id=$1 and lower(article_number)=lower($2)
        and ($3::uuid is null or id <> $3::uuid) limit 1`,
      [session.companyId, input.articleNumber, productId],
    );
    if (duplicate[0]) {
      throw new ServiceError(`Article number "${input.articleNumber}" already exists.`, 409);
    }

    const values = [
      input.name,
      input.articleNumber,
      input.brand || null,
      input.category || null,
      input.sizeRange || null,
      input.colour || null,
      input.hsnCode,
      d(input.mrp).toFixed(2),
      d(input.wholesaleRate).toFixed(2),
      d(input.gstRate).toFixed(2),
      input.unit || "pairs",
      input.lowStockLevel === null || input.lowStockLevel === undefined ? null : d(input.lowStockLevel).toFixed(3),
      input.notes || null,
      input.active,
    ];

    if (productId) {
      await tx.query(
        `update products set name=$2, article_number=$3, brand=$4, category=$5, size_range=$6,
          colour=$7, hsn_code=$8, mrp=$9, wholesale_rate=$10, gst_rate=$11, unit=$12,
          low_stock_level=$13, notes=$14, active=$15, updated_at=now()
          where id=$1 and company_id=$16`,
        [productId, ...values, session.companyId],
      );
    } else {
      const rows = await tx.query<{ id: string }>(
        `insert into products (name, article_number, brand, category, size_range, colour, hsn_code,
          mrp, wholesale_rate, gst_rate, unit, low_stock_level, notes, active, company_id, opening_stock)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,0) returning id`,
        [...values, session.companyId],
      );
      productId = rows[0].id;
    }

    const incoming = input.variants.length
      ? input.variants
      : [
          {
            size: input.sizeRange || "",
            colour: input.colour || "",
            sku: input.articleNumber,
            mrp: null,
            purchaseRate: null,
            wholesaleRate: null,
            gstRate: null,
            openingStock: input.openingStock || 0,
            lowStockLevel: null,
            active: true,
            id: null,
          },
        ];

    let totalOpening = 0;

    for (const variant of incoming) {
      let variantId = variant.id || null;

      if (variantId) {
        const existing = await tx.query<{ id: string }>(
          `select id from product_variants where id=$1 and product_id=$2 and company_id=$3 limit 1`,
          [variantId, productId, session.companyId],
        );
        if (!existing[0]) throw new ServiceError("Product variant not found.", 404);
        await tx.query(
          `update product_variants set size=$2, colour=$3, sku=$4, mrp=$5, wholesale_rate=$6,
            gst_rate=$7, low_stock_level=$8, active=$9, updated_at=now()
            where id=$1`,
          [
            variantId,
            variant.size || "",
            variant.colour || "",
            variant.sku || null,
            variant.mrp === null || variant.mrp === undefined ? null : d(variant.mrp).toFixed(2),
            variant.wholesaleRate === null || variant.wholesaleRate === undefined ? null : d(variant.wholesaleRate).toFixed(2),
            variant.gstRate === null || variant.gstRate === undefined ? null : d(variant.gstRate).toFixed(2),
            variant.lowStockLevel === null || variant.lowStockLevel === undefined
              ? null
              : d(variant.lowStockLevel).toFixed(3),
            variant.active ?? true,
          ],
        );
        continue;
      }

      const duplicateVariant = await tx.query<{ id: string }>(
        `select id from product_variants
          where product_id=$1 and lower(size)=lower($2) and lower(colour)=lower($3) limit 1`,
        [productId, variant.size || "", variant.colour || ""],
      );
      if (duplicateVariant[0]) {
        throw new ServiceError(
          `Variant with size "${variant.size || "-"}" and colour "${variant.colour || "-"}" already exists for this article.`,
          409,
        );
      }

      const opening = d(variant.openingStock || 0);
      totalOpening += opening.toNumber();
      const rows = await tx.query<{ id: string }>(
        `insert into product_variants (
          company_id, product_id, size, colour, sku, mrp, wholesale_rate, gst_rate,
          opening_stock, stock_quantity, low_stock_level, active
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10,$11) returning id`,
        [
          session.companyId,
          productId,
          variant.size || "",
          variant.colour || "",
          variant.sku || null,
          variant.mrp === null || variant.mrp === undefined ? null : d(variant.mrp).toFixed(2),
          variant.wholesaleRate === null || variant.wholesaleRate === undefined ? null : d(variant.wholesaleRate).toFixed(2),
          variant.gstRate === null || variant.gstRate === undefined ? null : d(variant.gstRate).toFixed(2),
          opening.toFixed(3),
          variant.lowStockLevel === null || variant.lowStockLevel === undefined
            ? null
            : d(variant.lowStockLevel).toFixed(3),
          variant.active ?? true,
        ],
      );
      variantId = rows[0].id;

      if (opening.greaterThan(0)) {
        await tx.query(
          `insert into stock_movements
            (company_id, variant_id, movement_type, quantity, balance_after, reference_type, notes, created_by)
           values ($1,$2,'opening',$3,$3,'opening',$4,$5)`,
          [session.companyId, variantId, opening.toFixed(3), "Opening stock", session.user.id],
        );
      }
    }

    if (!input.id) {
      await tx.query(`update products set opening_stock=$2 where id=$1`, [
        productId,
        d(totalOpening).toFixed(3),
      ]);
    }

    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: input.id ? "product.updated" : "product.created",
      entityType: "product",
      entityId: productId,
      details: { name: input.name, articleNumber: input.articleNumber },
    });

    return { id: productId };
  });
}

export async function setProductActive(session: Session, productId: string, active: boolean) {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("products")
      .update({ active })
      .eq("id", productId)
      .eq("company_id", session.companyId)
      .select("id")
      .maybeSingle();
    if (error) throw new ServiceError(error.message, 400);
    if (!data) throw new ServiceError("Product not found.", 404);

    await supabase.from("audit_logs").insert({
      company_id: session.companyId,
      actor_id: session.user.id,
      actor_name: session.user.name,
      action: active ? "product.activated" : "product.deactivated",
      entity_type: "product",
      entity_id: productId,
    });
    return { ok: true };
  }

  return transaction(async (tx) => {
    const rows = await tx.query<{ id: string }>(
      `update products set active=$3, updated_at=now() where id=$1 and company_id=$2 returning id`,
      [productId, session.companyId, active],
    );
    if (!rows[0]) throw new ServiceError("Product not found.", 404);
    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: active ? "product.activated" : "product.deactivated",
      entityType: "product",
      entityId: productId,
    });
    return { ok: true };
  });
}
