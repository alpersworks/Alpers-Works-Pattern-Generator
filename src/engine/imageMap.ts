import type { ImageLuminanceGrid, ImageMapConfig, TopologyType } from './types';

const TOPOLOGY_MIN_SPACING_FACTOR: Record<TopologyType, number> = {
  hexagonal: 1.0,
  square_grid: 1.0,
  staggered_matrix: 0.86,
  diamond_matrix: 0.95,
  wave_flow: 0.92,
  vortex: 0.95,
  fibonacci: 0.92,
  concentric_radial: 0.96,
  diagonal_stripes: 0.88,
  sine_interference: 0.85,
  sunburst_rays: 0.9,
  organic_voronoi: 0.68,
};

/**
 * Computes a clean, photo-readable halftone pitch for the given panel dimensions
 * (targeting ~3,500–4,000 shapes while respecting material thickness).
 */
export function computeIdealHalftonePitch(
  panelW: number,
  panelH: number,
  materialThickness: number
): number {
  const area = Math.max(1000, panelW * panelH);
  const targetShapes = 3600;
  const rawPitch = Math.sqrt(area / (targetShapes * 0.866));
  const minSafePitch = Math.max(8, Math.ceil(materialThickness * 2.5 + 4));
  const maxSliderPitch = Math.min(300, Math.max(80, Math.round(Math.max(panelW, panelH) / 16)));
  return Math.max(minSafePitch, Math.min(maxSliderPitch, Math.round(rawPitch)));
}

/**
 * Computes the maximum non-overlapping Core Scale for halftone mode given the active
 * pitch, motif bounding radius, sheet thickness, and lattice topology.
 */
export function computeSafeHalftoneScale(
  pitch: number,
  unitBoundingRadius: number,
  materialThickness: number,
  topology: TopologyType
): number {
  const factor = TOPOLOGY_MIN_SPACING_FACTOR[topology] ?? 0.92;
  const effectivePitch = Math.max(5, pitch) * factor;
  const safeBridge = Math.max(materialThickness + 0.5, effectivePitch * 0.12);
  const maxDiameter = Math.max(2, effectivePitch - safeBridge);
  const rawScale = maxDiameter / Math.max(1, unitBoundingRadius * 2);
  // Floor to 0.05 slider step to preserve DFM safe bridge clearance
  const stepped = Math.floor(rawScale * 20) / 20;
  return Number(Math.max(0.2, Math.min(2.2, stepped)).toFixed(2));
}

/**
 * Loads an image File into a compact normalized 0..1 grayscale luminance grid
 * for real-time halftone modulation without blocking the main thread.
 */
export function loadImageLuminanceGrid(
  file: File,
  maxResolution = 240
): Promise<ImageLuminanceGrid> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('Failed to decode image'));
      img.onload = () => {
        const aspect = img.width / Math.max(1, img.height);
        let width = maxResolution;
        let height = Math.round(maxResolution / aspect);
        if (height > maxResolution) {
          height = maxResolution;
          width = Math.round(maxResolution * aspect);
        }
        width = Math.max(8, width);
        height = Math.max(8, height);

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas 2D unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const pixels = ctx.getImageData(0, 0, width, height).data;
        const data = new Float32Array(width * height);

        for (let i = 0; i < width * height; i++) {
          const r = pixels[i * 4];
          const g = pixels[i * 4 + 1];
          const b = pixels[i * 4 + 2];
          const a = pixels[i * 4 + 3] / 255;
          // Perceptual sRGB luminance composited on white
          const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
          data[i] = lum * a + (1 - a);
        }

        resolve({ width, height, data, dataUrl });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Bilinear sample of the luminance grid at normalized (u, v) in [0, 1],
 * applying user Contrast and Invert settings.
 * Returns modulation intensity in [0, 1] where darker pixels produce larger shapes by default (invert=false).
 */
export function sampleImageModulation(
  grid: ImageLuminanceGrid,
  u: number,
  v: number,
  config: ImageMapConfig
): number {
  const cu = Math.max(0, Math.min(1, u));
  const cv = Math.max(0, Math.min(1, v));

  const fx = cu * (grid.width - 1);
  const fy = cv * (grid.height - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(grid.width - 1, x0 + 1);
  const y1 = Math.min(grid.height - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const w = grid.width;
  const l00 = grid.data[y0 * w + x0];
  const l10 = grid.data[y0 * w + x1];
  const l01 = grid.data[y1 * w + x0];
  const l11 = grid.data[y1 * w + x1];

  const top = l00 + (l10 - l00) * tx;
  const bottom = l01 + (l11 - l01) * tx;
  let lum = top + (bottom - top) * ty;

  // Apply contrast around 0.5 midpoint
  lum = (lum - 0.5) * config.contrast + 0.5;
  lum = Math.max(0, Math.min(1, lum));

  // Default: darker regions produce larger openings (classic halftone), invert flips it
  return config.invert ? lum : 1 - lum;
}
