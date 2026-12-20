import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const admins = pgTable('admins', {
  id: serial('id').primaryKey(),
  uid: text('uid').unique(),
  email: text('email').notNull().unique(),
  name: text('name').notNull().default(''),
  role: text('role').notNull().default('owner'), // 'owner' | 'editor'
  active: boolean('active').notNull().default(true),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const adminAuditLogs = pgTable(
  'admin_audit_logs',
  {
    id: serial('id').primaryKey(),
    adminId: integer('admin_id').references(() => admins.id, { onDelete: 'set null' }),
    adminEmail: text('admin_email').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    detailsJson: text('details_json').notNull().default('{}'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('audit_logs_created_idx').on(table.createdAt)],
);

export const bibleBooks = pgTable('bible_books', {
  id: serial('id').primaryKey(),
  orderIndex: integer('order_index').notNull().unique(), // 1..66
  testament: text('testament').notNull(), // 'AT' | 'NT'
  name: text('name').notNull(),
  abbrev: text('abbrev').notNull(),
  slug: text('slug').notNull().unique(),
  chaptersCount: integer('chapters_count').notNull(),
});

export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  description: text('description').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const tags = pgTable('tags', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const studies = pgTable(
  'studies',
  {
    id: serial('id').primaryKey(),
    studyNumber: integer('study_number'),
    title: text('title').notNull(),
    subtitle: text('subtitle').notNull().default(''),
    excerpt: text('excerpt').notNull().default(''),
    slug: text('slug').notNull().unique(),
    authorName: text('author_name').notNull().default('Raízes na Palavra'),
    coverImageUrl: text('cover_image_url').notNull().default(''),
    coverImageAlt: text('cover_image_alt').notNull().default(''),
    ogImageUrl: text('og_image_url').notNull().default(''),
    bookId: integer('book_id').references(() => bibleBooks.id, { onDelete: 'set null' }),
    bibleReference: text('bible_reference').notNull().default(''),
    readingTimeMinutes: integer('reading_time_minutes').notNull().default(5),
    wordCount: integer('word_count').notNull().default(0),
    contentHtml: text('content_html').notNull().default(''),
    contentJson: text('content_json').notNull().default('{}'),
    truthOfTheDay: text('truth_of_the_day').notNull().default(''),
    reflectionImageUrl: text('reflection_image_url').notNull().default(''),
    reflectionImageAlt: text('reflection_image_alt').notNull().default(''),
    hymnsJson: text('hymns_json').notNull().default('[]'),
    seoTitle: text('seo_title').notNull().default(''),
    seoDescription: text('seo_description').notNull().default(''),
    categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('rascunho'), // 'rascunho' | 'agendado' | 'publicado' | 'arquivado'
    isDemo: boolean('is_demo').notNull().default(false),
    viewCount: integer('view_count').notNull().default(0),
    scheduledForUtc: timestamp('scheduled_for_utc', { withTimezone: true }),
    publishedAtUtc: timestamp('published_at_utc', { withTimezone: true }),
    publishDateSp: text('publish_date_sp').notNull().default(''), // YYYY-MM-DD in America/Sao_Paulo
    sendNewsletterOnPublish: boolean('send_newsletter_on_publish').notNull().default(false),
    newsletterMode: text('newsletter_mode').notNull().default('summary'), // 'summary' | 'full'
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdByAdminId: integer('created_by_admin_id').references(() => admins.id, { onDelete: 'set null' }),
    updatedByAdminId: integer('updated_by_admin_id').references(() => admins.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('studies_status_idx').on(table.status),
    index('studies_publish_date_idx').on(table.publishDateSp),
    index('studies_book_idx').on(table.bookId),
    index('studies_deleted_idx').on(table.deletedAt),
  ],
);

export const studyChapters = pgTable(
  'study_chapters',
  {
    id: serial('id').primaryKey(),
    studyId: integer('study_id')
      .notNull()
      .references(() => studies.id, { onDelete: 'cascade' }),
    bookId: integer('book_id')
      .notNull()
      .references(() => bibleBooks.id, { onDelete: 'cascade' }),
    chapterNumber: integer('chapter_number').notNull(),
  },
  (table) => [
    uniqueIndex('study_chapters_unique_idx').on(table.studyId, table.bookId, table.chapterNumber),
    index('study_chapters_book_idx').on(table.bookId, table.chapterNumber),
  ],
);

export const studyTags = pgTable(
  'study_tags',
  {
    id: serial('id').primaryKey(),
    studyId: integer('study_id')
      .notNull()
      .references(() => studies.id, { onDelete: 'cascade' }),
    tagId: integer('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (table) => [uniqueIndex('study_tags_unique_idx').on(table.studyId, table.tagId)],
);

export const studyRevisions = pgTable(
  'study_revisions',
  {
    id: serial('id').primaryKey(),
    studyId: integer('study_id')
      .notNull()
      .references(() => studies.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    subtitle: text('subtitle').notNull().default(''),
    excerpt: text('excerpt').notNull().default(''),
    contentHtml: text('content_html').notNull().default(''),
    contentJson: text('content_json').notNull().default('{}'),
    truthOfTheDay: text('truth_of_the_day').notNull().default(''),
    note: text('note').notNull().default('Salvamento automático'),
    savedByEmail: text('saved_by_email').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('revisions_study_idx').on(table.studyId, table.createdAt)],
);

export const studyTemplates = pgTable('study_templates', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  contentHtml: text('content_html').notNull().default(''),
  contentJson: text('content_json').notNull().default('{}'),
  isDefault: boolean('is_default').notNull().default(false),
  createdByEmail: text('created_by_email').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const slugRedirects = pgTable('slug_redirects', {
  id: serial('id').primaryKey(),
  oldSlug: text('old_slug').notNull().unique(),
  newSlug: text('new_slug').notNull(),
  studyId: integer('study_id').references(() => studies.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const mediaAssets = pgTable('media_assets', {
  id: serial('id').primaryKey(),
  storageProvider: text('storage_provider').notNull().default('local-preview'), // 'gcs' | 'local-preview'
  storageKey: text('storage_key').notNull(),
  url: text('url').notNull(),
  responsiveUrlsJson: text('responsive_urls_json').notNull().default('{}'),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull().default(0),
  width: integer('width').notNull().default(0),
  height: integer('height').notNull().default(0),
  folder: text('folder').notNull().default('artigos'), // 'capas' | 'reflexoes' | 'artigos' | 'galerias'
  altText: text('alt_text').notNull().default(''),
  caption: text('caption').notNull().default(''),
  uploadedByEmail: text('uploaded_by_email').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const subscribers = pgTable(
  'subscribers',
  {
    id: serial('id').primaryKey(),
    email: text('email').notNull().unique(),
    firstName: text('first_name').notNull().default(''),
    status: text('status').notNull().default('pendente'), // 'pendente' | 'ativo' | 'descadastrado' | 'suprimido'
    confirmTokenHash: text('confirm_token_hash'),
    confirmTokenExpiresAt: timestamp('confirm_token_expires_at', { withTimezone: true }),
    confirmSentCount: integer('confirm_sent_count').notNull().default(0),
    confirmLastSentAt: timestamp('confirm_last_sent_at', { withTimezone: true }),
    unsubscribeTokenHash: text('unsubscribe_token_hash'),
    resendContactId: text('resend_contact_id'),
    resendSyncPending: boolean('resend_sync_pending').notNull().default(false),
    suppressedReason: text('suppressed_reason').notNull().default(''),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    unsubscribedAt: timestamp('unsubscribed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('subscribers_status_idx').on(table.status),
    index('subscribers_confirm_hash_idx').on(table.confirmTokenHash),
    index('subscribers_unsub_hash_idx').on(table.unsubscribeTokenHash),
  ],
);

export const consentLogs = pgTable('consent_logs', {
  id: serial('id').primaryKey(),
  subscriberId: integer('subscriber_id')
    .notNull()
    .references(() => subscribers.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  consentTextVersion: text('consent_text_version').notNull().default('v1-lgpd-2026'),
  source: text('source').notNull().default('site'),
  ipHash: text('ip_hash').notNull().default(''),
  consentedAt: timestamp('consented_at', { withTimezone: true }).defaultNow().notNull(),
});

export const newsletters = pgTable(
  'newsletters',
  {
    id: serial('id').primaryKey(),
    studyId: integer('study_id').references(() => studies.id, { onDelete: 'set null' }),
    subject: text('subject').notNull(),
    previewText: text('preview_text').notNull().default(''),
    mode: text('mode').notNull().default('summary'), // 'summary' | 'full'
    htmlSnapshot: text('html_snapshot').notNull().default(''),
    status: text('status').notNull().default('rascunho'), // 'rascunho' | 'agendado' | 'enviando' | 'enviado' | 'falha'
    resendBroadcastId: text('resend_broadcast_id'),
    scheduledForUtc: timestamp('scheduled_for_utc', { withTimezone: true }),
    sendingStartedAt: timestamp('sending_started_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    retryCount: integer('retry_count').notNull().default(0),
    lastError: text('last_error').notNull().default(''),
    deliveredCount: integer('delivered_count').notNull().default(0),
    bouncedCount: integer('bounced_count').notNull().default(0),
    complainedCount: integer('complained_count').notNull().default(0),
    isTest: boolean('is_test').notNull().default(false),
    createdByEmail: text('created_by_email').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('newsletters_study_non_test_unique_idx')
      .on(table.studyId)
      .where(sql`${table.isTest} = false AND ${table.studyId} IS NOT NULL`),
    index('newsletters_status_sched_idx').on(table.status, table.scheduledForUtc),
  ],
);

export const webhookEvents = pgTable('webhook_events', {
  id: serial('id').primaryKey(),
  svixId: text('svix_id').notNull().unique(),
  eventType: text('event_type').notNull(),
  payloadJson: text('payload_json').notNull(),
  processedAt: timestamp('processed_at', { withTimezone: true }).defaultNow().notNull(),
});

export const schedulerRuns = pgTable('scheduler_runs', {
  id: serial('id').primaryKey(),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  status: text('status').notNull().default('executando'), // 'executando' | 'sucesso' | 'parcial' | 'erro'
  publishedStudiesCount: integer('published_studies_count').notNull().default(0),
  sentNewslettersCount: integer('sent_newsletters_count').notNull().default(0),
  errorMessage: text('error_message').notNull().default(''),
  detailsJson: text('details_json').notNull().default('{}'),
});

export const dataRequests = pgTable('data_requests', {
  id: serial('id').primaryKey(),
  email: text('email').notNull(),
  requestType: text('request_type').notNull(), // 'acesso' | 'exclusao' | 'correcao'
  message: text('message').notNull().default(''),
  status: text('status').notNull().default('aberta'), // 'aberta' | 'concluida'
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const resendSyncJobs = pgTable(
  'resend_sync_jobs',
  {
    id: serial('id').primaryKey(),
    subscriberId: integer('subscriber_id').references(() => subscribers.id, { onDelete: 'set null' }),
    email: text('email').notNull(),
    firstName: text('first_name').notNull().default(''),
    operation: text('operation').notNull(), // 'upsert_active' | 'unsubscribe'
    status: text('status').notNull().default('pendente'), // 'pendente' | 'concluido' | 'falha'
    attempts: integer('attempts').notNull().default(0),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true }).defaultNow().notNull(),
    lastError: text('last_error').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('resend_sync_jobs_status_retry_idx').on(table.status, table.nextRetryAt),
    index('resend_sync_jobs_email_idx').on(table.email),
  ],
);

export const siteSettings = pgTable('site_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  valueText: text('value_text').notNull().default(''),
  updatedByEmail: text('updated_by_email').notNull().default(''),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
