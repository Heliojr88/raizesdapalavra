import { auth } from './firebase.ts';

export const MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MB raw limit before compression
export const MAX_FINAL_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB final upload limit
export const MAX_IMAGE_DIMENSION = 1600;
export const COMPRESS_QUALITY = 0.86;

const BASE64_IMAGE_REGEX = /data\s*:\s*image\//i;

export function formatMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB';
}

export function containsBase64Image(value?: string | null): boolean {
  if (!value) return false;
  return BASE64_IMAGE_REGEX.test(value);
}

const IMAGE_EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  pjpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
};

export function normalizeImageMime(rawMime: string, filename = ''): string {
  const clean = (rawMime || '').split(';')[0]?.trim().toLowerCase() || '';
  if (clean === 'image/jpg' || clean === 'image/pjpeg') return 'image/jpeg';
  if (clean === 'image/x-png') return 'image/png';
  if (clean === 'image/x-ms-bmp') return 'image/bmp';
  if (clean && clean !== 'application/octet-stream') return clean;
  const extMatch = /\.([a-z0-9]+)$/i.exec(filename.trim());
  const ext = extMatch?.[1]?.toLowerCase() || '';
  return IMAGE_EXT_TO_MIME[ext] || clean;
}

export function isSvgMimeOrName(mime: string, filename = ''): boolean {
  const cleanMime = mime.trim().toLowerCase();
  const cleanName = filename.trim().toLowerCase();
  return cleanMime === 'image/svg+xml' || cleanMime.includes('svg') || cleanName.endsWith('.svg');
}

export interface UploadImageResult {
  asset: {
    id: number;
    url: string;
    altText: string;
    filename: string;
    mimeType: string;
    width: number;
    height: number;
    sizeBytes: number;
    folder: string;
  };
  pendingGcs: boolean;
}

/**
 * Validates and compresses an image file in the browser prior to upload.
 * - Rejects non-image/* files and blocks SVG (XSS protection).
 * - Rejects raw files larger than 20 MB with explicit size feedback.
 * - Compresses JPG/PNG/WebP/AVIF via <canvas> (max 1600px, quality 0.86).
 * - Skips <canvas> for animated GIF (image/gif) so frames are preserved.
 * - Enforces final <= 10 MB limit before upload.
 */
export async function validateAndOptimizeImageFile(file: File): Promise<File> {
  const rawMime = normalizeImageMime(file.type || '', file.name || '');

  if (isSvgMimeOrName(rawMime, file.name)) {
    throw new Error('Arquivos SVG não são permitidos por segurança. Envie JPG, PNG, WebP, GIF animado ou AVIF.');
  }

  if (!rawMime.startsWith('image/')) {
    throw new Error(
      `O arquivo "${file.name || 'selecionado'}" não é uma imagem válida (tipo recebido: "${file.type || 'desconhecido'}"). Envie JPG, PNG, WebP, GIF ou AVIF.`,
    );
  }

  if (file.size === 0) {
    throw new Error(`O arquivo "${file.name || 'imagem'}" está vazio.`);
  }

  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error(
      `A imagem "${file.name || 'selecionada'}" tem ${formatMb(file.size)}, acima do limite máximo de ${formatMb(MAX_RAW_IMAGE_BYTES)}.`,
    );
  }

  // Keep animated GIF untouched so no frames or animation timing are lost
  if (rawMime === 'image/gif') {
    if (file.size > MAX_FINAL_IMAGE_BYTES) {
      throw new Error(
        `O GIF "${file.name || 'imagem'}" tem ${formatMb(file.size)}, acima do limite final de ${formatMb(MAX_FINAL_IMAGE_BYTES)} para envio.`,
      );
    }
    return file;
  }

  // Compress raster image in <canvas> (max 1600 px on longest side, quality 0.86)
  let optimized: File = file;
  try {
    const img = await loadImageFromFile(file);
    const { width, height } = img;
    const longestSide = Math.max(width, height);
    const scale = longestSide > MAX_IMAGE_DIMENSION ? MAX_IMAGE_DIMENSION / longestSide : 1;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, targetW, targetH);

      // Prefer WebP (preserves transparency & compresses well); fall back to JPEG
      let blob = await canvasToBlob(canvas, 'image/webp', COMPRESS_QUALITY);
      let outMime = 'image/webp';
      let outExt = 'webp';

      if (!blob || blob.type !== 'image/webp') {
        blob = await canvasToBlob(canvas, 'image/jpeg', COMPRESS_QUALITY);
        outMime = 'image/jpeg';
        outExt = 'jpg';
      }

      if (blob) {
        const shouldUseCompressed = scale < 1 || blob.size < file.size || rawMime === 'image/bmp' || rawMime === 'image/tiff';
        if (shouldUseCompressed) {
          const baseName = (file.name || 'imagem').replace(/\.[^.]+$/, '') || 'imagem';
          optimized = new File([blob], `${baseName}.${outExt}`, {
            type: outMime,
            lastModified: Date.now(),
          });
        }
      }
    }
  } catch (canvasErr) {
    console.warn('[imageUpload] Não foi possível recomprimir via <canvas>; usando arquivo original.', {
      name: file.name,
      type: file.type,
      size: file.size,
      canvasErr,
    });
    // If browser cannot decode into <canvas>, fall back to original file only if backend supports it
  }

  if (optimized.size > MAX_FINAL_IMAGE_BYTES) {
    throw new Error(
      `Após compressão, a imagem "${file.name || 'selecionada'}" ficou com ${formatMb(optimized.size)}, acima do limite final de ${formatMb(MAX_FINAL_IMAGE_BYTES)}.`,
    );
  }

  return optimized;
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Falha ao ler dimensões da imagem.'));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Safely converts a data:image/... URI into a File without relying on fetch() (CSP-safe).
 */
export function dataUrlToImageFile(dataUrl: string, index = 1): File {
  const trimmed = dataUrl.trim();
  const match = /^data:(image\/[a-zA-Z0-9.+-]+)(;[^,]*)?,([\s\S]*)$/i.exec(trimmed);
  if (!match) {
    throw new Error(
      `Formato de imagem embutida inválido (início: "${trimmed.slice(0, 40)}").`,
    );
  }
  const rawMime = match[1].toLowerCase();
  const params = (match[2] || '').toLowerCase();
  const payload = match[3] || '';

  if (isSvgMimeOrName(rawMime)) {
    throw new Error('Imagens SVG embutidas não são permitidas por segurança.');
  }

  const normalizedMime = normalizeImageMime(rawMime);
  if (!payload.trim()) {
    throw new Error(`A imagem embutida (${normalizedMime}) não contém dados.`);
  }

  let bytes: Uint8Array<ArrayBuffer>;
  try {
    if (params.includes(';base64')) {
      let cleanBase64 = payload.replace(/\s+/g, '');
      if (cleanBase64.includes('%')) {
        try {
          cleanBase64 = decodeURIComponent(cleanBase64);
        } catch {
          // keep original if not valid percent-encoding
        }
      }
      // Normalize URL-safe Base64 and restore missing padding
      cleanBase64 = cleanBase64.replace(/-/g, '+').replace(/_/g, '/');
      const remainder = cleanBase64.length % 4;
      if (remainder === 2) cleanBase64 += '==';
      else if (remainder === 3) cleanBase64 += '=';
      else if (remainder === 1) {
        throw new Error('Comprimento Base64 corrompido.');
      }

      const binary = atob(cleanBase64);
      const buffer = new ArrayBuffer(binary.length);
      bytes = new Uint8Array(buffer);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
    } else {
      const decoded = decodeURIComponent(payload);
      const buffer = new ArrayBuffer(decoded.length);
      bytes = new Uint8Array(buffer);
      for (let i = 0; i < decoded.length; i++) {
        bytes[i] = decoded.charCodeAt(i) & 0xff;
      }
    }
  } catch (err) {
    console.error('[imageUpload] Falha ao converter data:image/... para Blob/File:', {
      mime: normalizedMime,
      params,
      payloadLength: payload.length,
      err,
    });
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Falha ao converter imagem colada (${normalizedMime}) em arquivo: ${detail}`);
  }

  if (bytes.byteLength === 0) {
    throw new Error(`A imagem colada (${normalizedMime}) resultou em um arquivo vazio (0 bytes).`);
  }

  const extMap: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'image/bmp': 'bmp',
  };
  const ext = extMap[normalizedMime] || 'png';

  return new File([bytes], `colada-${Date.now()}-${index}.${ext}`, {
    type: normalizedMime,
    lastModified: Date.now(),
  });
}

/**
 * Uploads an image via XMLHttpRequest to /api/admin/media/upload so real 0-100% progress
 * is reported while keeping Firebase ID token authentication intact.
 */
export async function uploadImageWithProgress(
  file: File,
  options: {
    folder: 'posts' | 'capas' | 'reflexoes' | 'artigos' | 'galerias';
    altText?: string;
    onProgress?: (percent: number) => void;
  },
): Promise<UploadImageResult> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    const authErr = new Error('Usuário não autenticado ou sessão expirada. Entre novamente com sua conta Google.');
    console.error('[imageUpload] Upload abortado:', authErr.message);
    throw authErr;
  }

  let token: string;
  try {
    token = await user.getIdToken();
  } catch (err) {
    console.error('[imageUpload] Falha ao obter token de autenticação Firebase:', err);
    throw new Error(
      `Falha ao validar sua sessão (${err instanceof Error ? err.message : 'erro desconhecido'}). Faça login novamente.`,
    );
  }

  const fd = new FormData();
  fd.append('file', file);
  fd.append('folder', options.folder);
  fd.append('altText', (options.altText || file.name.replace(/\.[^.]+$/, '') || 'Imagem do estudo').slice(0, 300));

  return new Promise<UploadImageResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/admin/media/upload', true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.min(99, Math.max(1, Math.round((evt.loaded / evt.total) * 100)));
        options.onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>;
      } catch {
        // leave empty; fallback below includes snippet of responseText
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        options.onProgress?.(100);
        resolve(json as unknown as UploadImageResult);
      } else {
        const rawSnippet = (xhr.responseText || '').replace(/\s+/g, ' ').trim().slice(0, 180);
        const serverMsg = typeof json.error === 'string' && json.error.trim() ? json.error.trim() : '';
        const errMsg = serverMsg
          ? `HTTP ${xhr.status}: ${serverMsg}`
          : xhr.status === 413
            ? 'HTTP 413: A imagem excede o limite permitido de 10 MB.'
            : xhr.status === 401 || xhr.status === 403
              ? `HTTP ${xhr.status}: Sem permissão para enviar imagens. Verifique sua sessão.`
              : `Falha no envio da imagem (HTTP ${xhr.status})${rawSnippet ? `: ${rawSnippet}` : '.'}`;

        console.error('[imageUpload] Servidor rejeitou o upload:', {
          status: xhr.status,
          folder: options.folder,
          filename: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          response: rawSnippet,
        });
        reject(new Error(errMsg));
      }
    };

    xhr.onerror = () => {
      console.error('[imageUpload] Erro de rede ou CORS no upload:', {
        folder: options.folder,
        filename: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        status: xhr.status,
      });
      reject(
        new Error(
          'Falha de rede ou CORS ao enviar para /api/admin/media/upload. Verifique sua conexão e o console do navegador.',
        ),
      );
    };

    xhr.onabort = () => {
      console.warn('[imageUpload] Upload cancelado:', { filename: file.name, folder: options.folder });
      reject(new Error('O envio da imagem foi cancelado.'));
    };

    xhr.send(fd);
  });
}
