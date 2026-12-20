import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { count, eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { admins } from '../db/schema.ts';

export interface AdminRecord {
  id: number;
  uid: string | null;
  email: string;
  name: string;
  role: string;
  active: boolean;
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  adminRecord?: AdminRecord;
}

const DEFAULT_BOOTSTRAP_EMAIL = 'hjdf1988@gmail.com';

export function getBootstrapAdminEmail(): string {
  const envEmail = process.env['INITIAL_ADMIN_EMAIL']?.trim().toLowerCase();
  return envEmail || DEFAULT_BOOTSTRAP_EMAIL;
}

/**
 * Verifies Firebase ID token, email_verified === true, and active status in the `admins` table.
 * CRITICAL: `INITIAL_ADMIN_EMAIL` is ONLY honored ONCE when `admins` table is completely empty.
 * A revoked admin (`active = false`) can NEVER regain access via bootstrap configuration.
 */
export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Acesso não autorizado. Faça login com sua conta Google.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Token de autenticação ausente.' });
    return;
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (err) {
    console.error('Firebase token verification failed:', err);
    res.status(401).json({ error: 'Sessão inválida ou expirada. Faça login novamente.' });
    return;
  }

  const email = decoded.email?.trim().toLowerCase();
  if (!email) {
    res.status(403).json({ error: 'A conta Google não informou um endereço de e-mail válido.' });
    return;
  }

  if (decoded.email_verified !== true) {
    res.status(403).json({ error: 'É necessário que o e-mail da conta Google esteja verificado.' });
    return;
  }

  try {
    const existingRows = await db
      .select()
      .from(admins)
      .where(eq(admins.email, email))
      .limit(1);

    let record = existingRows[0];

    if (!record) {
      // Strictly check if table is completely empty before allowing one-time bootstrap
      const [{ total }] = await db.select({ total: count() }).from(admins);
      if (Number(total) === 0 && email === getBootstrapAdminEmail()) {
        const inserted = await db
          .insert(admins)
          .values({
            uid: decoded.uid,
            email,
            name: decoded.name || email.split('@')[0],
            role: 'owner',
            active: true,
            lastLoginAt: new Date(),
          })
          .onConflictDoNothing()
          .returning();

        if (inserted[0]) {
          record = inserted[0];
        } else {
          const retry = await db.select().from(admins).where(eq(admins.email, email)).limit(1);
          record = retry[0];
        }
      }
    }

    if (!record) {
      res.status(403).json({
        error: 'Sua conta não possui permissão para acessar o painel administrativo.',
      });
      return;
    }

    // Revoked administrators are ALWAYS blocked — even if matching INITIAL_ADMIN_EMAIL
    if (!record.active) {
      res.status(403).json({
        error: 'Este acesso administrativo foi revogado. Entre em contato com o responsável.',
      });
      return;
    }

    // Update UID / lastLoginAt cleanly without blocking on race conditions
    if (record.uid !== decoded.uid || !record.lastLoginAt) {
      await db
        .update(admins)
        .set({
          uid: decoded.uid,
          name: record.name || decoded.name || email.split('@')[0],
          lastLoginAt: new Date(),
        })
        .where(eq(admins.id, record.id));
    } else {
      // Keep lastLoginAt reasonably fresh (every 15 min)
      const ageMs = Date.now() - record.lastLoginAt.getTime();
      if (ageMs > 15 * 60 * 1000) {
        await db.update(admins).set({ lastLoginAt: new Date() }).where(eq(admins.id, record.id));
      }
    }

    req.user = decoded;
    req.adminRecord = {
      id: record.id,
      uid: decoded.uid,
      email: record.email,
      name: record.name || decoded.name || email,
      role: record.role,
      active: record.active,
    };
    next();
  } catch (err) {
    console.error('Admin verification database error:', err);
    res.status(500).json({ error: 'Não foi possível verificar suas permissões agora.' });
  }
};

/**
 * Restricts sensitive administrative operations (managing admins, global site settings,
 * full exports, permanent deletions, and subscriber removal) exclusively to 'owner' role.
 */
export const requireOwner = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.adminRecord) {
    res.status(401).json({ error: 'Acesso não autorizado.' });
    return;
  }
  if (req.adminRecord.role !== 'owner') {
    res.status(403).json({
      error: 'Esta ação é restrita ao administrador proprietário (owner).',
    });
    return;
  }
  next();
};
