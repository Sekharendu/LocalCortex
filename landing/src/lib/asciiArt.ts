// The hero picture, drawn in code and sampled into an ASCII grid:
// a shooting star (the LocalCortex mark) whose tail lands on a stack of document pages.

export type Passage = { row: number; c0: number; c1: number };
export type Art = {
  cols: number;
  rows: number;
  lum: Float32Array; // 0..1 brightness per cell
  flow: Float32Array; // 0 at the star's head → 1 at the tail's end; -1 off the star
  passages: Passage[]; // text lines on the front page, in reading order
  head: { c: number; r: number };
};

export function buildArt(W: number, H: number, cellW: number, cellH: number): Art {
  const cols = Math.max(8, Math.floor(W / cellW));
  const rows = Math.max(8, Math.floor(H / cellH));
  const cv = document.createElement("canvas");
  cv.width = Math.ceil(W);
  cv.height = Math.ceil(H);
  const g = cv.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "rgb(0,0,0)";
  g.fillRect(0, 0, W, H);

  // R = brightness, G = position along the star (0..250), B = 255 on the star.
  const page = (x: number, y: number, w: number, h: number, fill: number, edge: number) => {
    g.fillStyle = `rgb(${fill},0,0)`;
    g.fillRect(x, y, w, h);
    g.strokeStyle = `rgb(${edge},0,0)`;
    g.lineWidth = Math.max(2, cellW * 0.9);
    g.strokeRect(x, y, w, h);
  };

  // Back pages of the stack, offset up and right.
  const px = W * 0.1;
  const py = H * 0.3;
  const pw = W * 0.5;
  const ph = H * 0.64;
  page(px + W * 0.07, py - H * 0.07, pw, ph, 22, 110);
  page(px + W * 0.035, py - H * 0.035, pw, ph, 34, 140);

  // Front page with a folded corner.
  const fold = Math.min(pw, ph) * 0.16;
  g.fillStyle = "rgb(46,0,0)";
  g.beginPath();
  g.moveTo(px, py);
  g.lineTo(px + pw - fold, py);
  g.lineTo(px + pw, py + fold);
  g.lineTo(px + pw, py + ph);
  g.lineTo(px, py + ph);
  g.closePath();
  g.fill();
  g.strokeStyle = "rgb(190,0,0)";
  g.lineWidth = Math.max(2, cellW * 0.9);
  g.stroke();
  g.fillStyle = "rgb(120,0,0)";
  g.beginPath();
  g.moveTo(px + pw - fold, py);
  g.lineTo(px + pw - fold, py + fold);
  g.lineTo(px + pw, py + fold);
  g.closePath();
  g.fill();

  // Text lines: a heading, then paragraphs of ragged lines.
  const passages: Passage[] = [];
  const left = px + pw * 0.1;
  const textW = pw * 0.8;
  let y = py + ph * 0.1;
  const lineGap = cellH * 1.9;
  const widths = [0.55, 0, 0.96, 0.9, 0.98, 0.62, 0, 0.94, 0.88, 0.97, 0.91, 0.4, 0, 0.92, 0.85, 0.7];
  widths.forEach((wf, i) => {
    if (y > py + ph - cellH * 2) return;
    if (wf > 0) {
      const isHead = i === 0;
      g.fillStyle = `rgb(${isHead ? 235 : 150},0,0)`;
      const lw = textW * wf * (isHead ? 0.9 : 1);
      g.fillRect(left, y, lw, cellH * (isHead ? 1.1 : 0.75));
      passages.push({ row: Math.round((y + cellH * 0.35) / cellH), c0: Math.floor(left / cellW), c1: Math.floor((left + lw) / cellW) });
    }
    y += wf === 0 ? lineGap * 0.7 : lineGap;
  });

  // The star: head top-right, tail curving down-left onto the page's corner.
  const hx = W * 0.88;
  const hy = H * 0.12;
  const ex = px + pw * 0.86;
  const ey = py + ph * 0.18;
  const cx = W * 0.8;
  const cy = H * 0.42;
  const steps = 260;
  const headR = Math.min(W, H) * 0.05;
  for (let i = steps; i >= 0; i--) {
    const u = i / steps; // 0 head → 1 tail end
    const a = (1 - u) * (1 - u);
    const b = 2 * (1 - u) * u;
    const c = u * u;
    const x = a * hx + b * cx + c * ex;
    const yy = a * hy + b * cy + c * ey;
    const r = headR * (0.95 - 0.8 * u);
    const lum = Math.round(255 * (1 - 0.75 * u));
    g.fillStyle = `rgb(${lum},${Math.round(u * 250)},255)`;
    g.beginPath();
    g.arc(x, yy, Math.max(cellW * 0.6, r), 0, Math.PI * 2);
    g.fill();
  }
  // Glow around the head.
  for (let k = 4; k >= 1; k--) {
    g.fillStyle = `rgb(${60 + k * 10},1,255)`;
    g.beginPath();
    g.arc(hx, hy, headR * (1 + k * 0.55), 0, Math.PI * 2);
    g.globalCompositeOperation = "destination-over";
    g.fill();
    g.globalCompositeOperation = "source-over";
  }
  g.fillStyle = "rgb(255,0,255)";
  g.beginPath();
  g.arc(hx, hy, headR * 0.9, 0, Math.PI * 2);
  g.fill();

  const data = g.getImageData(0, 0, cv.width, cv.height).data;
  const lum = new Float32Array(cols * rows);
  const flow = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const sx = Math.min(cv.width - 1, Math.floor(c * cellW + cellW / 2));
      const sy = Math.min(cv.height - 1, Math.floor(r * cellH + cellH / 2));
      const o = (sy * cv.width + sx) * 4;
      lum[r * cols + c] = data[o] / 255;
      flow[r * cols + c] = data[o + 2] > 200 ? data[o + 1] / 250 : -1;
    }
  }
  return { cols, rows, lum, flow, passages, head: { c: Math.floor(hx / cellW), r: Math.floor(hy / cellH) } };
}
