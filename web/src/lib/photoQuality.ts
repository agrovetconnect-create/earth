export interface PhotoQualityAssessment {
  ok: boolean;
  blockingError: string | null;
  warnings: string[];
  width: number | null;
  height: number | null;
}

const MAX_PHOTO_BYTES = 10_000_000;
const MIN_RECOMMENDED_PX = 400;

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image could not be decoded in this browser.'));
    img.src = dataUrl;
  });
}

/**
 * Lightweight, non-blocking photo quality assessment.
 *
 * Hard failures (empty, > 10 MB, corrupt data) block submission with a clear reason.
 * Soft quality observations (low resolution, dark exposure, washed-out lighting,
 * very flat/blurry contrast) produce actionable warnings so the user can choose
 * to retake or keep the photograph.
 */
export async function evaluatePhotoQuality(
  fileSizeBytes: number,
  previewUri: string,
  mimeType: string
): Promise<PhotoQualityAssessment> {
  if (fileSizeBytes <= 0 || fileSizeBytes > MAX_PHOTO_BYTES) {
    return {
      ok: false,
      blockingError: 'Photo must be between 1 byte and 10 MB.',
      warnings: [],
      width: null,
      height: null,
    };
  }

  if (mimeType === 'image/heic') {
    // Most Chromium browsers cannot render HEIC onto canvas natively; accept cleanly.
    return {
      ok: true,
      blockingError: null,
      warnings: [],
      width: null,
      height: null,
    };
  }

  try {
    const img = await loadImage(previewUri);
    const width = img.naturalWidth || 0;
    const height = img.naturalHeight || 0;

    if (width === 0 || height === 0) {
      return {
        ok: false,
        blockingError: 'The selected image appears empty or unreadable.',
        warnings: [],
        width: null,
        height: null,
      };
    }

    const warnings: string[] = [];
    if (width < MIN_RECOMMENDED_PX || height < MIN_RECOMMENDED_PX) {
      warnings.push(
        `Low resolution (${width}×${height} px). Closer, sharper photos (${MIN_RECOMMENDED_PX}px+) help visual identification.`
      );
    }

    try {
      const sampleW = 64;
      const sampleH = 64;
      const canvas = document.createElement('canvas');
      canvas.width = sampleW;
      canvas.height = sampleH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, sampleW, sampleH);
        const pixels = ctx.getImageData(0, 0, sampleW, sampleH).data;
        let sum = 0;
        let sumSq = 0;
        const total = sampleW * sampleH;
        for (let i = 0; i < pixels.length; i += 4) {
          const lum = 0.2126 * pixels[i]! + 0.7152 * pixels[i + 1]! + 0.0722 * pixels[i + 2]!;
          sum += lum;
          sumSq += lum * lum;
        }
        const mean = sum / total;
        const variance = Math.max(0, sumSq / total - mean * mean);
        const stdDev = Math.sqrt(variance);

        if (mean < 28) {
          warnings.push('Photo looks very dark. Try natural daylight or move out of heavy shadow.');
        } else if (mean > 240) {
          warnings.push('Photo looks overexposed or washed out. Avoid direct glare on the rock surface.');
        }
        if (stdDev < 14) {
          warnings.push('Surface contrast looks very low or blurry. Try refocusing closer on the texture.');
        }
      }
    } catch {
      // Canvas pixel inspection is best-effort and never blocks upload
    }

    return {
      ok: true,
      blockingError: null,
      warnings,
      width,
      height,
    };
  } catch {
    return {
      ok: false,
      blockingError: 'The selected file could not be decoded as a valid image.',
      warnings: [],
      width: null,
      height: null,
    };
  }
}
