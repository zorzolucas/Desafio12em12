import sharp from 'sharp';
import { AppError, COVER_HEIGHT, COVER_WIDTH } from '@12for12/shared';

const ACCEPTED = new Set(['jpeg', 'png', 'webp']);

/**
 * Normaliza a capa enviada: 600x900, WebP, sem metadados (o sharp descarta
 * EXIF por padrão). O navegador já manda recortada em 2:3; o resize garante.
 */
export async function processCover(input: Uint8Array): Promise<{ data: Uint8Array; contentType: string }> {
  let format: string | undefined;
  try {
    format = (await sharp(input).metadata()).format;
  } catch {
    throw new AppError('UNSUPPORTED_FILE', 'Não consegui ler essa imagem');
  }
  if (!format || !ACCEPTED.has(format)) {
    throw new AppError('UNSUPPORTED_FILE', 'Envie uma imagem JPG, PNG ou WebP');
  }
  try {
    const out = await sharp(input, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize(COVER_WIDTH, COVER_HEIGHT, { fit: 'cover', position: 'centre' })
      .webp({ quality: 82 })
      .toBuffer();
    return { data: new Uint8Array(out), contentType: 'image/webp' };
  } catch {
    throw new AppError('UNSUPPORTED_FILE', 'Não consegui processar essa imagem');
  }
}
