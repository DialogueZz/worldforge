import { useEffect, useRef } from 'react';

const palettes = [
  ['#dbe3d6', '#718d75', '#3e5f4a'],
  ['#e8dfcc', '#aa895f', '#725437'],
  ['#d8e3e2', '#729194', '#416466'],
  ['#e7dedc', '#a28287', '#744f59'],
];

function paintWorldArtwork(canvas: HTMLCanvasElement, seed: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  const [paper, line, ink] = palettes[Math.abs(seed) % palettes.length];
  const phase = seed % 17;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = line;
  ctx.globalAlpha = 0.2;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 18; x < width; x += 32) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
  for (let y = 16; y < height; y += 32) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
  ctx.stroke();

  // Each world gets a stable variation of the same topographic drawing.
  for (let ring = 0; ring < 15; ring++) {
    const radius = 21 + ring * 11;
    ctx.globalAlpha = ring % 4 === 0 ? 0.64 : 0.42;
    ctx.lineWidth = ring % 4 === 0 ? 1.75 : 1.2;
    ctx.beginPath();
    for (let point = 0; point <= 180; point++) {
      const angle = point / 180 * Math.PI * 2;
      const uneven = 1 + 0.21 * Math.sin(angle * 3 + phase) + 0.13 * Math.cos(angle * 5 - phase * 0.7) + 0.07 * Math.sin(angle * 9 + phase);
      const x = width * (0.54 + 0.07 * Math.sin(phase)) + Math.cos(angle) * radius * uneven * 1.95 + ring * 2.7;
      const y = height * 0.58 + Math.sin(angle) * radius * uneven * 0.96 - ring * 2.2;
      if (point === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }

  ctx.globalAlpha = 0.8;
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = 1.6;
  const x = 58, y = 52;
  ctx.beginPath();
  ctx.arc(x, y, 16, 0, Math.PI * 2);
  ctx.moveTo(x, y - 22); ctx.lineTo(x, y + 22);
  ctx.moveTo(x - 22, y); ctx.lineTo(x + 22, y);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y - 13); ctx.lineTo(x + 4, y + 4); ctx.lineTo(x, y + 1); ctx.lineTo(x - 4, y + 4);
  ctx.closePath();
  ctx.fill();
}

export function worldArtworkThumbnail(seed: number) {
  const artwork = document.createElement('canvas');
  artwork.width = 640;
  artwork.height = 300;
  paintWorldArtwork(artwork, seed);

  const thumbnail = document.createElement('canvas');
  thumbnail.width = thumbnail.height = 64;
  thumbnail.getContext('2d')?.drawImage(artwork, 170, 0, 300, 300, 0, 0, 64, 64);
  return thumbnail.toDataURL();
}

export default function WorldArtwork({ seed }: { seed: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ref.current) paintWorldArtwork(ref.current, seed); }, [seed]);
  return <canvas className="world-art" ref={ref} width={640} height={300} aria-hidden="true" />;
}
