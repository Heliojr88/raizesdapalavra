import { and, eq, isNull, lte, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { newsletters, schedulerRuns, studies } from '../db/schema.ts';
import { dateToSaoPauloYmd } from '../lib/format.ts';
import { buildStudyEmailHtml, dispatchResendBroadcast, getBaseAppUrl } from './resend.ts';

export async function dispatchNewsletterForStudy(
  studyId: number,
  options: { mode: 'summary' | 'full'; subject?: string; previewText?: string; createdByEmail: string; appUrl: string },
): Promise<{ ok: boolean; pendingConfig?: boolean; newsletterId?: number; error?: string; duplicate?: boolean }> {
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

  // Prevent duplicate non-test broadcasts for the same study
  const existing = await db
    .select()
    .from(newsletters)
    .where(and(eq(newsletters.studyId, study.id), eq(newsletters.isTest, false)))
    .limit(1);

  const alreadySent = existing.find((n) => n.status === 'enviado' || n.status === 'enviando');
  if (alreadySent) {
    return { ok: false, duplicate: true, newsletterId: alreadySent.id, error: 'Já existe uma newsletter enviada para este estudo.' };
  }

  const defaultSubject = `Estudo Bíblico Diário | ${study.bibleReference || 'Escrituras'} – ${study.title}`;
  const subject = options.subject?.trim() || defaultSubject;
  const previewText = options.previewText?.trim() || study.excerpt.slice(0, 140);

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

  // Insert or reuse failed/draft row safely
  let newsletterRow = existing[0];
  if (!newsletterRow) {
    const [inserted] = await db
      .insert(newsletters)
      .values({
        studyId: study.id,
        subject,
        previewText,
        mode: options.mode,
        htmlSnapshot: html,
        status: 'enviando',
        isTest: false,
        createdByEmail: options.createdByEmail,
      })
      .returning();
    newsletterRow = inserted;
  } else {
    const [updated] = await db
      .update(newsletters)
      .set({
        subject,
        previewText,
        mode: options.mode,
        htmlSnapshot: html,
        status: 'enviando',
        updatedAt: new Date(),
      })
      .where(eq(newsletters.id, newsletterRow.id))
      .returning();
    newsletterRow = updated;
  }

  const result = await dispatchResendBroadcast({
    name: `Estudo #${study.studyNumber ?? study.id} — ${study.title}`,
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
    await db
      .update(newsletters)
      .set({
        status: 'falha',
        resendBroadcastId: result.broadcastId,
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
 * Strictly publishes studies first, and ONLY dispatches newsletters after commit.
 */
export async function runScheduledJobs(appUrlInput?: string) {
  const appUrl = getBaseAppUrl(appUrlInput);
  const [run] = await db
    .insert(schedulerRuns)
    .values({ status: 'executando' })
    .returning();

  const publishedIds: number[] = [];
  const newsletterStudyQueue: Array<{ studyId: number; mode: 'summary' | 'full' }> = [];
  const errors: string[] = [];

  try {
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

    // Step 3: Process standalone scheduled newsletters (not tied to newly published studies)
    const dueNewsletters = await db
      .select()
      .from(newsletters)
      .where(
        and(
          eq(newsletters.status, 'agendado'),
          eq(newsletters.isTest, false),
          ne(newsletters.studyId, 0),
          lte(newsletters.scheduledForUtc, new Date()),
        ),
      );

    for (const nl of dueNewsletters) {
      if (!nl.studyId) continue;
      const res = await dispatchNewsletterForStudy(nl.studyId, {
        mode: nl.mode === 'full' ? 'full' : 'summary',
        subject: nl.subject,
        previewText: nl.previewText,
        createdByEmail: nl.createdByEmail || 'cloud-scheduler',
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
        detailsJson: JSON.stringify({ publishedIds, sentCount, errors }),
      })
      .where(eq(schedulerRuns.id, run.id));

    return {
      runId: run.id,
      status: finalStatus,
      publishedStudiesCount: publishedIds.length,
      sentNewslettersCount: sentCount,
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
