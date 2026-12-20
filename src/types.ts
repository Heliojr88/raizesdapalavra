export interface BibleBook {
  id: number;
  orderIndex: number;
  testament: 'AT' | 'NT';
  name: string;
  abbrev: string;
  slug: string;
  chaptersCount: number;
}

export interface BibleBookPlanItem extends BibleBook {
  studiedChapters: number[];
  chapterLinks: Record<number, { slug: string; title: string; publishDateSp: string }>;
  isCurrentBook: boolean;
}

export interface TagItem {
  id: number;
  name: string;
  slug: string;
}

export interface CategoryItem {
  id: number;
  name: string;
  slug: string;
  description: string;
}

export interface HymnItem {
  title: string;
  artist: string;
  url: string;
  platform: string;
}

export interface StudySummary {
  id: number;
  studyNumber: number | null;
  title: string;
  subtitle: string;
  excerpt: string;
  slug: string;
  authorName: string;
  coverImageUrl: string;
  coverImageAlt: string;
  bookId: number | null;
  book?: BibleBook | null;
  chapters?: number[];
  tags?: TagItem[];
  bibleReference: string;
  readingTimeMinutes: number;
  publishDateSp: string;
  publishedAtUtc?: string | null;
  isDemo: boolean;
  categoryId?: number | null;
}

export interface StudyDetail extends StudySummary {
  ogImageUrl: string;
  wordCount: number;
  contentHtml: string;
  contentJson: string;
  truthOfTheDay: string;
  reflectionImageUrl: string;
  reflectionImageAlt: string;
  hymns: HymnItem[];
  seoTitle: string;
  seoDescription: string;
  status: 'rascunho' | 'agendado' | 'publicado' | 'arquivado';
  scheduledForUtc?: string | null;
  sendNewsletterOnPublish?: boolean;
  newsletterMode?: 'summary' | 'full';
  viewCount?: number;
  deletedAt?: string | null;
}

export interface JourneyProgress {
  publishedStudiesCount: number;
  studiedChaptersCount: number;
  totalBibleChapters: number;
  percentComplete: number;
  currentBookName: string | null;
  currentChapter: number | null;
  currentReference: string | null;
}

export interface SiteSettingsMap {
  site_name?: string;
  site_slogan?: string;
  site_description?: string;
  reference_translation?: string;
  contact_email?: string;
  about_content?: string;
  privacy_content?: string;
  solas_text?: string;
  hero_title?: string;
  hero_subtitle?: string;
  ga4_measurement_id?: string;
  gsc_verification_token?: string;
  [key: string]: string | undefined;
}
