import { and, asc, eq, inArray, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { newsletters, resendSyncJobs, schedulerRuns, studies, subscribers } from '../db/schema.ts';
import { dateToSaoPauloYmd } from '../lib/format.ts';
import {
  buildStudyEmailHtml,
  dispatchResendBroadcast,
  getBaseAppUrl,
  getResendStatus,
  reconcileBroadcastStatus,
  syncContactToResend,
} from './resend.ts';

const STALE_SENDING_MS = 10 * 60 * 1000; // 10 minutes before attempting safe recovery/reconciliation
const MAX_SYNC_ATTEMPTS = 8;

export async function enqueueResendSyncJob(params: {
  subscriberId?: number | null;
  email: string;
  firstName?: string;
  operation: 'upsert_active' | 'unsubscribe';
  lastError?: string;
}) {
  const email = params.email.trim().toLowerCase();
  const [job] = await db
    .insert(resendSyncJobs)
    .values({
      subscriberId: params.subscriberId ?? null,
      email,
      firstName: params.firstName || '',
      operation: params.operation,
      status: 'pendente',
      attempts: 0,
      nextRetryAt: new Date(),
      lastError: (params.lastError || '').slice(0, 500),
    })
    .returning();

  if (params.subscriberId) {
    await db
      .update(subscribers)
      .set({ resendSyncPending: true, updatedAt: new Date() })
      .where(eq(subscribers.id, params.subscriberId));
  }
  return job;
}

/**
 * Processes durable Resend contact synchronization jobs (upserts & unsubscribes).
 * Uses FOR UPDATE SKIP LOCKED for safe concurrency across instances.
 */
export async function processResendSyncQueue(onlyUnsubscribes = false): Promise<{
  processed: number;
  succeeded: number;
  remainingPendingUnsubscribes: number;
}> {
  const resendStatus = getResendStatus();
  if (!resendStatus.hasApiKey) {
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(resendSyncJobs)
      .where(and(eq(resendSyncJobs.operation, 'unsubscribe'), ne(resendSyncJobs.status, 'concluido')));
    return { processed: 0, succeeded: 0, remainingPendingUnsubscribes: Number(count || 0) };
  }

  let processed = 0;
  let succeeded = 0;

  const jobs = await db.transaction(async (tx) => {
    const conds = [
      or(eq(resendSyncJobs.status, 'pendente'), eq(resendSyncJobs.status, 'falha'))!,
      lte(resendSyncJobs.nextRetryAt, new Date()),
      lt(resendSyncJobs.attempts, MAX_SYNC_ATTEMPTS),
    ];
    if (onlyUnsubscribes) conds.push(eq(resendSyncJobs.operation, 'unsubscribe'));

    return tx
      .select()
      .from(resendSyncJobs)
      .where(and(...conds))
      .orderBy(asc(resendSyncJobs.createdAt))
      .limit(25)
      .for('update', { skipLocked: true });
  });

  for (const job of jobs) {
    processed++;
    const unsubscribed = job.operation === 'unsubscribe';
    const syncRes = await syncContactToResend(job.email, job.firstName, unsubscribed);

    if (!syncRes.pendingConfig && !syncRes.error) {
      succeeded++;
      await db
        .update(resendSyncJobs)
        .set({ status: 'concluido', lastError: '', updatedAt: new Date() })
        .where(eq(resendSyncJobs.id, job.id));

      if (job.subscriberId) {
        const [{ stillPending }] = await db
          .select({ stillPending: sql<number>`count(*)::int` })
          .from(resendSyncJobs)
          .where(and(eq(resendSyncJobs.subscriberId, job.subscriberId), ne(resendSyncJobs.status, 'concluido')));
        if (Number(stillPending || 0) === 0) {
          await db
            .update(subscribers)
            .set({
              resendSyncPending: false,
              resendContactId: syncRes.contactId || undefined,
              updatedAt: new Date(),
            })
            .where(eq(subscribers.id, job.subscriberId));
        }
      }
    } else {
      const nextAttempts = job.attempts + 1;
      const delayMinutes = Math.min(60, Math.pow(2, nextAttempts));
      await db
        .update(resendSyncJobs)
        .set({
          status: nextAttempts >= MAX_SYNC_ATTEMPTS ? 'falha' : 'pendente',
          attempts: nextAttempts,
          nextRetryAt: new Date(Date.now() + delayMinutes * 60_000),
          lastError: (syncRes.error || 'Falha ao sincronizar contato no Resend.').slice(0, 500),
          updatedAt: new Date(),
        })
        .where(eq(resendSyncJobs.id, job.id));
    }
  }

  const remainingPendingUnsubscribes = await countPendingUnsubscribeSyncs();

  return {
    processed,
    succeeded,
    remainingPendingUnsubscribes,
  };
}

export async function countPendingUnsubscribeSyncs(): Promise<number> {
  const result = await db.execute(sql`
    SELECT COUNT(DISTINCT email)::int AS total FROM (
      SELECT lower(email) AS email FROM resend_sync_jobs
      WHERE operation = 'unsubscribe' AND status <> 'concluido'
      UNION
      SELECT lower(email) AS email FROM subscribers
      WHERE status IN ('descadastrado', 'suprimido') AND resend_sync_pending = true
    ) AS pending_unsubs
  `);
  const rows = (result as unknown as { rows?: Array<{ total?: number }> }).rows || [];
  return Number(rows[0]?.total || 0);
}

/**
 * Safely inspects interrupted 'enviando' newsletters (>10 min) and reconciles
 * their actual status with Resend before ever allowing a retry.
 */
export async function recoverStaleSendingNewsletters(): Promise<{ reconciled: number; sent: number; failed: number }> {
  const cutoff = new Date(Date.now() - STALE_SENDING_MS);
  const staleRows = await db
    .select()
    .from(newsletters)
    .where(
      and(
        eq(newsletters.status, 'enviando'),
        eq(newsletters.isTest, false),
        lte(sql`coalesce(${newsletters.sendingStartedAt}, ${newsletters.updatedAt})`, cutoff),
      ),
    );

  let sent = 0;
  let failed = 0;

  for (const row of staleRows) {
    const [study] = row.studyId
      ? await db.select().from(studies).where(eq(studies.id, row.studyId)).limit(1)
      : [undefined];
    const expectedName = study
      ? `Estudo #${study.studyNumber ?? study.id} — ${study.title}`
      : row.subject;

    const recon = await reconcileBroadcastStatus({
      broadcastId: row.resendBroadcastId,
      expectedName,
    });

    if (recon.state === 'sent' || recon.state === 'queued') {
      sent++;
      await db
        .update(newsletters)
        .set({
          status: 'enviado',
          resendBroadcastId: recon.broadcastId || row.resendBroadcastId,
          sentAt: row.sentAt || new Date(),
          lastError: '',
          updatedAt: new Date(),
        })
        .where(eq(newsletters.id, row.id));
    } else if (recon.state === 'not_found') {
      failed++;
      await db
        .update(newsletters)
        .set({
          status: 'falha',
          lastError: 'Envio interrompido recuperado após reconciliação: não localizado no Resend. Seguro para reenvio manual.',
          updatedAt: new Date(),
        })
        .where(eq(newsletters.id, row.id));
    } else {
      failed++;
      await db
        .update(newsletters)
        .set({
          status: 'enviando',
          lastError: `Aguardando reconciliação manual com o Resend: ${recon.error || 'status indeterminado'}`.slice(0, 500),
          updatedAt: new Date(),
        })
        .where(eq(newsletters.id, row.id));
    }
  }

  return { reconciled: staleRows.length, sent, failed };
}

export async function dispatchNewsletterForStudy(
  studyId: number,
  options: { mode: 'summary' | 'full'; subject?: string; previewText?: string; createdByEmail: string; appUrl: string },
): Promise<{
  ok: boolean;
  pendingConfig?: boolean;
  blockedPendingUnsubscribe?: boolean;
  needsReconciliation?: boolean;
  newsletterId?: number;
  error?: string;
  duplicate?: boolean;
}> {
  const [study] = await db
    .select()
    .from(studies)
    .where(and(eq(studies.id, studyId), isNull(studies.deletedAt)))
    .limit(1);

  if (!study) {
    return { ok: false, error: 'Estudo não encontrado.' };
  }

  if (study.isDemo) {
    return { ok: false, error: 'O estudo demonstrativo não pode ser enviado por newsletter.' };
  }

  if (study.status !== 'publicado') {
    return { ok: false, error: 'A newsletter somente pode ser enviada após o estudo estar publicado.' };
  }

  // CRITICAL: Flush pending unsubscribes FIRST and block broadcast if any remain unsynced!
  const syncResult = await processResendSyncQueue(true);
  if (syncResult.remainingPendingUnsubscribes > 0) {
    return {
      ok: false,
      blockedPendingUnsubscribe: true,
      error: `Disparo bloqueado: existem ${syncResult.remainingPendingUnsubscribes} cancelamento(s) pendente(s) de sincronização com o Resend.`,
    };
  }

  const defaultSubject = `Estudo Bíblico Diário | ${study.bibleReference || 'Escrituras'} – ${study.title}`;
  const subject = options.subject?.trim() || defaultSubject;
  const previewText = options.previewText?.trim() || study.excerpt.slice(0, 140);
  const broadcastName = `Estudo #${study.studyNumber ?? study.id} — ${study.title}`;

  const html = buildStudyEmailHtml({
    title: study.title,
    bibleReference: study.bibleReference,
    publishDateSp: study.publishDateSp || dateToSaoPauloYmd(study.publishedAtUtc || new Date()),
    slug: study.slug,
    coverImageUrl: study.coverImageUrl,
    excerpt: study.excerpt,
    contentHtml: study.contentHtml,
    truthOfTheDay: study.truthOfTheDay,
    mode: options.mode,
    unsubscribeUrl: '{{{RESEND_UNSUBSCRIBE_URL}}}',
    appUrl: options.appUrl,
  });

  // Check if a previous attempt needs reconciliation before sending again
  const [prevRow] = await db
    .select()
    .from(newsletters)
    .where(and(eq(newsletters.studyId, study.id), eq(newsletters.isTest, false)))
    .limit(1);

  if (prevRow && prevRow.status === 'falha') {
    const recon = await reconcileBroadcastStatus({
      broadcastId: prevRow.resendBroadcastId,
      expectedName: broadcastName,
    });
    if (recon.state === 'sent' || recon.state === 'queued') {
      await db
        .update(newsletters)
        .set({
          status: 'enviado',
          resendBroadcastId: recon.broadcastId || prevRow.resendBroadcastId,
          sentAt: prevRow.sentAt || new Date(),
          lastError: '',
          updatedAt: new Date(),
        })
        .where(eq(newsletters.id, prevRow.id));
      return {
        ok: false,
        duplicate: true,
        newsletterId: prevRow.id,
        error: 'Reconciliação detectou que este broadcast já foi enviado no Resend.',
      };
    }
    if (recon.state === 'unknown' && getResendStatus().configured) {
      return {
        ok: false,
        needsReconciliation: true,
        newsletterId: prevRow.id,
        error: `Não foi possível confirmar o status anterior no Resend: ${recon.error || 'tente reconciliar novamente'}.`,
      };
    }
  }

  // Atomically reserve sending lock in PostgreSQL using the partial unique index
  const now = new Date();
  let newsletterRow: typeof newsletters.$inferSelect | undefined;
  const [inserted] = await db
    .insert(newsletters)
    .values({
      studyId: study.id,
      subject,
      previewText,
      mode: options.mode,
      htmlSnapshot: html,
      status: 'enviando',
      sendingStartedAt: now,
      isTest: false,
      createdByEmail: options.createdByEmail,
    })
    .onConflictDoNothing()
    .returning();

  if (inserted) {
    newsletterRow = inserted;
  } else {
    const [claimed] = await db
      .update(newsletters)
      .set({
        subject,
        previewText,
        mode: options.mode,
        htmlSnapshot: html,
        status: 'enviando',
        sendingStartedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(newsletters.studyId, study.id),
          eq(newsletters.isTest, false),
          ne(newsletters.status, 'enviado'),
          ne(newsletters.status, 'enviando'),
        ),
      )
      .returning();

    if (!claimed) {
      const [existing] = await db
        .select({ id: newsletters.id })
        .from(newsletters)
        .where(and(eq(newsletters.studyId, study.id), eq(newsletters.isTest, false)))
        .limit(1);
      return {
        ok: false,
        duplicate: true,
        newsletterId: existing?.id,
        error: 'Já existe uma newsletter enviada ou em envio para este estudo.',
      };
    }
    newsletterRow = claimed;
  }

  const result = await dispatchResendBroadcast({
    name: broadcastName,
    subject,
    previewText,
    html,
  });

  if (result.pendingConfig) {
    await db
      .update(newsletters)
      .set({
        status: 'falha',
        lastError: result.error || 'Resend pendente de configuração externa.',
        updatedAt: new Date(),
      })
      .where(eq(newsletters.id, newsletterRow.id));
    return { ok: false, pendingConfig: true, newsletterId: newsletterRow.id, error: result.error };
  }

  if (result.error) {
    // Reconcile immediately on timeout/failure if Resend returned or might have created a broadcast
    const recon = await reconcileBroadcastStatus({
      broadcastId: result.broadcastId,
      expectedName: broadcastName,
    });
    if (recon.state === 'sent' || recon.state === 'queued') {
      await db
        .update(newsletters)
        .set({
          status: 'enviado',
          resendBroadcastId: recon.broadcastId || result.broadcastId,
          sentAt: new Date(),
          lastError: '',
          updatedAt: new Date(),
        })
        .where(eq(newsletters.id, newsletterRow.id));
      return { ok: true, newsletterId: newsletterRow.id };
    }

    await db
      .update(newsletters)
      .set({
        status: 'falha',
        resendBroadcastId: result.broadcastId || recon.broadcastId,
        retryCount: sql`${newsletters.retryCount} + 1`,
        lastError: result.error,
        updatedAt: new Date(),
      })
      .where(eq(newsletters.id, newsletterRow.id));
    return { ok: false, newsletterId: newsletterRow.id, error: result.error };
  }

  await db
    .update(newsletters)
    .set({
      status: 'enviado',
      resendBroadcastId: result.broadcastId,
      sentAt: new Date(),
      lastError: '',
      updatedAt: new Date(),
    })
    .where(eq(newsletters.id, newsletterRow.id));

  return { ok: true, newsletterId: newsletterRow.id };
}

/**
 * Idempotent runner invoked by Google Cloud Scheduler (POST /api/internal/scheduler/run)
 * Uses PostgreSQL FOR UPDATE SKIP LOCKED to guarantee safe concurrency.
 * 1. Processes durable Resend sync queue (unsubscribes & activations)
 * 2. Reconciles stale 'enviando' broadcasts (>10 min)
 * 3. Atomically publishes due scheduled studies
 * 4. Dispatches newsletters strictly after commit (blocked if pending unsubscribes remain)
 */
export async function runScheduledJobs(appUrlInput?: string, options?: { manual?: boolean }) {
  const appUrl = getBaseAppUrl(appUrlInput);
  const nowCheck = new Date();
  const staleCutoff = new Date(nowCheck.getTime() - STALE_SENDING_MS);

  // Single lightweight read-only check so automated cron ticks skip DB writes when idle (Neon-friendly)
  if (!options?.manual) {
    const idleResult = await db.execute(sql`
      SELECT
        EXISTS (SELECT 1 FROM resend_sync_jobs WHERE status IN ('pendente', 'falha') AND next_retry_at <= ${nowCheck} AND attempts < ${MAX_SYNC_ATTEMPTS}) AS has_sync,
        EXISTS (SELECT 1 FROM newsletters WHERE status = 'enviando' AND is_test = false AND coalesce(sending_started_at, updated_at) <= ${staleCutoff}) AS has_stale,
        EXISTS (SELECT 1 FROM studies WHERE status = 'agendado' AND deleted_at IS NULL AND scheduled_for_utc <= ${nowCheck}) AS has_study,
        EXISTS (SELECT 1 FROM newsletters WHERE status = 'agendado' AND is_test = false AND scheduled_for_utc <= ${nowCheck}) AS has_newsletter
    `);
    const flagRow = ((idleResult as unknown as { rows?: Array<Record<string, boolean>> }).rows || [])[0] || {};
    if (!flagRow.has_sync && !flagRow.has_stale && !flagRow.has_study && !flagRow.has_newsletter) {
      return {
        runId: null,
        status: 'ocioso' as const,
        skippedIdle: true,
        publishedStudiesCount: 0,
        sentNewslettersCount: 0,
        queueResult: { processed: 0, succeeded: 0, remainingPendingUnsubscribes: 0 },
        recoveryResult: { reconciled: 0, sent: 0, failed: 0 },
        errors: [] as string[],
      };
    }
  }

  const [run] = await db
    .insert(schedulerRuns)
    .values({ status: 'executando' })
    .returning();

  const publishedIds: number[] = [];
  const newsletterStudyQueue: Array<{ studyId: number; mode: 'summary' | 'full' }> = [];
  const standaloneQueue: Array<{
    id: number;
    studyId: number;
    mode: 'summary' | 'full';
    subject: string;
    previewText: string;
    createdByEmail: string;
  }> = [];
  const errors: string[] = [];

  try {
    // Step 0a: Process durable Resend sync queue first
    const queueResult = await processResendSyncQueue(false);
    // Step 0b: Reconcile interrupted/stale sends safely
    const recoveryResult = await recoverStaleSendingNewsletters();

    // Transaction 1: Atomically lock and publish due scheduled studies
    await db.transaction(async (tx) => {
      const dueStudies = await tx
        .select()
        .from(studies)
        .where(
          and(
            eq(studies.status, 'agendado'),
            isNull(studies.deletedAt),
            lte(studies.scheduledForUtc, new Date()),
          ),
        )
        .for('update', { skipLocked: true });

      for (const s of dueStudies) {
        const now = new Date();
        await tx
          .update(studies)
          .set({
            status: 'publicado',
            publishedAtUtc: now,
            publishDateSp: s.publishDateSp || dateToSaoPauloYmd(now),
            updatedAt: now,
          })
          .where(eq(studies.id, s.id));

        publishedIds.push(s.id);
        if (s.sendNewsletterOnPublish && !s.isDemo) {
          newsletterStudyQueue.push({
            studyId: s.id,
            mode: s.newsletterMode === 'full' ? 'full' : 'summary',
          });
        }
      }
    });

    // Step 2: ONLY after publication transaction commits, dispatch newsletters
    let sentCount = 0;
    for (const item of newsletterStudyQueue) {
      const res = await dispatchNewsletterForStudy(item.studyId, {
        mode: item.mode,
        createdByEmail: 'cloud-scheduler',
        appUrl,
      });
      if (res.ok) {
        sentCount++;
      } else if (!res.duplicate) {
        errors.push(`Estudo ${item.studyId}: ${res.error || 'Falha no envio'}`);
      }
    }

    // Step 3: Atomically lock standalone scheduled newsletters for published, non-demo studies
    await db.transaction(async (tx) => {
      const dueNewsletters = await tx
        .select({
          id: newsletters.id,
          studyId: newsletters.studyId,
          mode: newsletters.mode,
          subject: newsletters.subject,
          previewText: newsletters.previewText,
          createdByEmail: newsletters.createdByEmail,
          studyStatus: studies.status,
          studyIsDemo: studies.isDemo,
          studyDeletedAt: studies.deletedAt,
        })
        .from(newsletters)
        .innerJoin(studies, eq(newsletters.studyId, studies.id))
        .where(
          and(
            eq(newsletters.status, 'agendado'),
            eq(newsletters.isTest, false),
            lte(newsletters.scheduledForUtc, new Date()),
          ),
        )
        .for('update', { of: newsletters, skipLocked: true });

      for (const nl of dueNewsletters) {
        if (!nl.studyId || nl.studyIsDemo || nl.studyDeletedAt) continue;
        if (nl.studyStatus !== 'publicado') continue;
        standaloneQueue.push({
          id: nl.id,
          studyId: nl.studyId,
          mode: nl.mode === 'full' ? 'full' : 'summary',
          subject: nl.subject,
          previewText: nl.previewText,
          createdByEmail: nl.createdByEmail || 'cloud-scheduler',
        });
      }
    });

    for (const nl of standaloneQueue) {
      const res = await dispatchNewsletterForStudy(nl.studyId, {
        mode: nl.mode,
        subject: nl.subject,
        previewText: nl.previewText,
        createdByEmail: nl.createdByEmail,
        appUrl,
      });
      if (res.ok) {
        sentCount++;
      } else if (!res.duplicate) {
        errors.push(`Newsletter ${nl.id}: ${res.error || 'Falha no envio'}`);
      }
    }

    const finalStatus = errors.length > 0 ? (publishedIds.length > 0 || sentCount > 0 ? 'parcial' : 'erro') : 'sucesso';
    await db
      .update(schedulerRuns)
      .set({
        finishedAt: new Date(),
        status: finalStatus,
        publishedStudiesCount: publishedIds.length,
        sentNewslettersCount: sentCount,
        errorMessage: errors.join(' | ').slice(0, 1000),
        detailsJson: JSON.stringify({
          publishedIds,
          sentCount,
          queueResult,
          recoveryResult,
          errors,
        }),
      })
      .where(eq(schedulerRuns.id, run.id));

    return {
      runId: run.id,
      status: finalStatus,
      publishedStudiesCount: publishedIds.length,
      sentNewslettersCount: sentCount,
      queueResult,
      recoveryResult,
      errors,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro interno do agendador.';
    await db
      .update(schedulerRuns)
      .set({
        finishedAt: new Date(),
        status: 'erro',
        errorMessage: message.slice(0, 1000),
      })
      .where(eq(schedulerRuns.id, run.id));
    throw err;
  }
}
