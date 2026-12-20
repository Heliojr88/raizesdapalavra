import { db } from '../db/index.ts';
import { adminAuditLogs } from '../db/schema.ts';

export async function logAdminAction(params: {
  adminId?: number | null;
  adminEmail: string;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.insert(adminAuditLogs).values({
      adminId: params.adminId ?? null,
      adminEmail: params.adminEmail,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId != null ? String(params.entityId) : null,
      detailsJson: JSON.stringify(params.details ?? {}),
    });
  } catch (err) {
    console.error('Failed to record admin audit log:', err);
  }
}
