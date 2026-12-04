import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
const EMBLEM_PGM_PATH = path.resolve(process.cwd(), 'scripts', 'logo-emblem.pgm');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([lenBuf, combined, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function loadPgmMask(filePath) {
  const buf = fs.readFileSync(filePath);
  let pos = 0;
  const tokens = [];
  while (tokens.length < 4 && pos < buf.length) {
    while (pos < buf.length && (buf[pos] <= 32 || buf[pos] === 35)) {
      if (buf[pos] === 35) {
        while (pos < buf.length && buf[pos] !== 10) pos++;
      } else {
        pos++;
      }
    }
    const start = pos;
    while (pos < buf.length && buf[pos] > 32 && buf[pos] !== 35) pos++;
    if (pos > start) {
      tokens.push(buf.slice(start, pos).toString('ascii'));
    }
  }
  if (tokens[0] !== 'P5') {
    throw new Error(`Unsupported PGM format: ${tokens[0]}`);
  }
  // Skip single whitespace byte after maxval
  pos++;
  const width = parseInt(tokens[1], 10);
  const height = parseInt(tokens[2], 10);
  const data = buf.slice(pos, pos + width * height);
  return { width, height, data };
}

function sampleMaskBilinear(mask, u, v) {
  if (u < 0 || v < 0 || u > 1 || v > 1) return 0;
  const fx = u * (mask.width - 1);
  const fy = v * (mask.height - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(mask.width - 1, x0 + 1);
  const y1 = Math.min(mask.height - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const v00 = mask.data[y0 * mask.width + x0] / 255;
  const v10 = mask.data[y0 * mask.width + x1] / 255;
  const v01 = mask.data[y1 * mask.width + x0] / 255;
  const v11 = mask.data[y1 * mask.width + x1] / 255;

  const top = v00 + (v10 - v00) * tx;
  const bot = v01 + (v11 - v01) * tx;
  return top + (bot - top) * ty;
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function mixRgb(c1, c2, t) {
  const k = Math.max(0, Math.min(1, t));
  return [
    c1[0] + (c2[0] - c1[0]) * k,
    c1[1] + (c2[1] - c1[1]) * k,
    c1[2] + (c2[2] - c1[2]) * k,
  ];
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0 || 1e-6));
  return t * t * (3 - 2 * t);
}

// Straight-alpha Porter-Duff "src over dst" returning [r, g, b, a] with rgb in 0..255, a in 0..1
function overRgba(dst, srcRgb, srcAlpha) {
  const sa = clamp01(srcAlpha);
  if (sa <= 0) return dst;
  const da = dst[3];
  const outA = sa + da * (1 - sa);
  if (outA <= 1e-6) return [0, 0, 0, 0];
  const invSa = 1 - sa;
  return [
    (srcRgb[0] * sa + dst[0] * da * invSa) / outA,
    (srcRgb[1] * sa + dst[1] * da * invSa) / outA,
    (srcRgb[2] * sa + dst[2] * da * invSa) / outA,
    outA,
  ];
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
    Math.min(Math.max(qx, qy), 0) -
    r
  );
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp01((pax * bax + pay * bay) / (bax * bax + bay * bay || 1));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function glyphDistance(glyph, nx, ny) {
  if (glyph === 'A') {
    return Math.min(
      sdSegment(nx, ny, -0.35, 0.37, 0, -0.41),
      sdSegment(nx, ny, 0.35, 0.37, 0, -0.41),
      sdSegment(nx, ny, -0.22, 0.11, 0.22, 0.11)
    );
  }
  if (glyph === 'T') {
    return Math.min(
      sdSegment(nx, ny, -0.38, -0.34, 0.38, -0.34),
      sdSegment(nx, ny, 0, -0.34, 0, 0.41)
    );
  }
  // 'К'
  return Math.min(
    sdSegment(nx, ny, -0.26, -0.39, -0.26, 0.39),
    sdSegment(nx, ny, -0.21, 0.01, 0.28, -0.39),
    sdSegment(nx, ny, -0.10, -0.06, 0.32, 0.39)
  );
}

function renderIcon({
  size,
  maskable,
  glassBaseTop,
  glassBaseBot,
  accentHex,
  letterTopHex,
  letterBotHex,
  letterGlowHex,
  glyph,
  emblemMask,
}) {
  const rgba = Buffer.alloc(size * size * 4);
  const cTop = hexToRgb(glassBaseTop);
  const cBot = hexToRgb(glassBaseBot);
  const cAcc = hexToRgb(accentHex);
  const cLetterTop = hexToRgb(letterTopHex);
  const cLetterBot = hexToRgb(letterBotHex);
  const cLetterGlow = hexToRgb(letterGlowHex);
  const cWhite = [255, 255, 255];

  const half = size / 2;
  const scale = maskable ? 0.64 : 0.84;
  const boxHalf = half - 1.5;
  const corner = size * 0.23;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5 - half;
      const py = y + 0.5 - half;

      // Normalized coordinates [-1..1] inside safe zone
      const nx = px / (half * scale);
      const ny = py / (half * scale);

      let col = [0, 0, 0, 0];

      if (maskable) {
        // Maskable Android icon needs full-bleed opaque backdrop + glass squircle inside
        const tBg = clamp01((x * 0.3 + y * 0.7) / size);
        const bg = mixRgb(cTop, cBot, tBg);
        col = [bg[0], bg[1], bg[2], 1];
      }

      // Distance inside the squircle resin body
      const dBox = maskable
        ? sdRoundedBox(px, py, size * 0.37, size * 0.37, size * 0.14)
        : sdRoundedBox(px, py, boxHalf, boxHalf, corner);

      const boxAlpha = maskable ? 1 : clamp01(0.75 - dBox);

      if (boxAlpha > 0) {
        const uBox = x / size;
        const vBox = y / size;

        // 1. Liquid Glass crystal-clear translucent resin body
        const tGrad = clamp01(uBox * 0.3 + vBox * 0.7);
        const resinRgb = mixRgb(cTop, cBot, tGrad);

        // Clearer optical resin in center, denser refractive tint near curved perimeter
        const normDistEdge = clamp01(-dBox / (size * 0.14));
        const fresnel = Math.pow(1 - normDistEdge, 1.8);
        const baseGlassAlpha = maskable ? 0.84 : 0.28 + fresnel * 0.36;

        if (maskable && dBox <= 0.75) {
          const innerAlpha = clamp01(0.75 - dBox);
          col = overRgba(col, mixRgb(resinRgb, cAcc, 0.14), innerAlpha * 0.58);
        } else if (!maskable) {
          col = overRgba(col, resinRgb, boxAlpha * baseGlassAlpha);
        }

        // 2. Curved liquid meniscus caustic reflection & subtle role refraction
        const arcDist = Math.abs(Math.hypot(nx + 0.35, ny + 0.45) - 0.95);
        const arcSheen = Math.exp(-Math.pow(arcDist * 3.8, 2)) * smoothstep(0.25, -0.95, ny);
        const topDome = smoothstep(0.15, -1.0, ny) * 0.22 + arcSheen * 0.32;
        if (dBox <= 0.6) {
          const domeMask = maskable ? clamp01(0.6 - dBox) : boxAlpha;
          col = overRgba(col, cWhite, domeMask * topDome * 0.55);

          // Soft role-tinted refraction bloom near bottom-right rim
          const botGlow =
            smoothstep(-0.05, 1.0, nx * 0.48 + ny * 0.78) *
            clamp01(1 - Math.hypot(nx - 0.38, ny - 0.46) * 0.65);
          col = overRgba(col, cAcc, domeMask * botGlow * 0.34);
        }

        // 3. Background studio emblem logo embedded inside transparent resin
        const logoScale = 1.24;
        const lu = nx / (2 * logoScale) + 0.5;
        const lv = ny / (2 * logoScale) + 0.5;
        const logoShadowVal = sampleMaskBilinear(emblemMask, lu - 0.012, lv - 0.016);
        const logoVal = sampleMaskBilinear(emblemMask, lu, lv);

        if (dBox <= 0.6) {
          const clip = maskable ? 1 : boxAlpha;
          if (logoShadowVal > 0.01) {
            col = overRgba(col, [6, 10, 18], clip * logoShadowVal * 0.28);
          }
          if (logoVal > 0.01) {
            // Luminous frosted pearl-silver + subtle role tint inside resin
            const logoRgb = mixRgb([245, 249, 255], cAcc, 0.28);
            col = overRgba(col, logoRgb, clip * logoVal * 0.44);
          }
        }

        // 4. Crisp specular rim highlights along the contour ("блики по канту")
        if (dBox <= 0.8 && dBox > -size * 0.065) {
          const rimFactor = maskable ? clamp01(0.8 - dBox) : boxAlpha;
          const angle = Math.atan2(py, px);
          // Sharp primary catchlight along top-left contour
          const topLeftSpec = Math.pow(
            Math.max(0, Math.cos(angle + (3 * Math.PI) / 4)),
            3.2
          );
          // Crisp secondary catchlight along bottom-right contour
          const botRightSpec = Math.pow(
            Math.max(0, Math.cos(angle - Math.PI / 4)),
            3.4
          );

          // Razor-sharp outer contour rim (width ~2-3% of icon)
          const outerRimBand = smoothstep(-size * 0.028, -size * 0.002, dBox);
          // Fine crisp inner bevel hairline
          const innerBevelBand = Math.exp(
            -Math.pow((dBox + size * 0.022) / (size * 0.0075), 2)
          );

          const rimLight = outerRimBand * (0.28 + 0.88 * topLeftSpec + 0.56 * botRightSpec);
          const rimColor = mixRgb(cWhite, cAcc, 0.30 * (1 - topLeftSpec));
          col = overRgba(col, rimColor, rimFactor * clamp01(rimLight) * 0.94);

          const innerSpec = innerBevelBand * (0.22 + 0.78 * topLeftSpec + 0.42 * botRightSpec);
          col = overRgba(col, cWhite, rimFactor * innerSpec * 0.65);
        }
      }

      // 5. Unique colored foreground role letter with crisp edges & specular depth
      const dGlyphShadow = glyphDistance(glyph, nx - 0.022, ny - 0.036);
      const strokeW = 0.092;
      const feather = 0.016;

      if (dGlyphShadow < strokeW + 0.09) {
        const shadowAlpha = smoothstep(strokeW + 0.09, strokeW * 0.35, dGlyphShadow);
        col = overRgba(col, [4, 8, 16], shadowAlpha * 0.48);
      }

      const dGlyph = glyphDistance(glyph, nx, ny);
      if (dGlyph < strokeW + 0.045) {
        const auraAlpha = smoothstep(strokeW + 0.045, strokeW, dGlyph) * 0.24;
        col = overRgba(col, cLetterGlow, auraAlpha);
      }

      if (dGlyph < strokeW + feather) {
        const aa = smoothstep(strokeW + feather, strokeW - feather * 0.35, dGlyph);
        const tLetter = clamp01((ny + 0.42) / 0.84);
        const letterRgb = mixRgb(cLetterTop, cLetterBot, tLetter);
        // Subtle crisp glass bevel highlight along upper edge of letter
        const innerRidge =
          smoothstep(strokeW, strokeW * 0.2, dGlyph) * smoothstep(0.05, -0.42, ny) * 0.24;
        const finalLetterRgb = mixRgb(letterRgb, cWhite, innerRidge);
        col = overRgba(col, finalLetterRgb, aa);
      }

      const idx = (y * size + x) * 4;
      rgba[idx] = Math.round(Math.max(0, Math.min(255, col[0])));
      rgba[idx + 1] = Math.round(Math.max(0, Math.min(255, col[1])));
      rgba[idx + 2] = Math.round(Math.max(0, Math.min(255, col[2])));
      rgba[idx + 3] = Math.round(clamp01(col[3]) * 255);
    }
  }

  return encodePng(size, size, rgba);
}

const emblemMask = loadPgmMask(EMBLEM_PGM_PATH);

const FLAVORS = [
  {
    key: 'admin',
    glassBaseTop: '#162c2b',
    glassBaseBot: '#09161b',
    accentHex: '#34d399',
    letterTopHex: '#a7f3d0',
    letterBotHex: '#10b981',
    letterGlowHex: '#34d399',
    glyph: 'A',
  },
  {
    key: 'trainer',
    glassBaseTop: '#132a3e',
    glassBaseBot: '#091423',
    accentHex: '#38bdf8',
    letterTopHex: '#bae6fd',
    letterBotHex: '#06b6d4',
    letterGlowHex: '#22d3ee',
    glyph: 'T',
  },
  {
    key: 'client',
    glassBaseTop: '#33221a',
    glassBaseBot: '#181124',
    accentHex: '#fbbf24',
    letterTopHex: '#fef08a',
    letterBotHex: '#f59e0b',
    letterGlowHex: '#fbbf24',
    glyph: 'K',
  },
];

for (const fl of FLAVORS) {
  fs.writeFileSync(
    path.join(PUBLIC_DIR, `android-${fl.key}-192.png`),
    renderIcon({ size: 192, maskable: false, emblemMask, ...fl })
  );
  fs.writeFileSync(
    path.join(PUBLIC_DIR, `android-${fl.key}-512.png`),
    renderIcon({ size: 512, maskable: false, emblemMask, ...fl })
  );
  fs.writeFileSync(
    path.join(PUBLIC_DIR, `android-${fl.key}-maskable-512.png`),
    renderIcon({ size: 512, maskable: true, emblemMask, ...fl })
  );
}

console.log('Generated 9 Liquid Glass Android role PNG icons in public/.');
