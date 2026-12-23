import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { Storage } from '@google-cloud/storage';

export interface StoredMediaResult {
  storageProvider: 'gcs' | 'local-preview';
  storageKey: string;
  url: string;
  responsiveUrls: { lg: string; md: string; sm: string };
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
]);

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export const LOCAL_PREVIEW_DIR = path.resolve(process.cwd(), 'uploads');

export function getMediaBucketName(): string {
  return (process.env['GCS_MEDIA_BUCKET_NAME'] || process.env['GCS_BUCKET_NAME'] || '').trim();
}

export function getBackupBucketName(): string {
  return (process.env['GCS_BACKUP_BUCKET_NAME'] || '').trim();
}

export function isGcsConfigured(): boolean {
  return Boolean(getMediaBucketName());
}

export function getGcsStatus() {
  const mediaBucket = getMediaBucketName();
  const backupBucket = getBackupBucketName();
  const publicBase = process.env['GCS_PUBLIC_BASE_URL']?.trim() || '';
  const isProd = process.env['NODE_ENV'] === 'production';
  return {
    configured: Boolean(mediaBucket),
    bucketName: mediaBucket || null,
    mediaBucketName: mediaBucket || null,
    backupBucketName: backupBucket || null,
    backupConfigured: Boolean(backupBucket),
    productionLocalUploadBlocked: isProd && !mediaBucket,
    publicBaseUrl: publicBase || (mediaBucket ? `https://storage.googleapis.com/${mediaBucket}` : null),
  };
}

function validateMagicBytes(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  // JPEG
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  // PNG
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
  // GIF
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) return 'image/gif';
  // WebP
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  // AVIF (ftyp box)
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') return 'image/avif';
  return null;
}

function sanitizeFolder(folder: string): 'capas' | 'reflexoes' | 'artigos' | 'galerias' | 'posts' {
  if (folder === 'capas' || folder === 'reflexoes' || folder === 'galerias' || folder === 'posts') return folder;
  return 'artigos';
}

export async function processAndStoreImage(
  buffer: Buffer,
  declaredMime: string,
  folderInput: string,
): Promise<StoredMediaResult> {
  if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('O arquivo deve ter entre 1 byte e 10 MB.');
  }

  const rawDeclared = (declaredMime || '').split(';')[0]?.trim().toLowerCase() || '';
  if (rawDeclared === 'image/svg+xml' || rawDeclared.includes('svg')) {
    throw new Error('Arquivos SVG não são permitidos por segurança. Envie JPG, PNG, WebP, GIF animado ou AVIF.');
  }

  const normalizedDeclared =
    rawDeclared === 'image/jpg' || rawDeclared === 'image/pjpeg'
      ? 'image/jpeg'
      : rawDeclared === 'image/x-png'
        ? 'image/png'
        : rawDeclared;

  const detectedMime = validateMagicBytes(buffer);
  const declaredOk =
    !normalizedDeclared ||
    normalizedDeclared === 'application/octet-stream' ||
    ALLOWED_MIME_TYPES.has(normalizedDeclared);

  if (!detectedMime || !ALLOWED_MIME_TYPES.has(detectedMime) || !declaredOk) {
    throw new Error(
      `Formato de imagem inválido (declarado: "${rawDeclared || 'vazio'}", detectado: "${detectedMime || 'desconhecido'}"). Envie JPG, PNG, WebP, GIF ou AVIF.`,
    );
  }

  const folder = sanitizeFolder(folderInput);
  const id = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const bucketName = getMediaBucketName();

  // Preserve animated GIFs intact (skip WebP conversion so no animation frames are lost)
  if (detectedMime === 'image/gif') {
    const meta = await sharp(buffer).metadata().catch(() => ({ width: 0, height: 0 }));
    const gifKey = `${folder}/${id}.gif`;

    if (bucketName) {
      const storage = new Storage();
      const bucket = storage.bucket(bucketName);
      const baseUrl = (process.env['GCS_PUBLIC_BASE_URL']?.trim() || `https://storage.googleapis.com/${bucketName}`).replace(/\/+$/, '');

      await bucket.file(gifKey).save(buffer, {
        metadata: {
          contentType: 'image/gif',
          cacheControl: 'public, max-age=31536000, immutable',
        },
        resumable: false,
      });

      const gifUrl = `${baseUrl}/${gifKey}`;
      return {
        storageProvider: 'gcs',
        storageKey: gifKey,
        url: gifUrl,
        responsiveUrls: { lg: gifUrl, md: gifUrl, sm: gifUrl },
        mimeType: 'image/gif',
        sizeBytes: buffer.length,
        width: meta.width || 0,
        height: meta.height || 0,
      };
    }

    if (process.env['NODE_ENV'] === 'production') {
      throw new Error(
        'Armazenamento permanente não configurado em produção. Configure GCS_MEDIA_BUCKET_NAME (bucket raizes-na-palavra-media) antes de enviar imagens.',
      );
    }

    const targetDir = path.resolve(LOCAL_PREVIEW_DIR, folder);
    if (!targetDir.startsWith(LOCAL_PREVIEW_DIR + path.sep)) {
      throw new Error('Diretório de mídia inválido.');
    }
    await fs.mkdir(targetDir, { recursive: true });
    await fs.writeFile(path.resolve(LOCAL_PREVIEW_DIR, gifKey), buffer);

    const previewUrl = `/media-preview/${gifKey}`;
    return {
      storageProvider: 'local-preview',
      storageKey: gifKey,
      url: previewUrl,
      responsiveUrls: { lg: previewUrl, md: previewUrl, sm: previewUrl },
      mimeType: 'image/gif',
      sizeBytes: buffer.length,
      width: meta.width || 0,
      height: meta.height || 0,
    };
  }

  // Convert and compress raster images into responsive WebP variants
  const largePipeline = sharp(buffer).rotate().resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 82 });
  const { data: lgBuffer, info: lgInfo } = await largePipeline.toBuffer({ resolveWithObject: true });

  const mdBuffer = await sharp(buffer).rotate().resize({ width: 960, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
  const smBuffer = await sharp(buffer).rotate().resize({ width: 480, withoutEnlargement: true }).webp({ quality: 76 }).toBuffer();

  const lgKey = `${folder}/${id}-lg.webp`;
  const mdKey = `${folder}/${id}-md.webp`;
  const smKey = `${folder}/${id}-sm.webp`;

  if (bucketName) {
    const storage = new Storage();
    const bucket = storage.bucket(bucketName);
    const baseUrl = (process.env['GCS_PUBLIC_BASE_URL']?.trim() || `https://storage.googleapis.com/${bucketName}`).replace(/\/+$/, '');

    await Promise.all([
      bucket.file(lgKey).save(lgBuffer, {
        metadata: {
          contentType: 'image/webp',
          cacheControl: 'public, max-age=31536000, immutable',
        },
        resumable: false,
      }),
      bucket.file(mdKey).save(mdBuffer, {
        metadata: {
          contentType: 'image/webp',
          cacheControl: 'public, max-age=31536000, immutable',
        },
        resumable: false,
      }),
      bucket.file(smKey).save(smBuffer, {
        metadata: {
          contentType: 'image/webp',
          cacheControl: 'public, max-age=31536000, immutable',
        },
        resumable: false,
      }),
    ]);

    return {
      storageProvider: 'gcs',
      storageKey: lgKey,
      url: `${baseUrl}/${lgKey}`,
      responsiveUrls: {
        lg: `${baseUrl}/${lgKey}`,
        md: `${baseUrl}/${mdKey}`,
        sm: `${baseUrl}/${smKey}`,
      },
      mimeType: 'image/webp',
      sizeBytes: lgBuffer.length,
      width: lgInfo.width,
      height: lgInfo.height,
    };
  }

  // NEVER persist permanent media uploads to ephemeral local disk in production!
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error(
      'Armazenamento permanente não configurado em produção. Configure GCS_MEDIA_BUCKET_NAME (bucket raizes-na-palavra-media) antes de enviar imagens.',
    );
  }

  // Explicitly marked local preview storage ONLY while GCS_MEDIA_BUCKET_NAME is pending setup in dev/test
  const targetDir = path.resolve(LOCAL_PREVIEW_DIR, folder);
  if (!targetDir.startsWith(LOCAL_PREVIEW_DIR + path.sep)) {
    throw new Error('Diretório de mídia inválido.');
  }
  await fs.mkdir(targetDir, { recursive: true });

  await Promise.all([
    fs.writeFile(path.resolve(LOCAL_PREVIEW_DIR, lgKey), lgBuffer),
    fs.writeFile(path.resolve(LOCAL_PREVIEW_DIR, mdKey), mdBuffer),
    fs.writeFile(path.resolve(LOCAL_PREVIEW_DIR, smKey), smBuffer),
  ]);

  return {
    storageProvider: 'local-preview',
    storageKey: lgKey,
    url: `/media-preview/${lgKey}`,
    responsiveUrls: {
      lg: `/media-preview/${lgKey}`,
      md: `/media-preview/${mdKey}`,
      sm: `/media-preview/${smKey}`,
    },
    mimeType: 'image/webp',
    sizeBytes: lgBuffer.length,
    width: lgInfo.width,
    height: lgInfo.height,
  };
}

export async function deleteStoredImage(storageProvider: string, storageKey: string, responsiveUrlsJson: string): Promise<void> {
  const keys = [storageKey];
  try {
    const parsed = JSON.parse(responsiveUrlsJson) as Record<string, string>;
    if (parsed.md) keys.push(parsed.md.replace(/^\/media-preview\//, '').replace(/^https?:\/\/[^/]+\//, ''));
    if (parsed.sm) keys.push(parsed.sm.replace(/^\/media-preview\//, '').replace(/^https?:\/\/[^/]+\//, ''));
  } catch {
    // ignore malformed metadata
  }
  const uniqueKeys = [...new Set(keys.filter(Boolean))];

  if (storageProvider === 'gcs') {
    const bucketName = getMediaBucketName();
    if (!bucketName) return;
    const storage = new Storage();
    const bucket = storage.bucket(bucketName);
    await Promise.allSettled(uniqueKeys.map((k) => bucket.file(k).delete({ ignoreNotFound: true })));
    return;
  }

  for (const key of uniqueKeys) {
    const resolved = path.resolve(LOCAL_PREVIEW_DIR, key);
    if (resolved.startsWith(LOCAL_PREVIEW_DIR + path.sep)) {
      await fs.unlink(resolved).catch(() => undefined);
    }
  }
}
