// Generates the extension icons with zero dependencies.
// Design: rounded blue tile + three stacked "tab" cards fading back to front.
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = join(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"), "icons");
const SS = 4; // supersampling factor

/* ---------- PNG encoder ---------- */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter: none
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/* ---------- drawing ---------- */

const hex = (h) => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];

function insideRoundedRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

/** Paints a rounded rect into a premultiplied RGBA float buffer. */
function paint(buf, S, rect, color, alpha) {
  const [x0, y0, x1, y1] = rect.map((v) => v * S);
  const r = Math.min(rect[4] * S, (x1 - x0) / 2, (y1 - y0) / 2);
  const [cr, cg, cb] = color;
  for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
    for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
      if (!insideRoundedRect(x + 0.5, y + 0.5, x0, y0, x1, y1, r)) continue;
      const i = (y * S + x) * 4;
      const a = alpha;
      const inv = 1 - a;
      buf[i] = cr * a + buf[i] * inv;
      buf[i + 1] = cg * a + buf[i + 1] * inv;
      buf[i + 2] = cb * a + buf[i + 2] * inv;
      buf[i + 3] = a + buf[i + 3] * inv;
    }
  }
}

function renderIcon(size) {
  const S = size * SS;
  const buf = new Float64Array(S * S * 4);

  // Rounded tile with a subtle vertical gradient.
  const top = hex("#3B7BFF");
  const bottom = hex("#1F4FD8");
  for (let y = 0; y < S; y++) {
    const t = y / (S - 1);
    const color = [0, 1, 2].map((i) => top[i] + (bottom[i] - top[i]) * t);
    const rect = [0.02, 0.02, 0.98, 0.98, 0.23];
    const [x0, y0, x1, y1] = rect.map((v) => v * S);
    const r = rect[4] * S;
    for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
      if (!insideRoundedRect(x + 0.5, y + 0.5, x0, y0, x1, y1, r)) continue;
      const i = (y * S + x) * 4;
      buf[i] = color[0];
      buf[i + 1] = color[1];
      buf[i + 2] = color[2];
      buf[i + 3] = 1;
    }
  }

  // Three cards, back to front.
  const white = [255, 255, 255];
  paint(buf, S, [0.30, 0.20, 0.80, 0.36, 0.06], white, 0.34);
  paint(buf, S, [0.25, 0.35, 0.75, 0.51, 0.06], white, 0.62);
  paint(buf, S, [0.20, 0.50, 0.70, 0.80, 0.07], white, 1);

  // Downsample (premultiplied average).
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * S + (x * SS + sx)) * 4;
          r += buf[i];
          g += buf[i + 1];
          b += buf[i + 2];
          a += buf[i + 3];
        }
      }
      const n = SS * SS;
      r /= n;
      g /= n;
      b /= n;
      a /= n;
      const o = (y * size + x) * 4;
      if (a > 0) {
        out[o] = Math.round(Math.min(255, r / a));
        out[o + 1] = Math.round(Math.min(255, g / a));
        out[o + 2] = Math.round(Math.min(255, b / a));
        out[o + 3] = Math.round(Math.min(255, a) * 255);
      }
    }
  }
  return encodePng(size, size, out);
}

mkdirSync(OUT, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const file = join(OUT, `icon${size}.png`);
  writeFileSync(file, renderIcon(size));
  console.log(`wrote icons/icon${size}.png`);
}
