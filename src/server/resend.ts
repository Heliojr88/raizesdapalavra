import crypto from 'node:crypto';
import { Resend } from 'resend';
import { escapeHtml, isSafeHttpUrl } from '../lib/sanitize.ts';
import { formatDatePtBr } from '../lib/format.ts';

const EPHEMERAL_IP_SECRET = crypto.randomBytes(32).toString('hex');

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function assertProductionHmacSecret(): string {
  const configured = process.env['CONSENT_IP_HMAC_SECRET']?.trim() || '';
  if (configured.length >= 32) return configured;
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error(
      'CONSENT_IP_HMAC_SECRET é obrigatório em produção e deve ter pelo menos 32 caracteres persistentes.',
    );
  }
  return configured || EPHEMERAL_IP_SECRET;
}

export function hmacIpHash(ip: string): string {
  const secret = assertProductionHmacSecret();
  return crypto.createHmac('sha256', secret).update(ip).digest('hex');
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function getResendStatus() {
  const apiKey = Boolean(process.env['RESEND_API_KEY']?.trim());
  const fromEmail = process.env['RESEND_FROM_EMAIL']?.trim() || '';
  const segmentId = process.env['RESEND_SEGMENT_ID']?.trim() || '';
  const webhookSecret = Boolean(process.env['RESEND_WEBHOOK_SECRET']?.trim());
  return {
    configured: apiKey && Boolean(fromEmail),
    hasApiKey: apiKey,
    hasFromEmail: Boolean(fromEmail),
    fromEmail: fromEmail || null,
    hasSegmentId: Boolean(segmentId),
    segmentId: segmentId || null,
    hasWebhookSecret: webhookSecret,
  };
}

function getResendClient(): Resend | null {
  const key = process.env['RESEND_API_KEY']?.trim();
  if (!key) return null;
  return new Resend(key);
}

export function getBaseAppUrl(reqOrigin?: string): string {
  const envUrl = process.env['APP_URL']?.trim();
  if (envUrl && envUrl !== 'MY_APP_URL') {
    return envUrl.replace(/\/+$/, '');
  }
  return (reqOrigin || 'http://localhost:3000').replace(/\/+$/, '');
}

export interface StudyEmailPayload {
  title: string;
  bibleReference: string;
  publishDateSp: string;
  slug: string;
  coverImageUrl: string;
  excerpt: string;
  contentHtml: string;
  truthOfTheDay: string;
  mode: 'summary' | 'full';
  unsubscribeUrl: string;
  appUrl: string;
}

export function buildStudyEmailHtml(payload: StudyEmailPayload): string {
  const studyUrl = `${payload.appUrl}/estudos/${encodeURIComponent(payload.slug)}`;
  const absoluteCover = payload.coverImageUrl
    ? payload.coverImageUrl.startsWith('http')
      ? payload.coverImageUrl
      : `${payload.appUrl}${payload.coverImageUrl}`
    : '';
  const dateLabel = formatDatePtBr(payload.publishDateSp);
  const bodyContent =
    payload.mode === 'full'
      ? `<div style="font-family: Georgia, 'Lora', serif; font-size: 16px; line-height: 1.75; color: #252822;">${payload.contentHtml}</div>`
      : `<p style="font-family: Georgia, 'Lora', serif; font-size: 17px; line-height: 1.75; color: #252822; margin: 0 0 24px 0;">${escapeHtml(payload.excerpt)}</p>`;

  const safeCover = absoluteCover && isSafeHttpUrl(absoluteCover)
    ? `<img src="${escapeHtml(absoluteCover)}" alt="${escapeHtml(payload.title)}" style="width: 100%; max-height: 320px; object-fit: cover; border-radius: 6px; margin-bottom: 24px; display: block;" />`
    : '';

  const truthBlock = payload.truthOfTheDay
    ? `<div style="background-color: #F3EEE2; border: 1px solid #E2DAC8; border-radius: 6px; padding: 20px 24px; margin: 28px 0;">
        <p style="font-family: Arial, sans-serif; font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: #776747; margin: 0 0 8px 0;">Verdade para carregar hoje</p>
        <p style="font-family: Georgia, serif; font-style: italic; font-size: 17px; line-height: 1.65; color: #293D31; margin: 0;">${escapeHtml(payload.truthOfTheDay)}</p>
      </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(payload.title)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #FAF7F0; color: #252822;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #FAF7F0; padding: 24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #FFFFFF; border: 1px solid #E6E0D3; border-radius: 8px; overflow: hidden;">
          <tr>
            <td style="background-color: #293D31; padding: 28px 32px; text-align: center;">
              <p style="font-family: Georgia, serif; font-size: 26px; font-weight: 600; color: #FAF7F0; margin: 0; letter-spacing: 0.02em;">Raízes na Palavra</p>
              <p style="font-family: Arial, sans-serif; font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: #B49A65; margin: 8px 0 0 0;">Conhecendo as Escrituras · Vivendo o Evangelho</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px;">
              <p style="font-family: Arial, sans-serif; font-size: 12px; color: #776747; margin: 0 0 10px 0;">${escapeHtml(dateLabel)}${payload.bibleReference ? ` · ${escapeHtml(payload.bibleReference)}` : ''}</p>
              <h1 style="font-family: Georgia, serif; font-size: 30px; line-height: 1.2; font-weight: 600; color: #293D31; margin: 0 0 24px 0;">${escapeHtml(payload.title)}</h1>
              ${safeCover}
              ${bodyContent}
              ${truthBlock}
              <div style="text-align: center; margin: 32px 0 8px 0;">
                <a href="${escapeHtml(studyUrl)}" style="display: inline-block; background-color: #293D31; color: #FAF7F0; font-family: Arial, sans-serif; font-size: 14px; font-weight: 600; text-decoration: none; padding: 14px 28px; border-radius: 6px;">Ler estudo completo no site</a>
              </div>
            </td>
          </tr>
          <tr>
            <td style="background-color: #FAF7F0; border-top: 1px solid #E6E0D3; padding: 24px 32px; text-align: center;">
              <p style="font-family: Georgia, serif; font-size: 12px; color: #65765D; margin: 0 0 12px 0;">Sola Scriptura • Sola Fide • Sola Gratia • Solus Christus • Soli Deo Gloria</p>
              <p style="font-family: Arial, sans-serif; font-size: 12px; color: #776747; margin: 0;">Você recebeu este estudo porque confirmou sua inscrição gratuita em Raízes na Palavra. <a href="${escapeHtml(payload.unsubscribeUrl)}" style="color: #293D31; text-decoration: underline;">Cancelar assinatura</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function sendDoubleOptInEmail(
  toEmail: string,
  firstName: string,
  confirmUrl: string,
): Promise<{ sent: boolean; pendingConfig: boolean; error?: string }> {
  const resend = getResendClient();
  const from = process.env['RESEND_FROM_EMAIL']?.trim();
  if (!resend || !from) {
    return { sent: false, pendingConfig: true, error: 'Resend não configurado no servidor.' };
  }

  const greeting = firstName ? `Olá, ${escapeHtml(firstName)}!` : 'Olá!';
  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<body style="margin:0;padding:24px 12px;background:#FAF7F0;color:#252822;font-family:Georgia,serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E6E0D3;border-radius:8px;overflow:hidden;">
    <tr>
      <td style="background:#293D31;padding:24px;text-align:center;">
        <p style="font-size:24px;color:#FAF7F0;margin:0;font-weight:600;">Raízes na Palavra</p>
      </td>
    </tr>
    <tr>
      <td style="padding:32px;">
        <h1 style="font-size:24px;color:#293D31;margin:0 0 16px 0;">Confirme sua assinatura gratuita</h1>
        <p style="font-size:16px;line-height:1.7;margin:0 0 24px 0;">${greeting} Para começar a receber nossos estudos bíblicos diários de domingo a domingo, confirme seu endereço de e-mail clicando no botão abaixo:</p>
        <p style="text-align:center;margin:28px 0;">
          <a href="${escapeHtml(confirmUrl)}" style="display:inline-block;background:#293D31;color:#FAF7F0;font-family:Arial,sans-serif;font-size:14px;font-weight:600;text-decoration:none;padding:14px 28px;border-radius:6px;">Confirmar minha assinatura</a>
        </p>
        <p style="font-family:Arial,sans-serif;font-size:12px;color:#776747;line-height:1.6;margin:24px 0 0 0;">Se você não solicitou esta inscrição, basta desconsiderar esta mensagem. Nenhum e-mail adicional será enviado.</p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const result = await resend.emails.send({
    from,
    to: [toEmail],
    replyTo: process.env['RESEND_REPLY_TO']?.trim() || undefined,
    subject: 'Confirme sua inscrição — Raízes na Palavra',
    html,
  });

  if (result.error) {
    return { sent: false, pendingConfig: false, error: result.error.message };
  }
  return { sent: true, pendingConfig: false };
}

export async function sendTestNewsletterEmail(
  toEmail: string,
  subject: string,
  html: string,
): Promise<{ sent: boolean; pendingConfig: boolean; error?: string }> {
  const resend = getResendClient();
  const from = process.env['RESEND_FROM_EMAIL']?.trim();
  if (!resend || !from) {
    return { sent: false, pendingConfig: true, error: 'Configure RESEND_API_KEY e RESEND_FROM_EMAIL no servidor.' };
  }

  const result = await resend.emails.send({
    from,
    to: [toEmail],
    replyTo: process.env['RESEND_REPLY_TO']?.trim() || undefined,
    subject: `[TESTE] ${subject}`,
    html,
  });

  if (result.error) {
    return { sent: false, pendingConfig: false, error: result.error.message };
  }
  return { sent: true, pendingConfig: false };
}

export async function syncContactToResend(
  email: string,
  firstName: string,
  unsubscribed: boolean,
): Promise<{ contactId: string | null; pendingConfig: boolean; error?: string }> {
  const resend = getResendClient();
  const segmentId = process.env['RESEND_SEGMENT_ID']?.trim();
  if (!resend) {
    return { contactId: null, pendingConfig: true };
  }

  try {
    // Support current Resend Contacts + Segments API (falling back safely if segment not set)
    const createResponse = await resend.contacts.create(
      segmentId
        ? {
            email,
            firstName: firstName || undefined,
            unsubscribed,
            segments: [{ id: segmentId }],
          }
        : {
            email,
            firstName: firstName || undefined,
            unsubscribed,
          },
    );

    if (createResponse.error) {
      // Attempt update if contact already exists
      const updated = await resend.contacts.update({
        email,
        firstName: firstName || undefined,
        unsubscribed,
      });
      if (updated.error) {
        return { contactId: null, pendingConfig: false, error: updated.error.message };
      }
      return { contactId: updated.data?.id ?? null, pendingConfig: false };
    }
    return { contactId: createResponse.data?.id ?? null, pendingConfig: false };
  } catch (err) {
    console.error('Resend contact sync failed:', err);
    return { contactId: null, pendingConfig: false, error: 'Falha ao sincronizar contato no Resend.' };
  }
}

export async function dispatchResendBroadcast(params: {
  name: string;
  subject: string;
  previewText: string;
  html: string;
}): Promise<{ broadcastId: string | null; pendingConfig: boolean; error?: string }> {
  const resend = getResendClient();
  const from = process.env['RESEND_FROM_EMAIL']?.trim();
  const segmentId = process.env['RESEND_SEGMENT_ID']?.trim();

  if (!resend || !from || !segmentId) {
    return {
      broadcastId: null,
      pendingConfig: true,
      error: 'Configure RESEND_API_KEY, RESEND_FROM_EMAIL e RESEND_SEGMENT_ID para enviar Broadcasts.',
    };
  }

  try {
    const replyTo = process.env['RESEND_REPLY_TO']?.trim();
    const created = await resend.broadcasts.create({
      name: params.name,
      segmentId,
      from,
      subject: params.subject,
      previewText: params.previewText || undefined,
      replyTo: replyTo || undefined,
      html: params.html,
    });

    if (created.error || !created.data?.id) {
      return {
        broadcastId: null,
        pendingConfig: false,
        error: created.error?.message || 'Não foi possível criar o broadcast no Resend.',
      };
    }

    const broadcastId = created.data.id;
    const sent = await resend.broadcasts.send(broadcastId);
    if (sent.error) {
      return {
        broadcastId,
        pendingConfig: false,
        error: sent.error.message || 'Broadcast criado, mas falhou ao iniciar envio.',
      };
    }

    return { broadcastId, pendingConfig: false };
  } catch (err) {
    console.error('Resend broadcast error:', err);
    return {
      broadcastId: null,
      pendingConfig: false,
      error: err instanceof Error ? err.message : 'Erro ao disparar broadcast no Resend.',
    };
  }
}

export async function reconcileBroadcastStatus(params: {
  broadcastId?: string | null;
  expectedName: string;
}): Promise<{ state: 'sent' | 'queued' | 'not_found' | 'unknown'; broadcastId: string | null; error?: string }> {
  const resend = getResendClient();
  if (!resend) {
    return { state: 'unknown', broadcastId: params.broadcastId ?? null, error: 'Resend não configurado.' };
  }

  try {
    if (params.broadcastId) {
      const detail = await resend.broadcasts.get(params.broadcastId);
      if (detail.data) {
        const status = String(detail.data.status || '').toLowerCase();
        if (status === 'sent') return { state: 'sent', broadcastId: detail.data.id };
        if (status === 'queued' || status === 'scheduled') return { state: 'queued', broadcastId: detail.data.id };
        return { state: 'not_found', broadcastId: detail.data.id };
      }
    }

    const listRes = await resend.broadcasts.list();
    if (listRes.error || !listRes.data) {
      return { state: 'unknown', broadcastId: params.broadcastId ?? null, error: listRes.error?.message };
    }
    const items = (Array.isArray(listRes.data) ? listRes.data : (listRes.data as { data?: Array<{ id?: string; name?: string; status?: string }> }).data) || [];
    const match = items.find((b) => b.name === params.expectedName);
    if (!match || !match.id) {
      return { state: 'not_found', broadcastId: null };
    }
    const status = String(match.status || '').toLowerCase();
    if (status === 'sent') return { state: 'sent', broadcastId: match.id };
    if (status === 'queued' || status === 'scheduled') return { state: 'queued', broadcastId: match.id };
    return { state: 'not_found', broadcastId: match.id };
  } catch (err) {
    return {
      state: 'unknown',
      broadcastId: params.broadcastId ?? null,
      error: err instanceof Error ? err.message : 'Falha ao reconciliar com o Resend.',
    };
  }
}

export function verifyResendWebhook(
  rawBody: string,
  headers: { id?: string; timestamp?: string; signature?: string },
): { valid: boolean; event?: { type: string; data: Record<string, unknown> }; error?: string } {
  const secret = process.env['RESEND_WEBHOOK_SECRET']?.trim();
  if (!secret) {
    return { valid: false, error: 'RESEND_WEBHOOK_SECRET não configurado.' };
  }
  if (!headers.id || !headers.timestamp || !headers.signature) {
    return { valid: false, error: 'Cabeçalhos Svix ausentes.' };
  }
  const resend = getResendClient() || new Resend('re_verify_only');
  try {
    const event = resend.webhooks.verify({
      payload: rawBody,
      headers: {
        id: headers.id,
        timestamp: headers.timestamp,
        signature: headers.signature,
      },
      webhookSecret: secret,
    });
    return { valid: true, event: event as unknown as { type: string; data: Record<string, unknown> } };
  } catch (err) {
    return { valid: false, error: err instanceof Error ? err.message : 'Assinatura inválida.' };
  }
}
