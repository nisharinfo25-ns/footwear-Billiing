-- ============================================================================
-- Footwear Wholesale Billing - V10 Negative Inventory & Strict Series Support
-- Safe, non-destructive & idempotent
-- 1. Enables negative stock balances by default on company_settings
-- 2. Updates rpc_save_invoice so negative inventory is always allowed (0 -> -5 -> -8)
--    while resolving exact Catalogue (product_id + colour + size_series + size)
-- ============================================================================

alter table public.company_settings alter column allow_negative_stock set default true;
update public.company_settings set allow_negative_stock = true where allow_negative_stock = false;

create or replace function public.rpc_save_invoice(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_settings record;
  v_company record;
  v_idempotency text := nullif(trim(p_payload->>'idempotencyKey'), '');
  v_req_id uuid := nullif(trim(p_payload->>'id'), '')::uuid;
  v_status text := coalesce(nullif(p_payload->>'status', ''), 'issued');
  v_bill_type text := case when p_payload->>'billType' = 'gst_invoice' then 'gst_invoice' else 'sales_bill' end;
  v_linked_sales_id uuid := nullif(trim(p_payload->>'linkedSalesId'), '')::uuid;
  v_existing record;
  v_invoice_id uuid;
  v_invoice_number text := null;
  v_issued_at timestamptz := null;
  v_next_num integer;
  v_fy text;
  v_yr text;
  v_prefix text;
  v_item jsonb;
  v_alloc jsonb;
  v_item_id uuid;
  v_idx integer := 0;
  v_product_id uuid;
  v_variant_id uuid;
  v_alloc_var_id uuid;
  v_alloc_qty numeric(12,3);
  v_base_qty numeric(12,3);
  v_new_stock numeric(12,3);
  v_grand_total numeric(14,2) := coalesce((p_payload->>'grandTotal')::numeric, 0);
  v_received numeric(14,2) := coalesce((p_payload->>'amountReceived')::numeric, 0);
  v_balance numeric(14,2) := coalesce((p_payload->>'balanceDue')::numeric, 0);
  v_payment_type text := coalesce(nullif(p_payload->>'paymentType', ''), 'cash');
  v_payment_status text := coalesce(nullif(p_payload->>'paymentStatus', ''), 'unpaid');
  v_customer jsonb := coalesce(p_payload->'customer', '{}'::jsonb);
  v_customer_id uuid := nullif(trim(v_customer->>'id'), '')::uuid;
  v_customer_name text := trim(coalesce(v_customer->>'name', ''));
  v_transport jsonb := coalesce(p_payload->'transport', '{}'::jsonb);
  v_transporter_id uuid := nullif(trim(v_transport->>'transporterId'), '')::uuid;
  v_transporter_name text := trim(coalesce(v_transport->>'transporterName', ''));
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select id, company_id, full_name, role, active into v_profile from public.profiles where id = v_user_id limit 1;
  if not found or not v_profile.active then raise exception 'Active billing profile not found'; end if;
  select * into v_company from public.companies where id = v_profile.company_id and active = true limit 1;
  if not found then raise exception 'Company is inactive'; end if;
  select * into v_settings from public.company_settings where company_id = v_profile.company_id limit 1;

  if v_status not in ('draft', 'issued') then raise exception 'Invalid invoice status'; end if;

  if v_idempotency is not null then
    select id, status, invoice_number into v_existing
    from public.invoices where company_id = v_profile.company_id and idempotency_key = v_idempotency limit 1 for update;
    if found and v_existing.status = 'issued' then
      return jsonb_build_object('id', v_existing.id, 'invoiceNumber', v_existing.invoice_number, 'status', 'issued', 'duplicate', true);
    end if;
    if found and v_status = 'draft' and v_existing.status = 'draft' then
      return jsonb_build_object('id', v_existing.id, 'invoiceNumber', v_existing.invoice_number, 'status', 'draft', 'duplicate', true);
    end if;
  end if;

  if v_existing.id is null and v_req_id is not null then
    select id, status, invoice_number into v_existing
    from public.invoices where id = v_req_id and company_id = v_profile.company_id limit 1 for update;
    if not found then raise exception 'Invoice not found'; end if;
    if v_existing.status = 'issued' then
      return jsonb_build_object('id', v_existing.id, 'invoiceNumber', v_existing.invoice_number, 'status', 'issued', 'duplicate', true);
    end if;
    if v_existing.status = 'cancelled' then raise exception 'Cancelled invoices cannot be edited'; end if;
  end if;

  if v_status = 'draft' then
    if v_existing.id is not null and v_existing.invoice_number is not null then
      v_invoice_number := v_existing.invoice_number;
    else
      v_yr := to_char(coalesce(nullif(p_payload->>'invoiceDate', '')::date, current_date), 'YYYY');
      insert into public.invoice_sequences (company_id, financial_year, prefix, next_number)
      values (v_profile.company_id, v_yr, 'QT', 1)
      on conflict (company_id, financial_year, prefix) do nothing;
      select next_number into v_next_num from public.invoice_sequences
      where company_id = v_profile.company_id and financial_year = v_yr and prefix = 'QT' for update;
      update public.invoice_sequences set next_number = v_next_num + 1, updated_at = now()
      where company_id = v_profile.company_id and financial_year = v_yr and prefix = 'QT';
      v_invoice_number := 'QT-' || v_yr || '-' || lpad(v_next_num::text, 4, '0');
    end if;
  end if;

  if v_status = 'issued' then
    if v_customer_id is null and v_customer_name <> '' and lower(v_customer_name) <> 'walk-in customer' then
      select id into v_customer_id from public.customers
      where company_id = v_profile.company_id and lower(trim(name)) = lower(v_customer_name) limit 1;
      if not found then
        insert into public.customers (company_id, name, phone, state, state_code, active)
        values (v_profile.company_id, v_customer_name, nullif(v_customer->>'phone', ''),
          coalesce(nullif(v_customer->>'billingState', ''), v_settings.state),
          coalesce(nullif(v_customer->>'billingStateCode', ''), v_settings.state_code), true)
        returning id into v_customer_id;
      end if;
    end if;

    if v_transporter_id is null and v_transporter_name <> '' then
      select id into v_transporter_id from public.transporters
      where company_id = v_profile.company_id and lower(trim(name)) = lower(v_transporter_name) limit 1;
      if not found then
        insert into public.transporters (company_id, name, active)
        values (v_profile.company_id, v_transporter_name, true)
        returning id into v_transporter_id;
      end if;
    end if;

    v_fy := coalesce(v_settings.financial_year, '2026-27');
    v_prefix := case when v_bill_type = 'sales_bill' then 'SB' else coalesce(nullif(v_settings.invoice_prefix, ''), 'INV') end;
    insert into public.invoice_sequences (company_id, financial_year, prefix, next_number)
    values (v_profile.company_id, v_fy, v_prefix, coalesce(v_settings.invoice_start_number, 1))
    on conflict (company_id, financial_year, prefix) do nothing;
    select next_number into v_next_num from public.invoice_sequences
    where company_id = v_profile.company_id and financial_year = v_fy and prefix = v_prefix for update;
    update public.invoice_sequences set next_number = v_next_num + 1, updated_at = now()
    where company_id = v_profile.company_id and financial_year = v_fy and prefix = v_prefix;
    v_invoice_number := regexp_replace(v_prefix, '[/\\]+$', '') || '/' || v_fy || '/' || lpad(v_next_num::text, 4, '0');
    v_issued_at := now();
  end if;

  if v_existing.id is not null then
    v_invoice_id := v_existing.id;
    update public.invoices set
      invoice_number = v_invoice_number,
      invoice_date = coalesce(nullif(p_payload->>'invoiceDate', '')::date, current_date),
      status = v_status,
      bill_type = v_bill_type,
      linked_sales_id = v_linked_sales_id,
      customer_id = v_customer_id,
      customer_name = v_customer_name,
      customer_gstin = nullif(v_customer->>'gstin', ''),
      customer_phone = nullif(v_customer->>'phone', ''),
      customer_email = nullif(v_customer->>'email', ''),
      billing_address = nullif(v_customer->>'billingAddress', ''),
      shipping_address = coalesce(nullif(v_customer->>'shippingAddress', ''), nullif(v_customer->>'billingAddress', '')),
      billing_state = coalesce(nullif(v_customer->>'billingState', ''), nullif(p_payload->>'placeOfSupply', '')),
      billing_state_code = coalesce(nullif(v_customer->>'billingStateCode', ''), nullif(p_payload->>'placeOfSupplyCode', '')),
      billing_pin_code = nullif(v_customer->>'billingPin', ''),
      shipping_state = coalesce(nullif(v_customer->>'shippingState', ''), nullif(v_customer->>'billingState', ''), nullif(p_payload->>'placeOfSupply', '')),
      shipping_state_code = coalesce(nullif(v_customer->>'shippingStateCode', ''), nullif(v_customer->>'billingStateCode', ''), nullif(p_payload->>'placeOfSupplyCode', '')),
      shipping_pin_code = coalesce(nullif(v_customer->>'shippingPin', ''), nullif(v_customer->>'billingPin', '')),
      place_of_supply = coalesce(nullif(p_payload->>'placeOfSupply', ''), nullif(v_customer->>'billingState', '')),
      place_of_supply_code = coalesce(nullif(p_payload->>'placeOfSupplyCode', ''), nullif(v_customer->>'billingStateCode', '')),
      supply_type = coalesce(nullif(p_payload->>'supplyType', ''), 'intra'),
      payment_type = v_payment_type,
      subtotal = coalesce((p_payload->>'subtotal')::numeric, 0),
      discount_total = coalesce((p_payload->>'discountTotal')::numeric, 0),
      taxable_total = coalesce((p_payload->>'taxableTotal')::numeric, 0),
      cgst_total = coalesce((p_payload->>'cgstTotal')::numeric, 0),
      sgst_total = coalesce((p_payload->>'sgstTotal')::numeric, 0),
      igst_total = coalesce((p_payload->>'igstTotal')::numeric, 0),
      gst_total = coalesce((p_payload->>'gstTotal')::numeric, 0),
      additional_charges = coalesce((p_payload->>'additionalCharges')::numeric, 0),
      additional_charges_label = coalesce(nullif(p_payload->>'additionalChargesLabel', ''), 'Freight / Other Charges'),
      round_off = coalesce((p_payload->>'roundOff')::numeric, 0),
      grand_total = v_grand_total,
      amount_received = v_received,
      balance_due = v_balance,
      amount_in_words = nullif(p_payload->>'amountInWords', ''),
      payment_status = v_payment_status,
      transport = jsonb_set(coalesce(p_payload->'transport', '{}'::jsonb), '{transporter_id}', coalesce(to_jsonb(v_transporter_id), 'null'::jsonb)),
      notes = nullif(p_payload->>'notes', ''),
      terms = v_settings.terms,
      company_snapshot = case when v_status = 'issued' then p_payload->'companySnapshot' else null end,
      eway_status = 'not_required',
      idempotency_key = v_idempotency,
      issued_at = v_issued_at,
      updated_at = now()
    where id = v_invoice_id and company_id = v_profile.company_id and status = 'draft';
    delete from public.invoice_items where invoice_id = v_invoice_id and company_id = v_profile.company_id;
  else
    insert into public.invoices (
      company_id, invoice_number, invoice_date, status, bill_type, linked_sales_id, customer_id, customer_name,
      customer_gstin, customer_phone, customer_email, billing_address, shipping_address,
      billing_state, billing_state_code, billing_pin_code, shipping_state, shipping_state_code,
      shipping_pin_code, place_of_supply, place_of_supply_code, supply_type, payment_type,
      subtotal, discount_total, taxable_total, cgst_total, sgst_total, igst_total, gst_total,
      additional_charges, additional_charges_label, round_off, grand_total, amount_received,
      balance_due, amount_in_words, payment_status, transport, notes, terms, company_snapshot,
      eway_status, idempotency_key, issued_at, created_by
    ) values (
      v_profile.company_id, v_invoice_number, coalesce(nullif(p_payload->>'invoiceDate', '')::date, current_date),
      v_status, v_bill_type, v_linked_sales_id, v_customer_id, v_customer_name,
      nullif(v_customer->>'gstin', ''), nullif(v_customer->>'phone', ''), nullif(v_customer->>'email', ''),
      nullif(v_customer->>'billingAddress', ''), coalesce(nullif(v_customer->>'shippingAddress', ''), nullif(v_customer->>'billingAddress', '')),
      coalesce(nullif(v_customer->>'billingState', ''), nullif(p_payload->>'placeOfSupply', '')),
      coalesce(nullif(v_customer->>'billingStateCode', ''), nullif(p_payload->>'placeOfSupplyCode', '')),
      nullif(v_customer->>'billingPin', ''),
      coalesce(nullif(v_customer->>'shippingState', ''), nullif(v_customer->>'billingState', ''), nullif(p_payload->>'placeOfSupply', '')),
      coalesce(nullif(v_customer->>'shippingStateCode', ''), nullif(v_customer->>'billingStateCode', ''), nullif(p_payload->>'placeOfSupplyCode', '')),
      coalesce(nullif(v_customer->>'shippingPin', ''), nullif(v_customer->>'billingPin', '')),
      coalesce(nullif(p_payload->>'placeOfSupply', ''), nullif(v_customer->>'billingState', '')),
      coalesce(nullif(p_payload->>'placeOfSupplyCode', ''), nullif(v_customer->>'billingStateCode', '')),
      coalesce(nullif(p_payload->>'supplyType', ''), 'intra'), v_payment_type,
      coalesce((p_payload->>'subtotal')::numeric, 0), coalesce((p_payload->>'discountTotal')::numeric, 0),
      coalesce((p_payload->>'taxableTotal')::numeric, 0), coalesce((p_payload->>'cgstTotal')::numeric, 0),
      coalesce((p_payload->>'sgstTotal')::numeric, 0), coalesce((p_payload->>'igstTotal')::numeric, 0),
      coalesce((p_payload->>'gstTotal')::numeric, 0), coalesce((p_payload->>'additionalCharges')::numeric, 0),
      coalesce(nullif(p_payload->>'additionalChargesLabel', ''), 'Freight / Other Charges'),
      coalesce((p_payload->>'roundOff')::numeric, 0), v_grand_total, v_received, v_balance,
      nullif(p_payload->>'amountInWords', ''), v_payment_status,
      jsonb_set(coalesce(p_payload->'transport', '{}'::jsonb), '{transporter_id}', coalesce(to_jsonb(v_transporter_id), 'null'::jsonb)),
      nullif(p_payload->>'notes', ''), v_settings.terms,
      case when v_status = 'issued' then p_payload->'companySnapshot' else null end,
      'not_required', v_idempotency, v_issued_at, v_profile.id
    ) returning id into v_invoice_id;
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'items', '[]'::jsonb))
  loop
    v_idx := v_idx + 1;
    v_product_id := nullif(trim(v_item->>'productId'), '')::uuid;
    v_variant_id := nullif(trim(v_item->>'variantId'), '')::uuid;
    v_base_qty := coalesce((v_item->>'baseQuantity')::numeric, 0);

    insert into public.invoice_items (
      company_id, invoice_id, line_no, product_id, variant_id, description, hsn_code,
      article_number, size, colour, mrp, quantity, unit, unit_factor, base_quantity, rate,
      discount_percent, discount_amount, taxable_amount, gst_rate, cgst_amount, sgst_amount,
      igst_amount, gst_amount, line_total, size_allocations
    ) values (
      v_profile.company_id, v_invoice_id, v_idx, v_product_id, v_variant_id,
      coalesce(v_item->>'description', ''), coalesce(v_item->>'hsnCode', ''),
      coalesce(v_item->>'articleNumber', ''), coalesce(v_item->>'size', ''),
      coalesce(v_item->>'colour', ''), coalesce((v_item->>'mrp')::numeric, 0),
      coalesce((v_item->>'quantity')::numeric, 0), coalesce(nullif(v_item->>'unit', ''), 'pairs'),
      coalesce((v_item->>'unitFactor')::numeric, 1), v_base_qty, coalesce((v_item->>'rate')::numeric, 0),
      coalesce((v_item->>'discountPercent')::numeric, 0), coalesce((v_item->>'discountAmount')::numeric, 0),
      coalesce((v_item->>'taxableAmount')::numeric, 0), coalesce((v_item->>'gstRate')::numeric, 0),
      coalesce((v_item->>'cgstAmount')::numeric, 0), coalesce((v_item->>'sgstAmount')::numeric, 0),
      coalesce((v_item->>'igstAmount')::numeric, 0), coalesce((v_item->>'gstAmount')::numeric, 0),
      coalesce((v_item->>'lineTotal')::numeric, 0), v_item->'sizeAllocations'
    ) returning id into v_item_id;

    -- Negative stock ALWAYS allowed: deduct exact catalogue-wise stock unconditionally
    if v_status = 'issued' and v_linked_sales_id is null and coalesce(v_settings.track_stock, true) then
      if jsonb_array_length(coalesce(v_item->'sizeAllocations', '[]'::jsonb)) > 0 then
        for v_alloc in select * from jsonb_array_elements(v_item->'sizeAllocations')
        loop
          v_alloc_var_id := nullif(trim(v_alloc->>'variantId'), '')::uuid;
          v_alloc_qty := coalesce((v_alloc->>'quantity')::numeric, 0);
          if v_alloc_var_id is null and v_product_id is not null then
            select id into v_alloc_var_id from public.product_variants
            where company_id = v_profile.company_id
              and product_id = v_product_id
              and lower(size) = lower(coalesce(v_alloc->>'size', ''))
              and lower(colour) = lower(coalesce(v_item->>'colour', ''))
              and lower(coalesce(size_series, '')) = lower(coalesce(v_item->>'size', ''))
            limit 1;
          end if;
          if v_alloc_var_id is not null and v_alloc_qty > 0 then
            update public.product_variants set stock_quantity = stock_quantity - v_alloc_qty, updated_at = now()
            where id = v_alloc_var_id and company_id = v_profile.company_id returning stock_quantity into v_new_stock;
            if not found then
              raise exception 'Inventory variant not found for "% (Size %)".', coalesce(v_item->>'description', 'item'), coalesce(v_alloc->>'size', '');
            end if;
            insert into public.stock_movements (
              company_id, variant_id, movement_type, quantity, previous_stock, balance_after,
              reference_type, reference_id, invoice_item_id, reference_number, notes, created_by
            ) values (
              v_profile.company_id, v_alloc_var_id, 'sale', -v_alloc_qty, v_new_stock + v_alloc_qty, v_new_stock,
              'invoice', v_invoice_id, v_item_id, v_invoice_number, 'Bill ' || v_invoice_number || ' (Size ' || coalesce(v_alloc->>'size', '') || ')', v_profile.id
            );
          end if;
        end loop;
      elsif v_variant_id is not null and v_base_qty > 0 then
        update public.product_variants set stock_quantity = stock_quantity - v_base_qty, updated_at = now()
        where id = v_variant_id and company_id = v_profile.company_id returning stock_quantity into v_new_stock;
        if not found then
          raise exception 'Inventory variant not found for "%".', coalesce(v_item->>'description', 'item');
        end if;
        insert into public.stock_movements (
          company_id, variant_id, movement_type, quantity, previous_stock, balance_after,
          reference_type, reference_id, invoice_item_id, reference_number, notes, created_by
        ) values (
          v_profile.company_id, v_variant_id, 'sale', -v_base_qty, v_new_stock + v_base_qty, v_new_stock,
          'invoice', v_invoice_id, v_item_id, v_invoice_number, 'Bill ' || v_invoice_number, v_profile.id
        );
      end if;
    end if;
  end loop;

  if v_status = 'issued' and v_linked_sales_id is null then
    if v_received > 0 then
      insert into public.payments (
        company_id, invoice_id, customer_id, amount, method, reference, paid_at, source, notes, created_by
      ) values (
        v_profile.company_id, v_invoice_id, v_customer_id, v_received,
        case when v_payment_type = 'credit' then 'adjustment' else v_payment_type end,
        v_invoice_number, coalesce(nullif(p_payload->>'invoiceDate', '')::date, current_date),
        'invoice', 'Amount received with bill', v_profile.id
      );
    end if;

    if v_customer_id is not null then
      insert into public.customer_ledger_entries (
        company_id, customer_id, entry_date, entry_type, reference_id, reference_no, description, debit, credit, created_by
      ) values (
        v_profile.company_id, v_customer_id, coalesce(nullif(p_payload->>'invoiceDate', '')::date, current_date),
        'sale', v_invoice_id, v_invoice_number, 'Bill ' || v_invoice_number, v_grand_total, v_received, v_profile.id
      );
    end if;
  end if;

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (
    v_profile.company_id, v_profile.id, v_profile.full_name,
    case when v_status = 'issued' then 'invoice.issued' else 'invoice.draft_saved' end,
    'invoice', v_invoice_id,
    jsonb_build_object('invoiceNumber', v_invoice_number, 'billType', v_bill_type, 'customer', v_customer_name, 'grandTotal', v_grand_total, 'itemCount', v_idx)
  );

  return jsonb_build_object('id', v_invoice_id, 'invoiceNumber', v_invoice_number, 'customerId', v_customer_id, 'transporterId', v_transporter_id, 'status', v_status, 'duplicate', false);
end $$;
