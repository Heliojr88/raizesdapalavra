import { Node, mergeAttributes } from '@tiptap/core';

/**
 * Custom editorial block node for Scripture highlights, Reflection prompts, and Prayer blocks.
 * Renders identically inside TipTap and on the public reading page.
 */
export const EditorialBlock = Node.create({
  name: 'editorialBlock',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      blockType: {
        default: 'reflection',
        parseHTML: (el) => el.getAttribute('data-block-type') || 'reflection',
        renderHTML: (attrs) => ({
          'data-block-type': attrs.blockType,
          class: `editorial-block editorial-block-${attrs.blockType}`,
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-block-type]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes), 0];
  },
});

/**
 * Responsive multi-image gallery block.
 */
export const EditorialGallery = Node.create({
  name: 'editorialGallery',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      images: {
        default: [] as Array<{ src: string; alt: string }>,
        parseHTML: (el) => {
          const imgs = Array.from(el.querySelectorAll('img'));
          return imgs.map((img) => ({
            src: img.getAttribute('src') || '',
            alt: img.getAttribute('alt') || '',
          }));
        },
        renderHTML: () => ({}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-gallery]' }];
  },

  renderHTML({ node }) {
    const imgs = (node.attrs.images as Array<{ src: string; alt: string }>) || [];
    return [
      'div',
      { 'data-gallery': 'true', class: 'editorial-gallery' },
      ...imgs.map((img) => [
        'img',
        { src: img.src, alt: img.alt || 'Imagem da galeria', loading: 'lazy' },
      ]),
    ];
  },
});

/**
 * Spotify embed node (tracks, albums, playlists, episodes).
 */
export const SpotifyEmbed = Node.create({
  name: 'spotifyEmbed',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      src: {
        default: '',
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-spotify]' }];
  },

  renderHTML({ node }) {
    const src = String(node.attrs.src || '');
    return [
      'div',
      { 'data-spotify': 'true' },
      [
        'iframe',
        {
          src,
          width: '100%',
          height: '152',
          frameborder: '0',
          allow: 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture',
          loading: 'lazy',
          style: 'border-radius:12px',
          title: 'Player do Spotify',
        },
      ],
    ];
  },
});

export function toSpotifyEmbedUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (!parsed.hostname.includes('open.spotify.com')) return null;
    const cleanPath = parsed.pathname.replace(/^\/intl-[a-z]{2}\//, '/');
    if (cleanPath.startsWith('/embed/')) return `https://open.spotify.com${cleanPath}`;
    return `https://open.spotify.com/embed${cleanPath}`;
  } catch {
    return null;
  }
}
