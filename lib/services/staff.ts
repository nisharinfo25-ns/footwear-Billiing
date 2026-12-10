import crypto from "node:crypto";
import { query, queryOne, transaction } from "@/lib/db";
import type { Session } from "@/lib/types";
import { ServiceError } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { hashPassword } from "@/lib/auth/secret";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type StaffInput = {
  id?: string | null;
  name: string;
  email: string;
  role: "admin" | "staff";
  password?: string;
  active?: boolean;
};

export async function saveStaff(session: Session, input: StaffInput) {
  const email = input.email.trim().toLowerCase();
  const password = (input.password ?? "").trim();

  if (!input.id && password.length < 8) {
    throw new ServiceError("Set a password of at least 8 characters for the new staff login.", 400);
  }

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();

    const { data: dupRows } = await supabase
      .from("profiles")
      .select("id")
      .ilike("email", email)
      .limit(5);
    const duplicate = (dupRows ?? []).find((r) => r.id !== (input.id ?? ""));
    if (duplicate) throw new ServiceError("Another account already uses this email address.", 409);

    if (input.id) {
      const staffId = input.id;
      const { data: existing } = await supabase
        .from("profiles")
        .select("id, role, active")
        .eq("id", staffId)
        .eq("company_id", session.companyId)
        .limit(1)
        .maybeSingle();

      if (!existing) throw new ServiceError("Staff account not found.", 404);

      const removingAdmin =
        existing.role === "admin" && (input.role !== "admin" || input.active === false);
      if (removingAdmin) {
        if (existing.id === session.user.id) {
          throw new ServiceError("You cannot remove your own administrator access.", 409);
        }
        const { count } = await supabase
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("company_id", session.companyId)
          .eq("role", "admin")
          .eq("active", true)
          .neq("id", existing.id);
        if ((count ?? 0) === 0) {
          throw new ServiceError("At least one active administrator must remain.", 409);
        }
      }

      if (password) {
        if (password.length < 8) {
          throw new ServiceError("Password must be at least 8 characters.", 400);
        }
        const admin = getSupabaseAdmin();
        if (!admin) {
          throw new ServiceError(
            "Resetting another user's password requires SUPABASE_SERVICE_ROLE_KEY on the server, or reset it from the Supabase Dashboard.",
            501,
          );
        }
        const { error: pwError } = await admin.auth.admin.updateUserById(staffId, { password });
        if (pwError) throw new ServiceError(pwError.message, 400);
      }

      const { error: updateError } = await supabase
        .from("profiles")
        .update({
          full_name: input.name,
          email,
          role: input.role,
          active: input.active ?? true,
        })
        .eq("id", staffId)
        .eq("company_id", session.companyId);

      if (updateError) throw new ServiceError(updateError.message, 400);

      await supabase.from("audit_logs").insert({
        company_id: session.companyId,
        actor_id: session.user.id,
        actor_name: session.user.name,
        action: "staff.updated",
        entity_type: "profile",
        entity_id: staffId,
        details: { email, role: input.role, active: input.active ?? true, passwordChanged: Boolean(password) },
      });

      return { id: staffId };
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new ServiceError(
        "Creating new staff Auth accounts from the app requires SUPABASE_SERVICE_ROLE_KEY in server environment variables. Alternatively, create the user in Supabase Dashboard -> Authentication -> Users and add their row to public.profiles.",
        501,
      );
    }

    const { data: created, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: input.name },
    });
    if (error || !created.user) throw new ServiceError(error?.message ?? "Could not create the staff login.", 400);

    const { error: profileError } = await supabase.from("profiles").insert({
      id: created.user.id,
      company_id: session.companyId,
      email,
      full_name: input.name,
      role: input.role,
      active: input.active ?? true,
    });
    if (profileError) {
      await admin.auth.admin.deleteUser(created.user.id).catch(() => undefined);
      throw new ServiceError(profileError.message, 400);
    }

    await supabase.from("audit_logs").insert({
      company_id: session.companyId,
      actor_id: session.user.id,
      actor_name: session.user.name,
      action: "staff.created",
      entity_type: "profile",
      entity_id: created.user.id,
      details: { email, role: input.role },
    });

    return { id: created.user.id };
  }

  // Local PGlite fallback
  const duplicate = await queryOne<{ id: string }>(
    `select id from profiles where lower(email)=$1 and ($2::uuid is null or id <> $2::uuid) limit 1`,
    [email, input.id || null],
  );
  if (duplicate) throw new ServiceError("Another account already uses this email address.", 409);

  if (input.id) {
    const staffId = input.id;
    const existing = await queryOne<{ id: string; role: string; active: boolean }>(
      `select id, role, active from profiles where id=$1 and company_id=$2 limit 1`,
      [staffId, session.companyId],
    );
    if (!existing) throw new ServiceError("Staff account not found.", 404);

    const removingAdmin =
      existing.role === "admin" && (input.role !== "admin" || input.active === false);
    if (removingAdmin) {
      if (existing.id === session.user.id) {
        throw new ServiceError("You cannot remove your own administrator access.", 409);
      }
      const admins = await queryOne<{ count: number | string }>(
        `select count(*)::int as count from profiles where company_id=$1 and role='admin' and active=true and id <> $2`,
        [session.companyId, existing.id],
      );
      if (Number(admins?.count ?? 0) === 0) {
        throw new ServiceError("At least one active administrator must remain.", 409);
      }
    }

    return transaction(async (tx) => {
      await tx.query(
        `update profiles set full_name=$3, email=$4, role=$5, active=$6, updated_at=now()
          where id=$1 and company_id=$2`,
        [staffId, session.companyId, input.name, email, input.role, input.active ?? true],
      );

      if (password) {
        if (password.length < 8) {
          throw new ServiceError("Password must be at least 8 characters.", 400);
        }
        await tx.query(`update profiles set password_hash=$2 where id=$1`, [
          staffId,
          hashPassword(password),
        ]);
      }

      await writeAudit(tx.query, {
        companyId: session.companyId,
        actorId: session.user.id,
        actorName: session.user.name,
        action: "staff.updated",
        entityType: "profile",
        entityId: staffId,
        details: { email, role: input.role, active: input.active ?? true, passwordChanged: Boolean(password) },
      });
      return { id: staffId };
    });
  }

  const userId = crypto.randomUUID();
  return transaction(async (tx) => {
    await tx.query(`insert into auth.users (id, email) values ($1,$2)`, [userId, email]);
    await tx.query(
      `insert into profiles (id, company_id, email, full_name, role, active, password_hash)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [userId, session.companyId, email, input.name, input.role, input.active ?? true, hashPassword(password)],
    );
    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: "staff.created",
      entityType: "profile",
      entityId: userId,
      details: { email, role: input.role },
    });
    return { id: userId };
  });
}
