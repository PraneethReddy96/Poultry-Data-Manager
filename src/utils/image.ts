export interface CompressedImage {
  dataUrl: string;
  sizeBytes: number;
  originalName: string;
}

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_DIMENSION = 1280;
const JPEG_QUALITY = 0.78;
const MAX_FINAL_BYTES = 5 * 1024 * 1024;
const MAX_RAW_BYTES = 50 * 1024 * 1024; // Guard against absurd raw files before decode

function dataUrlByteLength(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  if (idx === -1) return 0;
  const base64 = dataUrl.slice(idx + 1);
  return Math.floor((base64.length * 3) / 4);
}

function fitDimensions(width: number, height: number): { width: number; height: number } {
  if (width <= MAX_DIMENSION && height <= MAX_DIMENSION) {
    return { width, height };
  }
  const scale = Math.min(MAX_DIMENSION / width, MAX_DIMENSION / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function encodeCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  watermarkText?: string
): string {
  const target = fitDimensions(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = target.width;
  canvas.height = target.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('READ_FAILED');
  ctx.drawImage(source, 0, 0, target.width, target.height);

  if (watermarkText) {
    const fontSize = Math.max(14, Math.round(target.width * 0.028));
    const pad = Math.round(fontSize * 0.65);
    const barHeight = fontSize + pad * 2;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(0, target.height - barHeight, target.width, barHeight);
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText(watermarkText, pad, target.height - barHeight / 2);
  }

  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  // Release canvas backing memory promptly on low-RAM phones
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl;
}

function loadViaObjectUrl(file: File, watermarkText?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('READ_FAILED'));
    };
    img.onload = () => {
      try {
        const dataUrl = encodeCanvas(
          img,
          img.naturalWidth || img.width,
          img.naturalHeight || img.height,
          watermarkText
        );
        resolve(dataUrl);
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.src = objectUrl;
  });
}

/**
 * Resizes and compresses phone photos on the client so uploads stay fast
 * on farm mobile networks (~100-280 KB per photo) and avoid OOM crashes
 * on budget Android phones when handling 50-108 MP gallery photos.
 */
export async function compressImageFile(
  file: File,
  options?: { watermarkText?: string }
): Promise<CompressedImage> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('INVALID_TYPE');
  }
  if (file.size > MAX_RAW_BYTES) {
    throw new Error('TOO_LARGE');
  }

  const watermarkText = options?.watermarkText;
  let dataUrl: string;
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        resizeWidth: MAX_DIMENSION,
        resizeQuality: 'medium',
        imageOrientation: 'from-image',
      });
      try {
        dataUrl = encodeCanvas(bitmap, bitmap.width, bitmap.height, watermarkText);
      } finally {
        bitmap.close();
      }
    } catch {
      dataUrl = await loadViaObjectUrl(file, watermarkText);
    }
  } else {
    dataUrl = await loadViaObjectUrl(file, watermarkText);
  }

  const sizeBytes = dataUrlByteLength(dataUrl);
  if (sizeBytes === 0) throw new Error('READ_FAILED');
  if (sizeBytes > MAX_FINAL_BYTES) throw new Error('TOO_LARGE');

  return {
    dataUrl,
    sizeBytes,
    originalName: file.name,
  };
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
