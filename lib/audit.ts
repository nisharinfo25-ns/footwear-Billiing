import type { QueryFn } from "@/lib/db";

export async function writeAudit(
  query: QueryFn,
  input: {
    companyId: string;
    actorId?: string | null;
    actorName?: string | null;
    action: string;
    entityType?: string;
    entityId?: string | null;
    details?: Record<string, unknown>;
  },
) {
  await query(
    `insert into audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
     values ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
    [
      input.companyId,
      input.actorId ?? null,
      input.actorName ?? null,
      input.action,
      input.entityType ?? null,
      input.entityId ?? null,
      input.details ? JSON.stringify(input.details) : null,
    ],
  );
}
