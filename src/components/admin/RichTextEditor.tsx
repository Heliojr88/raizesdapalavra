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

interface RichTextEditorProps {
  initialHtml: string;
  onChange: (payload: { html: string; json: string; wordCount: number }) => void;
  distractionFree?: boolean;
  onToggleDistractionFree?: () => void;
  onNotify?: (msg: string) => void;
}

interface MediaOption {
  id: number;
  url: string;
  altText: string;
  filename: string;
}

export function RichTextEditor({
  initialHtml,
  onChange,
  distractionFree = false,
  onToggleDistractionFree,
  onNotify,
}: RichTextEditorProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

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

  const handleDirectUpload = async (file: File, targetModal: 'image' | 'gallery') => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', targetModal === 'gallery' ? 'galerias' : 'artigos');
      fd.append('altText', mediaAlt || file.name.replace(/\.[^.]+$/, ''));

      const res = await authFetch('/api/admin/media/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha no envio');

      if (targetModal === 'image') {
        editor?.chain().focus().setImage({ src: data.asset.url, alt: data.asset.altText || file.name }).run();
        setModal(null);
      } else {
        setGallerySelection((prev) => [...prev, data.asset.url]);
        await loadLibrary();
      }
      onNotify?.(
        data.pendingGcs
          ? 'Imagem otimizada em WebP (armazenamento local temporário — configure o bucket GCS para produção).'
          : 'Imagem otimizada em WebP e salva na nuvem.',
      );
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Erro ao enviar imagem.');
    } finally {
      setUploading(false);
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

      {/* Scrollable Editor Surface */}
      <div className={`flex-1 overflow-y-auto ${distractionFree ? 'max-w-3xl mx-auto w-full py-6' : ''}`}>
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
          Dica: você pode colar textos formatados diretamente no editor.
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
