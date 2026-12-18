import { COVER_HEIGHT, COVER_WIDTH, MAX_SOURCE_FILE_BYTES } from '@12for12/shared';

export type PixelArea = { x: number; y: number; width: number; height: number };

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];

/** Validação no navegador antes de abrir o recorte. */
export function checkSourceFile(file: File): string | null {
  if (!ACCEPTED.includes(file.type)) return 'Escolha uma imagem JPG, PNG ou WebP.';
  if (file.size > MAX_SOURCE_FILE_BYTES) return 'A imagem passa de 5 MB. Escolha uma menor.';
  return null;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não consegui abrir essa imagem.'));
    img.src = src;
  });
}

/**
 * Recorta a área escolhida e já exporta em 600x900 WebP: o envio fica em
 * centenas de KB, bem abaixo do limite de 4,5 MB das funções da Vercel.
 */
export async function cropToFile(src: string, area: PixelArea): Promise<File> {
  const img = await loadImage(src);
  const canvas = document.createElement('canvas');
  canvas.width = COVER_WIDTH;
  canvas.height = COVER_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Seu navegador não conseguiu recortar a imagem.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, area.x, area.y, area.width, area.height, 0, 0, COVER_WIDTH, COVER_HEIGHT);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
  if (!blob) throw new Error('Seu navegador não conseguiu gerar a imagem.');
  return new File([blob], 'capa.webp', { type: blob.type || 'image/webp' });
}
