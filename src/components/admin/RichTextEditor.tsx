import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import Placeholder from '@tiptap/extension-placeholder';
import CharacterCount from '@tiptap/extension-character-count';
import Youtube from '@tiptap/extension-youtube';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  BookOpen,
  Columns2,
  Heading1,
  Heading2,
  Heading3,
  HeartHandshake,
  Image as ImageIcon,
  Images,
  Italic,
  Link2,
  List,
  ListOrdered,
  Maximize2,
  Minimize2,
  Minus,
  Music,
  Quote,
  Redo2,
  Sparkles,
  Strikethrough,
  Table as TableIcon,
  Underline as UnderlineIcon,
  Undo2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { EditorialBlock, EditorialGallery, SpotifyEmbed, toSpotifyEmbedUrl } from './tiptap-extensions.ts';
import { authFetch } from '../../lib/firebase.ts';
import { sanitizePreviewHtml } from '../../lib/sanitizeClient.ts';
import {
  containsBase64Image,
  dataUrlToImageFile,
  normalizeImageMime,
  uploadImageWithProgress,
  validateAndOptimizeImageFile,
} from '../../lib/imageUpload.ts';

interface RichTextEditorProps {
  initialHtml: string;
  onChange: (payload: { html: string; json: string; wordCount: number }) => void;
  distractionFree?: boolean;
  onToggleDistractionFree?: () => void;
  onNotify?: (msg: string) => void;
  onUploadingChange?: (uploading: boolean) => void;
}

interface MediaOption {
  id: number;
  url: string;
  altText: string;
  filename: string;
}

interface UploadProgressState {
  active: boolean;
  percent: number;
  label: string;
}

export function RichTextEditor({
  initialHtml,
  onChange,
  distractionFree = false,
  onToggleDistractionFree,
  onNotify,
  onUploadingChange,
}: RichTextEditorProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState>({ active: false, percent: 0, label: '' });
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const dragCounterRef = useRef(0);
  const activeUploadsRef = useRef(0);
  const pasteHandlerRef = useRef<(view: unknown, event: ClipboardEvent) => boolean>(() => false);
  const dropHandlerRef = useRef<(view: unknown, event: DragEvent) => boolean>(() => false);

  const beginUpload = (label: string) => {
    activeUploadsRef.current += 1;
    setUploading(true);
    setUploadProgress({ active: true, percent: 1, label });
    onUploadingChange?.(true);
  };

  const endUpload = () => {
    activeUploadsRef.current = Math.max(0, activeUploadsRef.current - 1);
    if (activeUploadsRef.current === 0) {
      setUploading(false);
      setUploadProgress({ active: false, percent: 0, label: '' });
      onUploadingChange?.(false);
    }
  };

  // Dialog states (no native prompt/alert!)
  const [modal, setModal] = useState<null | 'link' | 'youtube' | 'spotify' | 'image' | 'gallery'>(null);
  const [linkUrl, setLinkUrl] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaAlt, setMediaAlt] = useState('');
  const [libraryItems, setLibraryItems] = useState<MediaOption[]>([]);
  const [gallerySelection, setGallerySelection] = useState<string[]>([]);
  const [uploadBlockedInProd, setUploadBlockedInProd] = useState(false);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4] },
        link: false,
        underline: false,
      }),
      Underline,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Link.configure({ openOnClick: false, autolink: true, linkOnPaste: true }),
      Image.configure({ inline: false, allowBase64: false }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      Youtube.configure({ width: 640, height: 360, nocookie: true }),
      Placeholder.configure({
        placeholder: 'Comece a escrever seu estudo bíblico aqui... Você também pode colar texto formatado e usar a barra acima para adicionar citações bíblicas, blocos de reflexão, oração, imagens, tabelas e vídeos.',
      }),
      CharacterCount,
      EditorialBlock,
      EditorialGallery,
      SpotifyEmbed,
    ],
    content: initialHtml || '',
    editorProps: {
      attributes: {
        class: 'editorial-prose text-[17px] px-5 sm:px-8 py-6 focus:outline-none',
      },
      handlePaste: (view, event) => pasteHandlerRef.current(view, event),
      handleDrop: (view, event) => dropHandlerRef.current(view, event),
      handleDOMEvents: {
        dragenter: (_view, event) => {
          const types = Array.from(event.dataTransfer?.types || []);
          if (types.includes('Files')) {
            dragCounterRef.current += 1;
            setDragActive(true);
          }
          return false;
        },
        dragover: (_view, event) => {
          const types = Array.from(event.dataTransfer?.types || []);
          if (types.includes('Files')) {
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
            setDragActive(true);
            return true;
          }
          return false;
        },
        dragleave: () => {
          dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
          if (dragCounterRef.current === 0) {
            setDragActive(false);
          }
          return false;
        },
        drop: () => {
          dragCounterRef.current = 0;
          setDragActive(false);
          return false;
        },
      },
    },
    onUpdate: ({ editor: ed }) => {
      const html = ed.getHTML();
      const json = JSON.stringify(ed.getJSON());
      const words = ed.storage.characterCount?.words?.() ?? 0;
      onChange({ html, json, wordCount: words });
    },
  });

  // Update editor content when switching studies/templates
  useEffect(() => {
    if (!editor) return;
    if (initialHtml !== editor.getHTML()) {
      editor.commands.setContent(initialHtml || '', { emitUpdate: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialHtml, editor]);

  const loadLibrary = async () => {
    try {
      const res = await authFetch('/api/admin/media');
      const json = await res.json();
      setLibraryItems(json.items || []);
      setUploadBlockedInProd(Boolean(json.storageStatus?.productionLocalUploadBlocked));
    } catch {
      setLibraryItems([]);
    }
  };

  const uploadFilesIntoEditor = async (files: File[], insertPos: number | null) => {
    if (!editor || files.length === 0) return;

    const total = files.length;
    let cursorPos = insertPos ?? editor.state.selection.from;
    let successCount = 0;
    const errors: string[] = [];

    setUploadError(null);
    beginUpload(total === 1 ? 'Validando imagem...' : `Enviando ${total} imagens...`);
    try {
      for (let i = 0; i < total; i++) {
        const rawFile = files[i];
        const stepLabel = total === 1 ? 'Enviando imagem...' : `Enviando imagem ${i + 1} de ${total}...`;
        setUploadProgress({ active: true, percent: Math.round((i / total) * 100), label: `Validando ${rawFile.name || 'imagem'}...` });

        try {
          const optimized = await validateAndOptimizeImageFile(rawFile);
          const alt = (rawFile.name || 'Imagem do estudo').replace(/\.[^.]+$/, '') || 'Imagem do estudo';

          const data = await uploadImageWithProgress(optimized, {
            folder: 'posts',
            altText: alt,
            onProgress: (pct) => {
              const overall = Math.min(99, Math.round(((i + pct / 100) / total) * 100));
              setUploadProgress({ active: true, percent: overall, label: `${stepLabel} ${overall}%` });
            },
          });

          const safePos = Math.max(0, Math.min(cursorPos, editor.state.doc.content.size));
          editor
            .chain()
            .focus()
            .insertContentAt(safePos, {
              type: 'image',
              attrs: {
                src: data.asset.url,
                alt: data.asset.altText || alt,
              },
            })
            .run();
          cursorPos = editor.state.selection.to;
          successCount += 1;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err || 'Falha desconhecida ao enviar imagem.');
          console.error('[RichTextEditor] Falha ao enviar imagem:', {
            index: i + 1,
            name: rawFile.name,
            type: rawFile.type,
            size: rawFile.size,
            err,
          });
          errors.push(message);
        }
      }

      if (errors.length > 0) {
        const extra = errors.length > 1 ? ` (+${errors.length - 1} erro(s) — veja o console)` : '';
        const summary =
          successCount > 0
            ? `${successCount} imagem(ns) enviada(s); ${errors.length} falhou: ${errors[0]}${extra}`
            : `Falha ao enviar imagem: ${errors[0]}${extra}`;
        setUploadError(summary);
        onNotify?.(summary);
      } else if (successCount > 0) {
        onNotify?.(
          successCount === 1
            ? 'Imagem enviada e inserida no estudo.'
            : `${successCount} imagens enviadas e inseridas no estudo.`,
        );
      }
    } finally {
      endUpload();
    }
  };

  const handlePastedHtmlWithBase64 = async (html: string, insertPos: number) => {
    if (!editor) return;

    setUploadError(null);
    beginUpload('Analisando imagem colada...');
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(html, 'text/html');
      const embeddedImgs = Array.from(doc.querySelectorAll('img')).filter((img) =>
        containsBase64Image(img.getAttribute('src') || ''),
      );

      if (embeddedImgs.length === 0) return;

      const total = embeddedImgs.length;
      let uploadedCount = 0;
      let removedCount = 0;
      const errors: string[] = [];

      setUploadProgress({
        active: true,
        percent: 1,
        label: total === 1 ? 'Enviando imagem colada...' : `Enviando ${total} imagens coladas...`,
      });

      for (let i = 0; i < total; i++) {
        const imgEl = embeddedImgs[i];
        const src = imgEl.getAttribute('src') || '';
        const alt = (imgEl.getAttribute('alt') || 'Imagem colada').trim();
        const stepLabel = total === 1 ? 'Enviando imagem colada...' : `Enviando imagem ${i + 1} de ${total}...`;

        try {
          const rawFile = dataUrlToImageFile(src, i + 1);
          const optimized = await validateAndOptimizeImageFile(rawFile);
          const data = await uploadImageWithProgress(optimized, {
            folder: 'posts',
            altText: alt,
            onProgress: (pct) => {
              const overall = Math.min(99, Math.round(((i + pct / 100) / total) * 100));
              setUploadProgress({ active: true, percent: overall, label: `${stepLabel} ${overall}%` });
            },
          });

          imgEl.setAttribute('src', data.asset.url);
          imgEl.setAttribute('alt', data.asset.altText || alt);
          imgEl.setAttribute('loading', 'lazy');
          uploadedCount += 1;
        } catch (err) {
          imgEl.remove();
          removedCount += 1;
          const message = err instanceof Error ? err.message : String(err || 'Falha desconhecida ao processar imagem colada.');
          console.error('[RichTextEditor] Falha ao enviar imagem colada (HTML Base64):', {
            index: i + 1,
            srcPrefix: src.slice(0, 64),
            srcLength: src.length,
            alt,
            err,
          });
          errors.push(message);
        }
      }

      const safeHtml = sanitizePreviewHtml(doc.body.innerHTML);
      if (safeHtml.trim()) {
        const safePos = Math.max(0, Math.min(insertPos, editor.state.doc.content.size));
        editor.chain().focus().insertContentAt(safePos, safeHtml).run();
      }

      if (errors.length > 0) {
        const extra = errors.length > 1 ? ` (+${errors.length - 1} erro(s) — veja o console)` : '';
        const summary =
          uploadedCount > 0
            ? `${uploadedCount} imagem(ns) enviada(s); ${removedCount} falhou (Base64 descartado): ${errors[0]}${extra}`
            : `Falha ao enviar imagem colada (Base64 descartado): ${errors[0]}${extra}`;
        setUploadError(summary);
        onNotify?.(summary);
      } else if (uploadedCount > 0) {
        onNotify?.(
          uploadedCount === 1
            ? 'Imagem colada enviada e substituída por URL segura.'
            : `${uploadedCount} imagens coladas enviadas e substituídas por URLs seguras.`,
        );
      }
    } catch (outerErr) {
      const msg = outerErr instanceof Error ? outerErr.message : String(outerErr || 'Erro inesperado ao colar HTML com imagem.');
      console.error('[RichTextEditor] Erro inesperado ao processar HTML colado:', outerErr);
      const summary = `Falha ao processar imagem colada: ${msg}`;
      setUploadError(summary);
      onNotify?.(summary);
    } finally {
      endUpload();
    }
  };

  // Keep latest handlers in refs so TipTap editorProps never read stale closures
  pasteHandlerRef.current = (view, event) => {
    if (!editor || !event.clipboardData) return false;

    const collectedFiles: File[] = [];
    const seenKeys = new Set<string>();
    const pushUnique = (f: File | null) => {
      if (!f) return;
      const key = `${f.name}|${f.size}|${f.type}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        collectedFiles.push(f);
      }
    };

    for (const f of Array.from(event.clipboardData.files || [])) {
      pushUnique(f);
    }
    for (const item of Array.from(event.clipboardData.items || [])) {
      if (item.kind === 'file') {
        pushUnique(item.getAsFile());
      }
    }

    const imageFiles = collectedFiles.filter((f) => {
      const normalized = normalizeImageMime(f.type, f.name);
      return normalized.startsWith('image/') || f.name.toLowerCase().endsWith('.svg');
    });

    if (imageFiles.length > 0) {
      event.preventDefault();
      const selectionFrom = (view as { state: { selection: { from: number } } }).state.selection.from;
      onNotify?.(
        imageFiles.length === 1
          ? 'Preparando envio da imagem colada...'
          : `Preparando envio de ${imageFiles.length} imagens coladas...`,
      );
      void uploadFilesIntoEditor(imageFiles, selectionFrom);
      return true;
    }

    const pastedHtml = event.clipboardData.getData('text/html');
    if (pastedHtml && containsBase64Image(pastedHtml)) {
      event.preventDefault();
      const selectionFrom = (view as { state: { selection: { from: number } } }).state.selection.from;
      onNotify?.('Detectamos imagem embutida no texto colado. Enviando para o armazenamento...');
      void handlePastedHtmlWithBase64(pastedHtml, selectionFrom);
      return true;
    }

    return false;
  };

  dropHandlerRef.current = (view, event) => {
    if (!editor || !event.dataTransfer?.files || event.dataTransfer.files.length === 0) {
      return false;
    }

    event.preventDefault();
    dragCounterRef.current = 0;
    setDragActive(false);

    const files = Array.from(event.dataTransfer.files);
    const pmView = view as {
      posAtCoords: (coords: { left: number; top: number }) => { pos: number } | null;
      state: { selection: { from: number } };
    };
    const coords = pmView.posAtCoords({ left: event.clientX, top: event.clientY });
    const dropPos = coords?.pos ?? pmView.state.selection.from;

    onNotify?.(
      files.length === 1
        ? 'Preparando envio da imagem...'
        : `Preparando envio de ${files.length} arquivos...`,
    );
    void uploadFilesIntoEditor(files, dropPos);
    return true;
  };

  const handleDirectUpload = async (file: File, targetModal: 'image' | 'gallery') => {
    setUploadError(null);
    beginUpload('Validando imagem...');
    try {
      const optimized = await validateAndOptimizeImageFile(file);
      const alt = mediaAlt || file.name.replace(/\.[^.]+$/, '');
      const data = await uploadImageWithProgress(optimized, {
        folder: targetModal === 'gallery' ? 'galerias' : 'posts',
        altText: alt,
        onProgress: (pct) => {
          setUploadProgress({ active: true, percent: pct, label: `Enviando imagem... ${pct}%` });
        },
      });

      if (targetModal === 'image') {
        editor?.chain().focus().setImage({ src: data.asset.url, alt: data.asset.altText || file.name }).run();
        setModal(null);
      } else {
        setGallerySelection((prev) => [...prev, data.asset.url]);
        await loadLibrary();
      }
      onNotify?.(
        data.pendingGcs
          ? 'Imagem enviada em preview local temporário (configure GCS em produção).'
          : data.asset.mimeType === 'image/gif'
            ? 'GIF animado enviado preservando todos os frames.'
            : 'Imagem otimizada e salva na nuvem.',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err || 'Erro ao enviar imagem.');
      console.error('[RichTextEditor] Falha no upload manual de imagem:', {
        targetModal,
        name: file.name,
        type: file.type,
        size: file.size,
        err,
      });
      setUploadError(message);
      onNotify?.(message);
    } finally {
      endUpload();
    }
  };

  const insertEditorialBlock = (type: 'scripture' | 'reflection' | 'prayer') => {
    if (!editor) return;
    editor
      .chain()
      .focus()
      .insertContent({
        type: 'editorialBlock',
        attrs: { blockType: type },
        content:
          type === 'scripture'
            ? [
                {
                  type: 'paragraph',
                  content: [
                    { type: 'text', marks: [{ type: 'bold' }], text: 'Referência bíblica: ' },
                    { type: 'text', text: 'Indique o versículo ou passagem em destaque.' },
                  ],
                },
              ]
            : [
                {
                  type: 'heading',
                  attrs: { level: 3 },
                  content: [{ type: 'text', text: type === 'prayer' ? 'Oração' : 'Reflexão pessoal' }],
                },
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text:
                        type === 'prayer'
                          ? 'Escreva aqui a oração relacionada ao estudo.'
                          : 'Escreva aqui perguntas para reflexão e aplicação prática.',
                    },
                  ],
                },
              ],
      })
      .run();
  };

  if (!editor) return null;

  const wordCount = editor.storage.characterCount?.words?.() ?? 0;
  const readingMinutes = Math.max(1, Math.ceil(wordCount / 200));

  const tbBtn = (active = false) =>
    `p-1.5 rounded text-xs transition-colors cursor-pointer shrink-0 ${
      active
        ? 'bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B]'
        : 'text-[#252822] dark:text-[#ECE7DA] hover:bg-[#EAE3D2] dark:hover:bg-[#26312A]'
    }`;

  return (
    <div
      className={`rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C] flex flex-col ${
        distractionFree ? 'fixed inset-0 z-50 rounded-none border-0' : ''
      }`}
    >
      {/* Formatting Toolbar */}
      <div className="sticky top-0 z-20 flex flex-wrap items-center gap-1 px-2.5 py-2 border-b border-[#E5DEC9] dark:border-[#242F28] bg-[#FAF7F0] dark:bg-[#141916]">
        <button type="button" onClick={() => editor.chain().focus().undo().run()} title="Desfazer" className={tbBtn()}>
          <Undo2 className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => editor.chain().focus().redo().run()} title="Refazer" className={tbBtn()}>
          <Redo2 className="w-4 h-4" />
        </button>

        <span className="w-px h-5 bg-[#DFD7C4] dark:bg-[#2C3730] mx-1" />

        <button type="button" onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} title="Título H1" className={tbBtn(editor.isActive('heading', { level: 1 }))}>
          <Heading1 className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} title="Subtítulo H2" className={tbBtn(editor.isActive('heading', { level: 2 }))}>
          <Heading2 className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} title="Subtítulo H3" className={tbBtn(editor.isActive('heading', { level: 3 }))}>
          <Heading3 className="w-4 h-4" />
        </button>

        <span className="w-px h-5 bg-[#DFD7C4] dark:bg-[#2C3730] mx-1" />

        <button type="button" onClick={() => editor.chain().focus().toggleBold().run()} title="Negrito" className={tbBtn(editor.isActive('bold'))}>
          <Bold className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => editor.chain().focus().toggleItalic().run()} title="Itálico" className={tbBtn(editor.isActive('italic'))}>
          <Italic className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => editor.chain().focus().toggleUnderline().run()} title="Sublinhado" className={tbBtn(editor.isActive('underline'))}>
          <UnderlineIcon className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => editor.chain().focus().toggleStrike().run()} title="Tachado" className={tbBtn(editor.isActive('strike'))}>
          <Strikethrough className="w-4 h-4" />
        </button>

        <span className="w-px h-5 bg-[#DFD7C4] dark:bg-[#2C3730] mx-1" />

        <button type="button" onClick={() => editor.chain().focus().setTextAlign('left').run()} title="Alinhar à esquerda" className={tbBtn(editor.isActive({ textAlign: 'left' }))}>
          <AlignLeft className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => editor.chain().focus().setTextAlign('center').run()} title="Centralizar" className={tbBtn(editor.isActive({ textAlign: 'center' }))}>
          <AlignCenter className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => editor.chain().focus().setTextAlign('right').run()} title="Alinhar à direita" className={tbBtn(editor.isActive({ textAlign: 'right' }))}>
          <AlignRight className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => editor.chain().focus().setTextAlign('justify').run()} title="Justificar" className={tbBtn(editor.isActive({ textAlign: 'justify' }))}>
          <AlignJustify className="w-4 h-4" />
        </button>

        <span className="w-px h-5 bg-[#DFD7C4] dark:bg-[#2C3730] mx-1" />

        <button type="button" onClick={() => editor.chain().focus().toggleBulletList().run()} title="Lista com marcadores" className={tbBtn(editor.isActive('bulletList'))}>
          <List className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => editor.chain().focus().toggleOrderedList().run()} title="Lista numerada" className={tbBtn(editor.isActive('orderedList'))}>
          <ListOrdered className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => editor.chain().focus().toggleBlockquote().run()} title="Citação" className={tbBtn(editor.isActive('blockquote'))}>
          <Quote className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => editor.chain().focus().setHorizontalRule().run()} title="Divisor horizontal" className={tbBtn()}>
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
          title="Inserir tabela 3×3"
          className={tbBtn(editor.isActive('table'))}
        >
          <TableIcon className="w-4 h-4" />
        </button>

        <span className="w-px h-5 bg-[#DFD7C4] dark:bg-[#2C3730] mx-1" />

        <button
          type="button"
          onClick={() => {
            setLinkUrl(editor.getAttributes('link').href || '');
            setModal('link');
          }}
          title="Inserir link"
          className={tbBtn(editor.isActive('link'))}
        >
          <Link2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setMediaAlt('');
            setMediaUrl('');
            loadLibrary();
            setModal('image');
          }}
          title="Inserir imagem"
          className={tbBtn()}
        >
          <ImageIcon className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setGallerySelection([]);
            loadLibrary();
            setModal('gallery');
          }}
          title="Inserir galeria de imagens"
          className={tbBtn()}
        >
          <Images className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setMediaUrl('');
            setModal('youtube');
          }}
          title="Incorporar YouTube"
          className={tbBtn()}
        >
          <Video className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setMediaUrl('');
            setModal('spotify');
          }}
          title="Incorporar Spotify"
          className={tbBtn()}
        >
          <Music className="w-4 h-4" />
        </button>

        <span className="w-px h-5 bg-[#DFD7C4] dark:bg-[#2C3730] mx-1" />

        {/* Custom editorial block buttons */}
        <button
          type="button"
          onClick={() => insertEditorialBlock('scripture')}
          title="Bloco de citação bíblica"
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[#293D31] dark:text-[#ECE7DA] hover:bg-[#EAE3D2] dark:hover:bg-[#26312A] cursor-pointer whitespace-nowrap"
        >
          <BookOpen className="w-3.5 h-3.5" />
          Bíblia
        </button>
        <button
          type="button"
          onClick={() => insertEditorialBlock('reflection')}
          title="Bloco de reflexão"
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[#293D31] dark:text-[#ECE7DA] hover:bg-[#EAE3D2] dark:hover:bg-[#26312A] cursor-pointer whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Reflexão
        </button>
        <button
          type="button"
          onClick={() => insertEditorialBlock('prayer')}
          title="Bloco de oração"
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[#293D31] dark:text-[#ECE7DA] hover:bg-[#EAE3D2] dark:hover:bg-[#26312A] cursor-pointer whitespace-nowrap"
        >
          <HeartHandshake className="w-3.5 h-3.5" />
          Oração
        </button>

        {editor.isActive('table') && (
          <>
            <span className="w-px h-5 bg-[#DFD7C4] dark:bg-[#2C3730] mx-1" />
            <button
              type="button"
              onClick={() => editor.chain().focus().addRowAfter().run()}
              className="px-2 py-1 text-[11px] rounded hover:bg-[#EAE3D2] dark:hover:bg-[#26312A] cursor-pointer"
            >
              + Linha
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().addColumnAfter().run()}
              className="px-2 py-1 text-[11px] rounded hover:bg-[#EAE3D2] dark:hover:bg-[#26312A] cursor-pointer"
            >
              + Coluna
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().deleteTable().run()}
              className="px-2 py-1 text-[11px] rounded text-[#9B2C2C] hover:bg-[#FDECEC] cursor-pointer"
            >
              Remover tabela
            </button>
          </>
        )}

        {onToggleDistractionFree && (
          <button
            type="button"
            onClick={onToggleDistractionFree}
            title={distractionFree ? 'Sair do modo sem distrações' : 'Modo de escrita sem distrações'}
            className="ml-auto p-1.5 rounded hover:bg-[#EAE3D2] dark:hover:bg-[#26312A] text-[#65765D] dark:text-[#C9B282] cursor-pointer"
          >
            {distractionFree ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        )}
      </div>

      {/* Upload progress bar (shown only during active inline or modal uploads) */}
      {uploadProgress.active && (
        <div
          role="status"
          aria-live="polite"
          className="px-4 py-2 border-b border-[#E5DEC9] dark:border-[#242F28] bg-[#F4EFE4] dark:bg-[#1B231E]"
        >
          <div className="flex items-center justify-between text-[11px] text-[#293D31] dark:text-[#ECE7DA] mb-1 tabular-nums">
            <span className="truncate pr-3">{uploadProgress.label || 'Enviando imagem...'}</span>
            <span>{uploadProgress.percent}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[#DFD7C4] dark:bg-[#2C3730] overflow-hidden">
            <div
              className="h-full bg-[#293D31] dark:bg-[#B49A65] transition-[width] duration-150"
              style={{ width: `${uploadProgress.percent}%` }}
            />
          </div>
        </div>
      )}

      {/* Persistent inline upload error banner so real diagnostics are never lost */}
      {uploadError && (
        <div
          role="alert"
          className="px-4 py-2.5 border-b border-[#E5B8B8] dark:border-[#6B3232] bg-[#FDF3F3] dark:bg-[#2B1919] flex items-start justify-between gap-3 text-xs text-[#7F1D1D] dark:text-[#FECACA]"
        >
          <span className="leading-relaxed break-words">{uploadError}</span>
          <button
            type="button"
            onClick={() => setUploadError(null)}
            title="Fechar aviso"
            className="p-0.5 rounded hover:bg-black/10 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Scrollable Editor Surface */}
      <div
        className={`flex-1 overflow-y-auto transition-shadow ${
          distractionFree ? 'max-w-3xl mx-auto w-full py-6' : ''
        } ${dragActive ? 'ring-2 ring-inset ring-[#B49A65] bg-[#FAF7F0]/70 dark:bg-[#1B231E]/70' : ''}`}
      >
        <EditorContent editor={editor} />
      </div>

      {/* Status Footer: Live Word Count & Estimated Reading Time */}
      <div className="flex items-center justify-between px-4 py-2 border-t border-[#E5DEC9] dark:border-[#242F28] bg-[#FAF7F0] dark:bg-[#141916] text-xs text-[#776747] dark:text-[#AFA38A]">
        <div className="flex items-center gap-3 tabular-nums">
          <span>{wordCount} palavras</span>
          <span aria-hidden="true">·</span>
          <span>~{readingMinutes} min de leitura</span>
        </div>
        <span className="hidden sm:inline text-[11px]">
          Dica: cole (Ctrl+V) ou arraste imagens diretamente para o texto.
        </span>
      </div>

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && (modal === 'image' || modal === 'gallery')) {
            handleDirectUpload(file, modal);
          }
          e.target.value = '';
        }}
      />

      {/* Link Modal */}
      {modal === 'link' && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-md p-5 rounded-md bg-[#FFFFFF] dark:bg-[#19211C] border border-[#DFD7C4] dark:border-[#2C3730]">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">Inserir link</h3>
              <button type="button" onClick={() => setModal(null)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <input
              type="url"
              placeholder="https://..."
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  editor.chain().focus().unsetLink().run();
                  setModal(null);
                }}
                className="px-3 py-1.5 text-xs rounded-md border border-[#DFD7C4] dark:border-[#344037] cursor-pointer"
              >
                Remover
              </button>
              <button
                type="button"
                onClick={() => {
                  const clean = linkUrl.trim();
                  if (!clean) {
                    editor.chain().focus().unsetLink().run();
                    setModal(null);
                    return;
                  }
                  if (!/^(https?:\/\/|mailto:|\/|#)/i.test(clean)) {
                    onNotify?.('Informe um link válido começando com https://, http://, mailto: ou /.');
                    return;
                  }
                  editor.chain().focus().extendMarkRange('link').setLink({ href: clean }).run();
                  setModal(null);
                }}
                className="px-4 py-1.5 text-xs font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer"
              >
                Aplicar link
              </button>
            </div>
          </div>
        </div>
      )}

      {/* YouTube Modal */}
      {modal === 'youtube' && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-md p-5 rounded-md bg-[#FFFFFF] dark:bg-[#19211C] border border-[#DFD7C4] dark:border-[#2C3730]">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-xl font-semibold">Incorporar vídeo do YouTube</h3>
              <button type="button" onClick={() => setModal(null)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <input
              type="url"
              placeholder="https://www.youtube.com/watch?v=..."
              value={mediaUrl}
              onChange={(e) => setMediaUrl(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setModal(null)} className="px-3 py-1.5 text-xs rounded-md border cursor-pointer">Cancelar</button>
              <button
                type="button"
                onClick={() => {
                  const clean = mediaUrl.trim();
                  if (!/^https?:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(clean)) {
                    onNotify?.('Cole um link válido do YouTube (youtube.com ou youtu.be).');
                    return;
                  }
                  editor.commands.setYoutubeVideo({ src: clean });
                  setModal(null);
                }}
                className="px-4 py-1.5 text-xs font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer"
              >
                Inserir vídeo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Spotify Modal */}
      {modal === 'spotify' && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-md p-5 rounded-md bg-[#FFFFFF] dark:bg-[#19211C] border border-[#DFD7C4] dark:border-[#2C3730]">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-xl font-semibold">Incorporar Spotify</h3>
              <button type="button" onClick={() => setModal(null)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <input
              type="url"
              placeholder="https://open.spotify.com/track/..."
              value={mediaUrl}
              onChange={(e) => setMediaUrl(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setModal(null)} className="px-3 py-1.5 text-xs rounded-md border cursor-pointer">Cancelar</button>
              <button
                type="button"
                onClick={() => {
                  const embed = toSpotifyEmbedUrl(mediaUrl);
                  if (!embed) {
                    onNotify?.('Cole um link válido de open.spotify.com (faixa, álbum ou playlist).');
                    return;
                  }
                  editor.chain().focus().insertContent({ type: 'spotifyEmbed', attrs: { src: embed } }).run();
                  setModal(null);
                }}
                className="px-4 py-1.5 text-xs font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer"
              >
                Inserir player
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Image Upload / Picker Modal */}
      {modal === 'image' && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto p-6 rounded-md bg-[#FFFFFF] dark:bg-[#19211C] border border-[#DFD7C4] dark:border-[#2C3730]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-2xl font-semibold">Inserir imagem</h3>
              <button type="button" onClick={() => setModal(null)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            <div className="space-y-3 pb-5 border-b border-[#E5DEC9] dark:border-[#242F28]">
              {uploadBlockedInProd && (
                <div className="p-3 rounded border border-[#DFD7C4] dark:border-[#344037] bg-[#F4EFE4] dark:bg-[#1B231E] text-[11px] text-[#65765D] dark:text-[#C4BCA8]">
                  <strong>Upload direto pendente:</strong> configure o bucket <code className="font-mono">raizes-na-palavra-media</code> e <code className="font-mono">GCS_MEDIA_BUCKET_NAME</code> no Cloud Run. Enquanto isso, insira a URL <code className="font-mono">https://</code> ou <code className="font-mono">/images/...</code> abaixo.
                </div>
              )}
              <label className="block text-xs font-medium text-[#776747]">Texto alternativo (acessibilidade e SEO)</label>
              <input
                type="text"
                placeholder="Descreva a imagem brevemente..."
                value={mediaAlt}
                onChange={(e) => setMediaAlt(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={uploading || uploadBlockedInProd}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Upload className="w-4 h-4" />
                  {uploading ? 'Otimizando em WebP...' : 'Enviar do computador / celular'}
                </button>
              </div>
              <div className="pt-2 flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  placeholder="Ou cole a URL da imagem (https://... ou /images/...)"
                  value={mediaUrl}
                  onChange={(e) => setMediaUrl(e.target.value)}
                  className="flex-1 px-3 py-2 text-xs rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = mediaUrl.trim();
                    if (!/^(https?:\/\/|\/images\/|\/media-preview\/)/i.test(clean)) {
                      onNotify?.('Informe uma URL válida começando com https://, http:// ou /images/.');
                      return;
                    }
                    editor.chain().focus().setImage({ src: clean, alt: mediaAlt.trim() || 'Imagem editorial' }).run();
                    setMediaUrl('');
                    setModal(null);
                  }}
                  className="px-4 py-2 text-xs font-medium rounded-md border border-[#293D31] text-[#293D31] dark:border-[#C9B282] dark:text-[#C9B282] cursor-pointer"
                >
                  Inserir URL
                </button>
              </div>
            </div>

            {libraryItems.length > 0 && (
              <div className="pt-4">
                <p className="text-xs font-medium text-[#776747] mb-3">Ou escolha da biblioteca:</p>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                  {libraryItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        editor.chain().focus().setImage({ src: item.url, alt: mediaAlt || item.altText || item.filename }).run();
                        setModal(null);
                      }}
                      className="aspect-[4/3] rounded overflow-hidden border border-[#E5DEC9] dark:border-[#2C3730] hover:border-[#B49A65] cursor-pointer"
                    >
                      <img src={item.url} alt={item.altText} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Gallery Modal */}
      {modal === 'gallery' && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto p-6 rounded-md bg-[#FFFFFF] dark:bg-[#19211C] border border-[#DFD7C4] dark:border-[#2C3730]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-2xl font-semibold flex items-center gap-2">
                <Columns2 className="w-5 h-5" /> Inserir galeria de imagens
              </h3>
              <button type="button" onClick={() => setModal(null)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            {uploadBlockedInProd && (
              <div className="mb-3 p-3 rounded border border-[#DFD7C4] dark:border-[#344037] bg-[#F4EFE4] dark:bg-[#1B231E] text-[11px] text-[#65765D] dark:text-[#C4BCA8]">
                <strong>Upload direto pendente:</strong> configure o bucket <code className="font-mono">raizes-na-palavra-media</code> e <code className="font-mono">GCS_MEDIA_BUCKET_NAME</code> no Cloud Run antes de enviar novas imagens.
              </div>
            )}

            <div className="flex items-center justify-between pb-4 border-b border-[#E5DEC9] dark:border-[#242F28]">
              <button
                type="button"
                disabled={uploading || uploadBlockedInProd}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-[#293D31] text-[#293D31] dark:border-[#C9B282] dark:text-[#C9B282] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Upload className="w-4 h-4" />
                {uploading ? 'Enviando...' : 'Adicionar imagem à galeria'}
              </button>
              <span className="text-xs text-[#776747] tabular-nums">{gallerySelection.length} selecionada(s)</span>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 py-4">
              {libraryItems.map((item) => {
                const selected = gallerySelection.includes(item.url);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      setGallerySelection((prev) =>
                        prev.includes(item.url) ? prev.filter((u) => u !== item.url) : [...prev, item.url],
                      )
                    }
                    className={`aspect-[4/3] rounded overflow-hidden border-2 cursor-pointer ${
                      selected ? 'border-[#293D31] dark:border-[#B49A65]' : 'border-transparent'
                    }`}
                  >
                    <img src={item.url} alt={item.altText} className="w-full h-full object-cover" />
                  </button>
                );
              })}
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModal(null)} className="px-4 py-2 text-xs rounded-md border cursor-pointer">Cancelar</button>
              <button
                type="button"
                disabled={gallerySelection.length === 0}
                onClick={() => {
                  const images = gallerySelection.map((src) => ({
                    src,
                    alt: libraryItems.find((i) => i.url === src)?.altText || 'Imagem da galeria',
                  }));
                  editor.chain().focus().insertContent({ type: 'editorialGallery', attrs: { images } }).run();
                  setModal(null);
                }}
                className="px-4 py-2 text-xs font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] disabled:opacity-40 cursor-pointer"
              >
                Inserir galeria
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
