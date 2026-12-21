import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import * as dotenv from 'dotenv';
import { eq, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import { newsletters, slugRedirects, siteSettings, subscribers, webhookEvents } from './src/db/schema.ts';
import { publicRouter } from './src/server/routes-public.ts';
import { adminRouter } from './src/server/routes-admin.ts';
import { assertProductionHmacSecret, verifyResendWebhook } from './src/server/resend.ts';
import { runScheduledJobs } from './src/server/scheduler.ts';
import { LOCAL_PREVIEW_DIR } from './src/server/storage.ts';
import { generateRobotsTxt, generateSitemapXml, injectSeoIntoTemplate, resolveSeoForPath } from './src/server/seo.ts';

dotenv.config();

const PORT = Number(process.env['PORT'] || 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

async function startServer() {
  if (isProduction) {
    try {
      assertProductionHmacSecret();
    } catch (err) {
      console.warn(
        '[CONFIG] Aviso de inicialização:',
        err instanceof Error ? err.message : 'CONSENT_IP_HMAC_SECRET ausente.',
        'Novas inscrições na newsletter ficarão bloqueadas até que o segredo seja configurado em produção.',
      );
    }
  }
  const app = express();
  app.set('trust proxy', 1);

  // Resend / Svix Webhook MUST receive raw body BEFORE express.json()
  app.post(
    '/api/webhooks/resend',
    express.raw({ type: 'application/json', limit: '2mb' }),
    async (req: Request, res: Response) => {
      const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '');
      const svixId = String(req.headers['svix-id'] || '');
      const svixTimestamp = String(req.headers['svix-timestamp'] || '');
      const svixSignature = String(req.headers['svix-signature'] || '');

      const verified = verifyResendWebhook(rawBody, {
        id: svixId,
        timestamp: svixTimestamp,
        signature: svixSignature,
      });

      if (!verified.valid || !verified.event) {
        res.status(400).json({ error: verified.error || 'Webhook inválido.' });
        return;
      }

      try {
        // Deduplicate idempotently via unique svix-id
        const inserted = await db
          .insert(webhookEvents)
          .values({
            svixId,
            eventType: verified.event.type,
            payloadJson: rawBody.slice(0, 10_000),
          })
          .onConflictDoNothing({ target: webhookEvents.svixId })
          .returning();

        if (!inserted[0]) {
          res.json({ ok: true, duplicate: true });
          return;
        }

        const data = verified.event.data || {};
        const emailRaw = Array.isArray(data.to) ? String(data.to[0] || '') : String(data.email || '');
        const email = emailRaw.trim().toLowerCase();
        const broadcastId = typeof data.broadcast_id === 'string' ? data.broadcast_id : '';

        if (verified.event.type === 'email.delivered' && broadcastId) {
          await db
            .update(newsletters)
            .set({ deliveredCount: sql`${newsletters.deliveredCount} + 1` })
            .where(eq(newsletters.resendBroadcastId, broadcastId));
        } else if (verified.event.type === 'email.bounced') {
          const bounceInfo = (data.bounce ?? null) as Record<string, unknown> | null;
          const bounceType = String(bounceInfo?.type || '').toLowerCase();
          const isHardBounce = !bounceType || bounceType === 'permanent' || bounceType === 'hard';
          if (email && isHardBounce) {
            await db
              .update(subscribers)
              .set({ status: 'suprimido', suppressedReason: 'hard_bounce', updatedAt: new Date() })
              .where(eq(subscribers.email, email));
          }
          if (broadcastId) {
            await db
              .update(newsletters)
              .set({ bouncedCount: sql`${newsletters.bouncedCount} + 1` })
              .where(eq(newsletters.resendBroadcastId, broadcastId));
          }
        } else if (verified.event.type === 'email.complained') {
          if (email) {
            await db
              .update(subscribers)
              .set({ status: 'suprimido', suppressedReason: 'spam_complaint', updatedAt: new Date() })
              .where(eq(subscribers.email, email));
          }
          if (broadcastId) {
            await db
              .update(newsletters)
              .set({ complainedCount: sql`${newsletters.complainedCount} + 1` })
              .where(eq(newsletters.resendBroadcastId, broadcastId));
          }
        } else if (verified.event.type === 'contact.unsubscribed' && email) {
          await db
            .update(subscribers)
            .set({ status: 'descadastrado', unsubscribedAt: new Date(), updatedAt: new Date() })
            .where(eq(subscribers.email, email));
        }

        res.json({ ok: true });
      } catch (err) {
        console.error('Resend webhook handler error:', err);
        res.status(500).json({ error: 'Erro ao processar evento.' });
      }
    },
  );

  app.use(express.json({ limit: '5mb' }));

  // Internal persistent scheduler endpoint invoked by Google Cloud Scheduler
  app.post('/api/internal/scheduler/run', async (req: Request, res: Response) => {
    const expected = process.env['SCHEDULER_SECRET']?.trim();
    const provided = String(req.headers['x-scheduler-secret'] || '');
    if (!expected || !provided) {
      res.status(401).json({ error: 'Agendador não autorizado.' });
      return;
    }
    const a = Buffer.from(expected);
    const b = Buffer.from(provided);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Segredo do agendador inválido.' });
      return;
    }

    try {
      const origin = `${req.protocol}://${req.get('host')}`;
      const result = await runScheduledJobs(origin);
      res.json(result);
    } catch (err) {
      console.error('Scheduler endpoint failed:', err);
      res.status(500).json({ error: 'Erro ao executar tarefas agendadas.' });
    }
  });

  // Dynamic SEO endpoints
  app.get('/sitemap.xml', async (req: Request, res: Response) => {
    try {
      const xml = await generateSitemapXml(`${req.protocol}://${req.get('host')}`);
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.send(xml);
    } catch (err) {
      console.error('Sitemap error:', err);
      res.status(500).send('Erro ao gerar sitemap.');
    }
  });

  app.get('/robots.txt', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(generateRobotsTxt(`${req.protocol}://${req.get('host')}`));
  });

  // Local-preview uploaded media (explicitly used ONLY while GCS_BUCKET_NAME is unset)
  app.use('/media-preview', express.static(LOCAL_PREVIEW_DIR, { maxAge: '7d' }));

  // API routers
  app.use('/api/public', publicRouter);
  app.use('/api/admin', adminRouter);

  // Automatic HTTP 301 redirects for renamed study slugs
  app.get('/estudos/:slug', async (req: Request, res: Response, next) => {
    try {
      const slug = String(req.params.slug || '').trim();
      const [redirect] = await db
        .select()
        .from(slugRedirects)
        .where(eq(slugRedirects.oldSlug, slug))
        .limit(1);
      if (redirect && redirect.newSlug && redirect.newSlug !== slug) {
        res.redirect(301, `/estudos/${encodeURIComponent(redirect.newSlug)}`);
        return;
      }
      next();
    } catch {
      next();
    }
  });

  // Serve Vite middleware in development or built dist in production, with SSR HTML SEO injection
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.use('*', async (req: Request, res: Response) => {
      try {
        const url = req.originalUrl;
        const templatePath = path.resolve(process.cwd(), 'index.html');
        let template = await fs.readFile(templatePath, 'utf-8');
        template = await vite.transformIndexHtml(url, template);

        try {
          const origin = `${req.protocol}://${req.get('host')}`;
          const pathname = (req.originalUrl || '/').split('?')[0] || '/';
          const seo = await resolveSeoForPath(pathname, origin);
          const settingsRows = await db.select().from(siteSettings);
          const gsc = settingsRows.find((r) => r.key === 'gsc_verification_token')?.valueText || process.env['GSC_VERIFICATION_TOKEN'] || '';
          const ga4 = settingsRows.find((r) => r.key === 'ga4_measurement_id')?.valueText || process.env['GA4_MEASUREMENT_ID'] || '';
          template = injectSeoIntoTemplate(template, seo, gsc, ga4);
        } catch {
          // Serve clean SPA shell if DB isn't reachable on cold start
          template = template.replace('<!--SSR_OUTLET-->', '');
        }

        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(template);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        res.status(500).end('Erro interno ao renderizar página.');
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));

    app.use('*', async (req: Request, res: Response) => {
      try {
        let template = await fs.readFile(path.resolve(distDir, 'index.html'), 'utf-8');
        try {
          const origin = `${req.protocol}://${req.get('host')}`;
          const pathname = (req.originalUrl || '/').split('?')[0] || '/';
          const seo = await resolveSeoForPath(pathname, origin);
          const settingsRows = await db.select().from(siteSettings);
          const gsc = settingsRows.find((r) => r.key === 'gsc_verification_token')?.valueText || process.env['GSC_VERIFICATION_TOKEN'] || '';
          const ga4 = settingsRows.find((r) => r.key === 'ga4_measurement_id')?.valueText || process.env['GA4_MEASUREMENT_ID'] || '';
          template = injectSeoIntoTemplate(template, seo, gsc, ga4);
        } catch {
          template = template.replace('<!--SSR_OUTLET-->', '');
        }
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(template);
      } catch (err) {
        console.error('Production SSR error:', err);
        res.status(500).end('Erro ao carregar aplicação.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Raízes na Palavra running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
