import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookMarked,
  CalendarClock,
  Copy,
  Download,
  Eye,
  FileText,
  History,
  Loader2,
  Mail,
  Monitor,
  Plus,
  RotateCcw,
  Save,
  Send,
  Smartphone,
  Tablet,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { RichTextEditor } from './RichTextEditor.tsx';
import { authFetch } from '../../lib/firebase.ts';
import {
  containsBase64Image,
  uploadImageWithProgress,
  validateAndOptimizeImageFile,
} from '../../lib/imageUpload.ts';
import { sanitizePreviewHtml } from '../../lib/sanitizeClient.ts';
import {
  estimateReadingTimeMinutes,
  formatBibleChaptersLabel,
  formatDateTimePtBr,
  formatUtcToSaoPauloInput,
  getTodaySaoPaulo,
  slugify,
} from '../../lib/format.ts';
import type { BibleBook, CategoryItem, HymnItem } from '../../types.ts';

interface StudyTemplateRow {
  id: number;
  name: string;
  description: string;
  contentHtml: string;
  isDefault: boolean;
}

interface RevisionRow {
  id: number;
  title: string;
  note: string;
  savedByEmail: string;
  createdAt: string;
}

interface StudyEditorProps {
  studyId: number | null;
  onBack: () => void;
  onSaved: (id: number) => void;
  onNotify: (msg: string) => void;
}

export function StudyEditor({ studyId, onBack, onSaved, onNotify }: StudyEditorProps) {
  const [books, setBooks] = useState<BibleBook[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [templates, setTemplates] = useState<StudyTemplateRow[]>([]);
  const [showTemplateChooser, setShowTemplateChooser] = useState(!studyId);
  const [loading, setLoading] = useState(Boolean(studyId));
  const [saving, setSaving] = useState(false);
  const [inlineUploading, setInlineUploading] = useState(false);
  const [distractionFree, setDistractionFree] = useState(false);
  const [currentId, setCurrentId] = useState<number | null>(studyId);

  // Fields
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [authorName, setAuthorName] = useState('Raízes na Palavra');
  const [studyNumber, setStudyNumber] = useState<string>('');
  const [bookId, setBookId] = useState<string>('');
  const [chaptersText, setChaptersText] = useState('');
  const [bibleReference, setBibleReference] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [tagsText, setTagsText] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [coverImageAlt, setCoverImageAlt] = useState('');
  const [ogImageUrl, setOgImageUrl] = useState('');
  const [reflectionImageUrl, setReflectionImageUrl] = useState('');
  const [reflectionImageAlt, setReflectionImageAlt] = useState('');
  const [truthOfTheDay, setTruthOfTheDay] = useState('');
  const [seoTitle, setSeoTitle] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [readingTimeManual, setReadingTimeManual] = useState<string>('');
  const [wordCount, setWordCount] = useState(0);
  const [publishDateSp, setPublishDateSp] = useState(getTodaySaoPaulo());
  const [scheduledForSp, setScheduledForSp] = useState(`${getTodaySaoPaulo()}T06:00`);
  const [status, setStatus] = useState<'rascunho' | 'agendado' | 'publicado' | 'arquivado'>('rascunho');
  const [wasPublished, setWasPublished] = useState(false);
  const [isDemo, setIsDemo] = useState(false);
  const [newsletterMode, setNewsletterMode] = useState<'summary' | 'full'>('summary');
  const [sendNewsletterOnPublish, setSendNewsletterOnPublish] = useState(false);
  const [hymns, setHymns] = useState<HymnItem[]>([]);

  const [initialHtml, setInitialHtml] = useState('');
  const contentHtmlRef = useRef('');
  const contentJsonRef = useRef('{}');

  // Side modals
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'tablet' | 'mobile' | 'email'>('desktop');
  const [emailPreviewHtml, setEmailPreviewHtml] = useState('');
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [revisions, setRevisions] = useState<RevisionRow[]>([]);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [newTemplateDesc, setNewTemplateDesc] = useState('');
  const [autosaveStatus, setAutosaveStatus] = useState('');
  const [storageStatus, setStorageStatus] = useState<{ configured: boolean; productionLocalUploadBlocked: boolean }>({
    configured: false,
    productionLocalUploadBlocked: false,
  });
  const coverInputRef = useRef<HTMLInputElement>(null);
  const reflInputRef = useRef<HTMLInputElement>(null);
  const savingRef = useRef(false);
  const inlineUploadingRef = useRef(false);
  const statusRef = useRef<'rascunho' | 'agendado' | 'publicado' | 'arquivado'>('rascunho');

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    inlineUploadingRef.current = inlineUploading;
  }, [inlineUploading]);

  const handleInlineUploadingChange = (uploading: boolean) => {
    inlineUploadingRef.current = uploading;
    setInlineUploading(uploading);
  };

  useEffect(() => {
    Promise.all([
      fetch('/api/public/books').then((r) => (r.ok ? r.json() : null)) as Promise<{ books?: BibleBook[]; categories?: CategoryItem[] } | null>,
      authFetch('/api/admin/templates').then((r) => (r.ok ? r.json() : null)) as Promise<{ templates?: StudyTemplateRow[] } | null>,
      authFetch('/api/admin/media').then((r) => (r.ok ? r.json() : null)) as Promise<{ storageStatus?: { configured?: boolean; productionLocalUploadBlocked?: boolean } } | null>,
    ])
      .then(([bData, tData, mData]) => {
        setBooks(bData?.books || []);
        setCategories(bData?.categories || []);
        setTemplates(tData?.templates || []);
        if (mData?.storageStatus) {
          setStorageStatus({
            configured: Boolean(mData.storageStatus.configured),
            productionLocalUploadBlocked: Boolean(mData.storageStatus.productionLocalUploadBlocked),
          });
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!studyId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    authFetch(`/api/admin/studies/${studyId}`)
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error || 'Erro ao carregar estudo.');
        return json;
      })
      .then(({ study }) => {
        if (!study) return;
        setCurrentId(study.id);
        setTitle(study.title || '');
        setSubtitle(study.subtitle || '');
        setExcerpt(study.excerpt || '');
        setSlug(study.slug || '');
        setSlugTouched(true);
        setAuthorName(study.authorName || 'Raízes na Palavra');
        setStudyNumber(study.studyNumber ? String(study.studyNumber) : '');
        setBookId(study.bookId ? String(study.bookId) : '');
        setChaptersText((study.chapters || []).join(', '));
        setBibleReference(study.bibleReference || '');
        setCategoryId(study.categoryId ? String(study.categoryId) : '');
        setTagsText((study.tagNames || []).join(', '));
        setCoverImageUrl(study.coverImageUrl || '');
        setCoverImageAlt(study.coverImageAlt || '');
        setOgImageUrl(study.ogImageUrl || '');
        setReflectionImageUrl(study.reflectionImageUrl || '');
        setReflectionImageAlt(study.reflectionImageAlt || '');
        setTruthOfTheDay(study.truthOfTheDay || '');
        setSeoTitle(study.seoTitle || '');
        setSeoDescription(study.seoDescription || '');
        setReadingTimeManual(study.readingTimeMinutes ? String(study.readingTimeMinutes) : '');
        setWordCount(study.wordCount || 0);
        setPublishDateSp(study.publishDateSp || getTodaySaoPaulo());
        setScheduledForSp(study.scheduledForUtc ? formatUtcToSaoPauloInput(study.scheduledForUtc) : `${getTodaySaoPaulo()}T06:00`);
        setStatus(study.status || 'rascunho');
        statusRef.current = study.status || 'rascunho';
        setWasPublished(study.status === 'publicado');
        setIsDemo(Boolean(study.isDemo));
        setNewsletterMode(study.newsletterMode === 'full' ? 'full' : 'summary');
        setSendNewsletterOnPublish(Boolean(study.sendNewsletterOnPublish));
        setHymns(study.hymns || []);
        setInitialHtml(study.contentHtml || '');
        contentHtmlRef.current = study.contentHtml || '';
        contentJsonRef.current = study.contentJson || '{}';
      })
      .catch((err) => {
        onNotify(err instanceof Error ? err.message : 'Não foi possível carregar o estudo.');
      })
      .finally(() => setLoading(false));
  }, [studyId]);

  // Auto-generate slug when not manually edited
  useEffect(() => {
    if (!slugTouched && title) {
      setSlug(slugify(`${bibleReference ? `${bibleReference} ` : ''}${title}`));
    }
  }, [title, bibleReference, slugTouched]);

  // Auto-update bible reference label when picking book + chapters
  const handleBookOrChaptersChange = (newBookId: string, newChapText: string) => {
    setBookId(newBookId);
    setChaptersText(newChapText);
    const bk = books.find((b) => String(b.id) === newBookId);
    const nums = newChapText
      .split(/[,\s;]+/)
      .map((n) => parseInt(n, 10))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 150);
    if (bk && nums.length > 0) {
      setBibleReference(formatBibleChaptersLabel(bk.name, nums));
    }
  };

  const buildPayload = (
    targetStatus: 'rascunho' | 'agendado' | 'publicado' | 'arquivado',
    options?: { triggerNewsletterNow?: boolean; note?: string },
  ) => {
    const parsedChapters = chaptersText
      .split(/[,\s;]+/)
      .map((n) => parseInt(n, 10))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 150);

    return {
      studyNumber: studyNumber ? parseInt(studyNumber, 10) : null,
      title: title.trim() || 'Sem título',
      subtitle: subtitle.trim(),
      excerpt: excerpt.trim(),
      slug: slug.trim(),
      authorName: authorName.trim() || 'Raízes na Palavra',
      coverImageUrl: coverImageUrl.trim(),
      coverImageAlt: coverImageAlt.trim(),
      ogImageUrl: ogImageUrl.trim() || coverImageUrl.trim(),
      bookId: bookId ? parseInt(bookId, 10) : null,
      chapters: parsedChapters,
      bibleReference: bibleReference.trim(),
      readingTimeMinutes: readingTimeManual ? parseInt(readingTimeManual, 10) : undefined,
      contentHtml: contentHtmlRef.current,
      contentJson: contentJsonRef.current,
      truthOfTheDay: truthOfTheDay.trim(),
      reflectionImageUrl: reflectionImageUrl.trim(),
      reflectionImageAlt: reflectionImageAlt.trim(),
      hymns: hymns.filter((h) => h.title.trim() && h.url.trim()),
      seoTitle: seoTitle.trim(),
      seoDescription: seoDescription.trim(),
      categoryId: categoryId ? parseInt(categoryId, 10) : null,
      tagNames: tagsText.split(',').map((t) => t.trim()).filter(Boolean),
      status: targetStatus,
      scheduledForSp: targetStatus === 'agendado' ? scheduledForSp : null,
      publishDateSp,
      sendNewsletterOnPublish,
      newsletterMode,
      saveRevisionNote: options?.note,
      triggerNewsletterNow: Boolean(options?.triggerNewsletterNow),
    };
  };

  const persist = async (
    targetStatus: 'rascunho' | 'agendado' | 'publicado' | 'arquivado',
    options?: { triggerNewsletterNow?: boolean; note?: string; silent?: boolean },
  ) => {
    if (options?.silent && (savingRef.current || inlineUploadingRef.current || statusRef.current !== 'rascunho')) {
      return;
    }
    if (inlineUploadingRef.current) {
      if (!options?.silent) onNotify('Aguarde a conclusão do envio das imagens antes de salvar.');
      return;
    }
    if (
      containsBase64Image(contentHtmlRef.current) ||
      containsBase64Image(contentJsonRef.current) ||
      containsBase64Image(coverImageUrl) ||
      containsBase64Image(reflectionImageUrl) ||
      containsBase64Image(ogImageUrl)
    ) {
      if (!options?.silent) {
        onNotify('Não é permitido salvar imagens em Base64 (data:image/...). Remova ou aguarde o envio automático para o armazenamento.');
      }
      return;
    }
    if (!title.trim()) {
      if (!options?.silent) onNotify('Informe o título do estudo antes de salvar.');
      return;
    }
    if (targetStatus === 'agendado' && !scheduledForSp.trim()) {
      onNotify('Informe a data e hora (horário de Brasília) para agendar a publicação.');
      return;
    }
    savingRef.current = true;
    if (!options?.silent) setSaving(true);
    try {
      const payload = buildPayload(targetStatus, options);
      const url = currentId ? `/api/admin/studies/${currentId}` : '/api/admin/studies';
      const method = currentId ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Falha ao salvar estudo.');

      setCurrentId(json.study.id);
      setSlug(json.study.slug);
      setStatus(json.study.status);
      statusRef.current = json.study.status;
      if (json.study.status === 'publicado') setWasPublished(true);
      onSaved(json.study.id);

      if (options?.silent) {
        setAutosaveStatus(`Salvo às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`);
        return;
      }

      let msg =
        targetStatus === 'publicado'
          ? wasPublished
            ? 'Estudo atualizado no site (nenhuma newsletter reenviada).'
            : 'Estudo publicado com sucesso no site.'
          : targetStatus === 'agendado'
            ? 'Publicação agendada (fuso America/Sao_Paulo).'
            : 'Rascunho salvo com sucesso.';

      if (options?.triggerNewsletterNow && json.newsletterResult) {
        if (json.newsletterResult.ok) msg += ' Newsletter disparada!';
        else if (json.newsletterResult.pendingConfig) msg += ' Newsletter pendente: configure as chaves do Resend.';
        else if (json.newsletterResult.duplicate) msg += ' Newsletter não reenviada (já enviada anteriormente).';
        else msg += ` Aviso newsletter: ${json.newsletterResult.error}`;
      }
      onNotify(msg);
    } catch (err) {
      if (!options?.silent) onNotify(err instanceof Error ? err.message : 'Erro ao salvar.');
    } finally {
      savingRef.current = false;
      if (!options?.silent) setSaving(false);
    }
  };

  const persistRef = useRef(persist);
  useEffect(() => {
    persistRef.current = persist;
  });

  // Light autosave every 30s for existing drafts only (guarded by savingRef, inlineUploadingRef & statusRef)
  useEffect(() => {
    if (!currentId || status !== 'rascunho') return;
    const timer = setInterval(() => {
      if (!savingRef.current && !inlineUploadingRef.current && statusRef.current === 'rascunho' && title.trim()) {
        persistRef.current('rascunho', { note: 'Salvamento automático', silent: true });
      }
    }, 30_000);
    return () => clearInterval(timer);
  }, [currentId, status, title]);

  const handleImageUpload = async (file: File, target: 'cover' | 'reflection') => {
    try {
      const optimized = await validateAndOptimizeImageFile(file);
      const data = await uploadImageWithProgress(optimized, {
        folder: target === 'cover' ? 'capas' : 'reflexoes',
        altText: target === 'cover' ? coverImageAlt || title : reflectionImageAlt || 'Reflexão diária',
      });
      if (target === 'cover') {
        setCoverImageUrl(data.asset.url);
        if (!ogImageUrl) setOgImageUrl(data.asset.url);
      } else {
        setReflectionImageUrl(data.asset.url);
      }
      const isGif = data.asset.mimeType === 'image/gif';
      if (data.pendingGcs) {
        onNotify(isGif ? 'GIF animado salvo (preview local — configure GCS em produção).' : 'Imagem otimizada em WebP (preview local — configure GCS em produção).');
      } else {
        onNotify(isGif ? 'GIF animado salvo no Google Cloud Storage.' : 'Imagem salva em WebP no Google Cloud Storage.');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Falha no envio da imagem.');
    }
  };

  const openRevisions = async () => {
    if (!currentId) {
      onNotify('Salve o rascunho primeiro para acompanhar revisões.');
      return;
    }
    const res = await authFetch(`/api/admin/studies/${currentId}/revisions`);
    const json = await res.json();
    if (!res.ok) {
      onNotify(json.error || 'Erro ao carregar revisões.');
      return;
    }
    setRevisions(json.revisions || []);
    setRevisionsOpen(true);
  };

  const restoreRevision = async (revId: number) => {
    if (!currentId) return;
    const res = await authFetch(`/api/admin/studies/${currentId}/revisions/${revId}/restore`, { method: 'POST' });
    const json = await res.json();
    if (!res.ok) {
      onNotify(json.error || 'Falha ao restaurar revisão.');
      return;
    }
    setTitle(json.study.title);
    setSubtitle(json.study.subtitle || '');
    setExcerpt(json.study.excerpt || '');
    setInitialHtml(json.study.contentHtml || '');
    contentHtmlRef.current = json.study.contentHtml || '';
    setRevisionsOpen(false);
    onNotify('Revisão restaurada com sucesso.');
  };

  const handleSaveAsTemplate = async () => {
    if (!newTemplateName.trim()) {
      onNotify('Informe um nome para o modelo.');
      return;
    }
    if (inlineUploadingRef.current) {
      onNotify('Aguarde a conclusão do envio das imagens antes de salvar o modelo.');
      return;
    }
    if (containsBase64Image(contentHtmlRef.current) || containsBase64Image(contentJsonRef.current)) {
      onNotify('Não é permitido salvar imagens em Base64 (data:image/...) no modelo. Remova ou aguarde o envio automático.');
      return;
    }
    const res = await authFetch('/api/admin/templates', {
      method: 'POST',
      body: JSON.stringify({
        name: newTemplateName.trim(),
        description: newTemplateDesc.trim(),
        contentHtml: contentHtmlRef.current || '<p></p>',
        contentJson: contentJsonRef.current,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      onNotify(json.error || 'Erro ao salvar modelo.');
      return;
    }
    setTemplates((prev) => [...prev, json.template]);
    setSaveTemplateOpen(false);
    setNewTemplateName('');
    setNewTemplateDesc('');
    onNotify('Novo modelo editorial salvo para uso futuro.');
  };

  const handleDuplicate = async () => {
    if (!currentId) return;
    const res = await authFetch(`/api/admin/studies/${currentId}/duplicate`, { method: 'POST' });
    const json = await res.json();
    if (res.ok && json.study) {
      onNotify('Estudo duplicado como novo rascunho.');
      onSaved(json.study.id);
    } else {
      onNotify(json.error || 'Não foi possível duplicar o estudo.');
    }
  };

  const handleExport = async (fmt: 'md' | 'json') => {
    if (!currentId) return;
    const res = await authFetch(`/api/admin/studies/${currentId}/export/${fmt}`);
    if (!res.ok) {
      onNotify('Erro ao exportar arquivo.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug || 'estudo'}.${fmt}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openEmailPreview = async () => {
    setPreviewDevice('email');
    if (currentId) {
      const res = await authFetch('/api/admin/newsletters/preview', {
        method: 'POST',
        body: JSON.stringify({ studyId: currentId, mode: newsletterMode }),
      });
      if (res.ok) {
        const json = await res.json();
        setEmailPreviewHtml(json.html);
        return;
      }
    }
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    setEmailPreviewHtml(`<div style="font-family:Georgia,serif;padding:24px;"><h2>${esc(title)}</h2><p>${esc(excerpt)}</p><p><em>Salve o rascunho para visualizar o template de e-mail completo.</em></p></div>`);
  };

  // Initial choice modal for New Study: Blank vs Optional Editorial Template
  if (showTemplateChooser) {
    return (
      <div className="max-w-3xl mx-auto py-8">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs text-[#65765D] mb-6 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Voltar
        </button>
        <h1 className="font-display text-4xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
          Criar novo estudo bíblico
        </h1>
        <p className="mt-2 font-reading text-sm text-[#65765D] dark:text-[#C4BCA8] mb-8">
          Você tem total liberdade editorial: comece em branco ou utilize um modelo opcional de produtividade.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => {
              setInitialHtml('');
              contentHtmlRef.current = '';
              setShowTemplateChooser(false);
            }}
            className="text-left p-6 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C] hover:border-[#B49A65] transition-colors cursor-pointer"
          >
            <FileText className="w-6 h-6 text-[#293D31] dark:text-[#C9B282] mb-3" />
            <h2 className="font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
              Começar em branco
            </h2>
            <p className="mt-1.5 text-xs text-[#65765D] dark:text-[#B9B09A] leading-relaxed">
              Página livre para escrever, formatar e inserir blocos conforme desejar.
            </p>
          </button>

          {templates.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => {
                setInitialHtml(tpl.contentHtml);
                contentHtmlRef.current = tpl.contentHtml;
                setShowTemplateChooser(false);
              }}
              className="text-left p-6 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C] hover:border-[#B49A65] transition-colors cursor-pointer"
            >
              <BookMarked className="w-6 h-6 text-[#B49A65] mb-3" />
              <h2 className="font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
                {tpl.name}
              </h2>
              <p className="mt-1.5 text-xs text-[#65765D] dark:text-[#B9B09A] leading-relaxed">
                {tpl.description || 'Modelo reutilizável salvo para acelerar sua publicação diária.'}
              </p>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="py-20 text-center">
        <Loader2 className="w-6 h-6 mx-auto animate-spin text-[#293D31] dark:text-[#C9B282]" />
      </div>
    );
  }

  const autoReadingMinutes = estimateReadingTimeMinutes(wordCount);

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E5DEC9] dark:border-[#242F28]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#65765D] hover:text-[#293D31] dark:text-[#C9B282] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Estudos
          </button>
          <span className="text-xs text-[#776747] tabular-nums">
            {status === 'publicado' ? 'Publicado' : status === 'agendado' ? 'Agendado' : status === 'arquivado' ? 'Arquivado' : 'Rascunho'}
            {isDemo ? ' · Exemplo demonstrativo' : ''}
            {autosaveStatus ? ` · ${autosaveStatus}` : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentId && (
            <>
              <button
                type="button"
                onClick={openRevisions}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-[#DFD7C4] dark:border-[#2C3730] cursor-pointer"
                title="Histórico de revisões"
              >
                <History className="w-3.5 h-3.5" />
                Revisões
              </button>
              <button
                type="button"
                onClick={handleDuplicate}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-[#DFD7C4] dark:border-[#2C3730] cursor-pointer"
                title="Duplicar artigo"
              >
                <Copy className="w-3.5 h-3.5" />
                Duplicar
              </button>
              <button
                type="button"
                onClick={() => handleExport('md')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-[#DFD7C4] dark:border-[#2C3730] cursor-pointer"
                title="Exportar Markdown"
              >
                <Download className="w-3.5 h-3.5" />
                .md
              </button>
              <button
                type="button"
                onClick={() => handleExport('json')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-[#DFD7C4] dark:border-[#2C3730] cursor-pointer"
                title="Exportar JSON"
              >
                <Download className="w-3.5 h-3.5" />
                .json
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setSaveTemplateOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-[#DFD7C4] dark:border-[#2C3730] cursor-pointer"
          >
            <BookMarked className="w-3.5 h-3.5" />
            Salvar modelo
          </button>
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-[#DFD7C4] dark:border-[#2C3730] cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            Visualizar
          </button>
          <button
            type="button"
            disabled={saving || inlineUploading}
            onClick={() => persist('rascunho', { note: 'Rascunho salvo manualmente' })}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md border border-[#293D31] text-[#293D31] dark:border-[#C9B282] dark:text-[#C9B282] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Save className="w-3.5 h-3.5" />
            Salvar rascunho
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Editorial Writing Column */}
        <div className="lg:col-span-8 space-y-5">
          <input
            type="text"
            placeholder="Título do estudo bíblico"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full bg-transparent font-display text-3xl sm:text-4xl font-semibold text-[#293D31] dark:text-[#ECE7DA] placeholder:text-[#9A907A] focus:outline-none border-b border-transparent focus:border-[#B49A65] pb-1"
          />

          <input
            type="text"
            placeholder="Subtítulo opcional"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            className="w-full bg-transparent font-reading italic text-lg text-[#65765D] dark:text-[#C4BCA8] placeholder:text-[#9A907A] focus:outline-none"
          />

          <RichTextEditor
            initialHtml={initialHtml}
            distractionFree={distractionFree}
            onToggleDistractionFree={() => setDistractionFree((v) => !v)}
            onNotify={onNotify}
            onUploadingChange={handleInlineUploadingChange}
            onChange={({ html, json, wordCount: wc }) => {
              contentHtmlRef.current = html;
              contentJsonRef.current = json;
              setWordCount(wc);
            }}
          />

          {/* Truth of the day & Hymns */}
          <div className="p-5 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C] space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#776747] dark:text-[#C9B282] mb-1.5">
                Verdade para carregar durante o dia
              </label>
              <textarea
                rows={2}
                placeholder="Uma frase central para o leitor meditar ao longo do dia..."
                value={truthOfTheDay}
                onChange={(e) => setTruthOfTheDay(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-medium text-[#776747] dark:text-[#C9B282]">
                  Louvores recomendados (links externos)
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setHymns((prev) => [...prev, { title: '', artist: '', url: '', platform: 'YouTube' }])
                  }
                  className="inline-flex items-center gap-1 text-xs text-[#293D31] dark:text-[#C9B282] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Adicionar louvor
                </button>
              </div>
              <div className="space-y-2">
                {hymns.map((h, i) => (
                  <div key={i} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      placeholder="Título"
                      value={h.title}
                      onChange={(e) => setHymns((prev) => prev.map((x, idx) => (idx === i ? { ...x, title: e.target.value } : x)))}
                      className="sm:col-span-4 px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
                    />
                    <input
                      type="text"
                      placeholder="Artista / Ministério"
                      value={h.artist}
                      onChange={(e) => setHymns((prev) => prev.map((x, idx) => (idx === i ? { ...x, artist: e.target.value } : x)))}
                      className="sm:col-span-3 px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
                    />
                    <input
                      type="url"
                      placeholder="https://..."
                      value={h.url}
                      onChange={(e) => setHymns((prev) => prev.map((x, idx) => (idx === i ? { ...x, url: e.target.value } : x)))}
                      className="sm:col-span-4 px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
                    />
                    <button
                      type="button"
                      onClick={() => setHymns((prev) => prev.filter((_, idx) => idx !== i))}
                      className="sm:col-span-1 p-1.5 text-[#9B2C2C] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Independent Publication Settings Sidebar */}
        <aside className="lg:col-span-4 space-y-5">
          {/* Publishing Actions Panel */}
          <div className="p-5 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C] space-y-3.5">
            <h2 className="font-display text-xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
              Publicação
            </h2>

            <div>
              <label className="block text-xs text-[#776747] mb-1">Data editorial (America/Sao_Paulo)</label>
              <input
                type="date"
                value={publishDateSp}
                onChange={(e) => setPublishDateSp(e.target.value)}
                className="w-full px-3 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>

            <div>
              <label className="block text-xs text-[#776747] mb-1">Agendar publicação (horário de Brasília)</label>
              <input
                type="datetime-local"
                value={scheduledForSp}
                onChange={(e) => setScheduledForSp(e.target.value)}
                className="w-full px-3 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>

            <div className="pt-2 border-t border-[#EDE7D9] dark:border-[#242F28] space-y-2">
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendNewsletterOnPublish}
                  onChange={(e) => setSendNewsletterOnPublish(e.target.checked)}
                />
                Enviar newsletter ao publicar estudo agendado
              </label>
              <div className="flex items-center gap-3 text-xs">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="nlMode"
                    checked={newsletterMode === 'summary'}
                    onChange={() => setNewsletterMode('summary')}
                  />
                  Resumo (padrão)
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="nlMode"
                    checked={newsletterMode === 'full'}
                    onChange={() => setNewsletterMode('full')}
                  />
                  Completo
                </label>
              </div>
            </div>

            {wasPublished && (
              <p className="text-[11px] text-[#776747] dark:text-[#AFA38A]">
                Este estudo já está publicado. Salvar alterações <strong>nunca</strong> reenvia a newsletter automaticamente.
              </p>
            )}

            <div className="space-y-2 pt-2">
              <button
                type="button"
                disabled={saving || inlineUploading}
                onClick={() => persist('agendado')}
                className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium rounded-md border border-[#293D31] text-[#293D31] dark:border-[#C9B282] dark:text-[#C9B282] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <CalendarClock className="w-3.5 h-3.5" />
                Agendar publicação
              </button>
              <button
                type="button"
                disabled={saving || inlineUploading}
                onClick={() => persist('publicado', { triggerNewsletterNow: false })}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-medium rounded-md bg-[#293D31] text-[#FAF7F0] hover:bg-[#1E2D24] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {(saving || inlineUploading) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {inlineUploading
                  ? 'Enviando imagens...'
                  : wasPublished
                    ? 'Atualizar somente no site'
                    : 'Publicar somente no site'}
              </button>
              {!wasPublished && !isDemo && (
                <button
                  type="button"
                  disabled={saving || inlineUploading}
                  onClick={() => persist('publicado', { triggerNewsletterNow: true })}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-medium rounded-md bg-[#B49A65] text-[#1D2B22] hover:bg-[#C4AB76] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Send className="w-3.5 h-3.5" />
                  Publicar e enviar newsletter
                </button>
              )}
            </div>
          </div>

          {/* Bible & Metadata Panel */}
          <div className="p-5 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C] space-y-3">
            <h2 className="font-display text-xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
              Informações da publicação
            </h2>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#776747] mb-1">Nº do estudo</label>
                <input
                  type="number"
                  value={studyNumber}
                  onChange={(e) => setStudyNumber(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#776747] mb-1">Tempo leitura (min)</label>
                <input
                  type="number"
                  placeholder={String(autoReadingMinutes)}
                  value={readingTimeManual}
                  onChange={(e) => setReadingTimeManual(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-[#776747] mb-1">Livro bíblico</label>
              <select
                value={bookId}
                onChange={(e) => handleBookOrChaptersChange(e.target.value, chaptersText)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              >
                <option value="">Selecione o livro...</option>
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.testament})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[#776747] mb-1">Capítulo(s) estudados (ex.: 5 ou 5, 6)</label>
              <input
                type="text"
                placeholder="5"
                value={chaptersText}
                onChange={(e) => handleBookOrChaptersChange(bookId, e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#776747] mb-1">Referência bíblica exibida</label>
              <input
                type="text"
                placeholder="Mateus 5"
                value={bibleReference}
                onChange={(e) => setBibleReference(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#776747] mb-1">Autor</label>
              <input
                type="text"
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#776747] mb-1">Resumo</label>
              <textarea
                rows={3}
                value={excerpt}
                onChange={(e) => setExcerpt(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#776747] mb-1">Categoria</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              >
                <option value="">Sem categoria</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[#776747] mb-1">Tags (separadas por vírgula)</label>
              <input
                type="text"
                placeholder="Evangelho, Santificação, Oração"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>
          </div>

          {/* Images Panel */}
          <div className="p-5 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C] space-y-3">
            <h2 className="font-display text-xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
              Imagens
            </h2>

            {storageStatus.productionLocalUploadBlocked && (
              <div className="p-3 rounded border border-[#DFD7C4] dark:border-[#344037] bg-[#F4EFE4] dark:bg-[#1B231E] text-[11px] text-[#65765D] dark:text-[#C4BCA8] leading-relaxed">
                <strong>Upload direto pendente:</strong> configure o bucket <code className="font-mono">raizes-na-palavra-media</code> e a variável <code className="font-mono">GCS_MEDIA_BUCKET_NAME</code> no Cloud Run para enviar arquivos do dispositivo sem risco de perda. Enquanto isso, você pode colar uma URL <code className="font-mono">https://</code> ou <code className="font-mono">/images/...</code> abaixo.
              </div>
            )}

            <div>
              <label className="block text-[11px] text-[#776747] mb-1">Imagem de capa</label>
              {coverImageUrl && (
                <img src={coverImageUrl} alt={coverImageAlt} className="w-full aspect-[16/9] object-cover rounded mb-2" />
              )}
              <button
                type="button"
                disabled={storageStatus.productionLocalUploadBlocked}
                onClick={() => coverInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Upload className="w-3.5 h-3.5" /> Enviar capa
              </button>
              <input
                ref={coverInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                className="sr-only"
                onChange={(e) => {
                  if (e.target.files?.[0]) handleImageUpload(e.target.files[0], 'cover');
                  e.target.value = '';
                }}
              />
              <input
                type="text"
                placeholder="Ou cole a URL da imagem (https://... ou /images/...)"
                value={coverImageUrl}
                onChange={(e) => setCoverImageUrl(e.target.value)}
                className="mt-2 w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
              <input
                type="text"
                placeholder="Texto alternativo da capa"
                value={coverImageAlt}
                onChange={(e) => setCoverImageAlt(e.target.value)}
                className="mt-2 w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>

            <div className="pt-2 border-t border-[#EDE7D9] dark:border-[#242F28]">
              <label className="block text-[11px] text-[#776747] mb-1">Imagem da reflexão diária (opcional)</label>
              {reflectionImageUrl && (
                <img src={reflectionImageUrl} alt={reflectionImageAlt} className="w-full aspect-[4/3] object-cover rounded mb-2" />
              )}
              <button
                type="button"
                disabled={storageStatus.productionLocalUploadBlocked}
                onClick={() => reflInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Upload className="w-3.5 h-3.5" /> Enviar reflexão
              </button>
              <input
                ref={reflInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                className="sr-only"
                onChange={(e) => {
                  if (e.target.files?.[0]) handleImageUpload(e.target.files[0], 'reflection');
                  e.target.value = '';
                }}
              />
              <input
                type="text"
                placeholder="Ou cole a URL da imagem (https://... ou /images/...)"
                value={reflectionImageUrl}
                onChange={(e) => setReflectionImageUrl(e.target.value)}
                className="mt-2 w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
              <input
                type="text"
                placeholder="Texto alternativo da reflexão"
                value={reflectionImageAlt}
                onChange={(e) => setReflectionImageAlt(e.target.value)}
                className="mt-2 w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>
          </div>

          {/* SEO Panel */}
          <div className="p-5 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C] space-y-3">
            <h2 className="font-display text-xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
              SEO e endereço (URL)
            </h2>
            <div>
              <label className="block text-[11px] text-[#776747] mb-1">Slug (alteração em publicado gera 301)</label>
              <input
                type="text"
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(slugify(e.target.value));
                }}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#776747] mb-1">Título SEO</label>
              <input
                type="text"
                value={seoTitle}
                onChange={(e) => setSeoTitle(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#776747] mb-1">Descrição SEO</label>
              <textarea
                rows={2}
                value={seoDescription}
                onChange={(e) => setSeoDescription(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#776747] mb-1">Imagem de compartilhamento (OG)</label>
              <input
                type="text"
                placeholder="Usa a imagem de capa por padrão"
                value={ogImageUrl}
                onChange={(e) => setOgImageUrl(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>
          </div>
        </aside>
      </div>

      {/* Responsive Preview Modal (Desktop / Tablet / Mobile / Newsletter Email) */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex flex-col p-4">
          <div className="bg-[#FAF7F0] dark:bg-[#141916] rounded-md border border-[#DFD7C4] dark:border-[#2C3730] flex flex-col flex-1 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5DEC9] dark:border-[#242F28]">
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setPreviewDevice('desktop')} className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded cursor-pointer ${previewDevice === 'desktop' ? 'bg-[#293D31] text-[#FAF7F0]' : 'border'}`}><Monitor className="w-3.5 h-3.5" /> Desktop</button>
                <button type="button" onClick={() => setPreviewDevice('tablet')} className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded cursor-pointer ${previewDevice === 'tablet' ? 'bg-[#293D31] text-[#FAF7F0]' : 'border'}`}><Tablet className="w-3.5 h-3.5" /> Tablet</button>
                <button type="button" onClick={() => setPreviewDevice('mobile')} className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded cursor-pointer ${previewDevice === 'mobile' ? 'bg-[#293D31] text-[#FAF7F0]' : 'border'}`}><Smartphone className="w-3.5 h-3.5" /> Celular</button>
                <button type="button" onClick={openEmailPreview} className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded cursor-pointer ${previewDevice === 'email' ? 'bg-[#293D31] text-[#FAF7F0]' : 'border'}`}><Mail className="w-3.5 h-3.5" /> Newsletter</button>
              </div>
              <button type="button" onClick={() => setPreviewOpen(false)} className="p-1.5 cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 flex justify-center bg-[#E8E2D4] dark:bg-[#0E120F]">
              {previewDevice === 'email' ? (
                <iframe
                  title="Pré-visualização do e-mail"
                  srcDoc={emailPreviewHtml}
                  sandbox=""
                  className="w-full max-w-[640px] h-full min-h-[600px] bg-white rounded border"
                />
              ) : (
                <div
                  className={`bg-[#FAF7F0] dark:bg-[#141916] p-6 sm:p-10 rounded shadow-sm overflow-y-auto w-full ${
                    previewDevice === 'mobile' ? 'max-w-[390px]' : previewDevice === 'tablet' ? 'max-w-[768px]' : 'max-w-4xl'
                  }`}
                >
                  <p className="text-xs uppercase tracking-widest text-[#776747] text-center">{bibleReference} · {publishDateSp}</p>
                  <h1 className="mt-2 font-display text-4xl font-semibold text-center text-[#293D31] dark:text-[#ECE7DA]">{title}</h1>
                  {subtitle && <p className="mt-2 font-reading italic text-center text-[#65765D]">{subtitle}</p>}
                  {coverImageUrl && <img src={coverImageUrl} alt={coverImageAlt} className="w-full aspect-[16/9] object-cover rounded my-6" />}
                  <div
                    className="editorial-prose text-[17px]"
                    dangerouslySetInnerHTML={{
                      __html: sanitizePreviewHtml(contentHtmlRef.current || ''),
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Revisions Modal */}
      {revisionsOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[80vh] overflow-y-auto p-6 rounded-md bg-[#FFFFFF] dark:bg-[#19211C] border border-[#DFD7C4] dark:border-[#2C3730]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-2xl font-semibold">Histórico de revisões</h3>
              <button type="button" onClick={() => setRevisionsOpen(false)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-3">
              {revisions.length === 0 && <p className="text-xs text-[#776747]">Nenhuma revisão registrada ainda.</p>}
              {revisions.map((r) => (
                <div key={r.id} className="p-3 rounded border border-[#E5DEC9] dark:border-[#2C3730] flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[#293D31] dark:text-[#ECE7DA]">{r.title}</p>
                    <p className="text-xs text-[#776747]">{r.note} · {formatDateTimePtBr(r.createdAt)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => restoreRevision(r.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded border border-[#293D31] text-[#293D31] dark:border-[#C9B282] dark:text-[#C9B282] cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" /> Restaurar
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Save Template Modal */}
      {saveTemplateOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-md p-6 rounded-md bg-[#FFFFFF] dark:bg-[#19211C] border border-[#DFD7C4] dark:border-[#2C3730] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-semibold">Salvar como modelo editorial</h3>
              <button type="button" onClick={() => setSaveTemplateOpen(false)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <input
              type="text"
              placeholder="Nome do modelo (ex.: Estudo de Salmos)"
              value={newTemplateName}
              onChange={(e) => setNewTemplateName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
            />
            <textarea
              rows={2}
              placeholder="Descrição breve (opcional)"
              value={newTemplateDesc}
              onChange={(e) => setNewTemplateDesc(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSaveTemplateOpen(false)} className="px-3 py-1.5 text-xs rounded border cursor-pointer">Cancelar</button>
              <button type="button" onClick={handleSaveAsTemplate} className="px-4 py-1.5 text-xs font-medium rounded bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer">Salvar modelo</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
