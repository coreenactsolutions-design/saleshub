import { useEffect, useRef } from 'react';

interface TelemetryTag {
  title: string;
  metric: string;
  tag: string;
  lane: number;
  offset: number;
  speed: number;
  accent: string;
}

const CHAPTER_STREAMS: Record<number, TelemetryTag[]> = {
  0: [
    { title: 'LEAD-2026-090', metric: '94 BANT', tag: 'Auto-Routed', lane: 0.22, offset: 0.08, speed: 0.055, accent: '#9582FF' },
    { title: 'SUP-2026-114', metric: '14m Resp', tag: 'SLA 99.2%', lane: 0.52, offset: 0.42, speed: 0.048, accent: '#EC63AA' },
    { title: 'QT-2026-2048', metric: '₹4.95L', tag: 'Approved', lane: 0.78, offset: 0.72, speed: 0.06, accent: '#FF6E4A' },
  ],
  1: [
    { title: 'PIPE-NORTH-04', metric: '75% Prob', tag: 'Negotiation', lane: 0.24, offset: 0.14, speed: 0.052, accent: '#9582FF' },
    { title: 'XLS-BATCH-500', metric: '500 Rows', tag: 'Deduplicated', lane: 0.54, offset: 0.52, speed: 0.045, accent: '#D4CEC3' },
    { title: 'DEAL-8412', metric: '₹18.4L', tag: 'Won Close', lane: 0.78, offset: 0.84, speed: 0.058, accent: '#FF6E4A' },
  ],
  2: [
    { title: 'INV-FY26-0412', metric: 'CGST+SGST', tag: 'Tax Ready', lane: 0.22, offset: 0.12, speed: 0.05, accent: '#EC63AA' },
    { title: 'IGST-18-SPLIT', metric: '₹75,600', tag: 'Reconciled', lane: 0.5, offset: 0.48, speed: 0.056, accent: '#9582FF' },
    { title: 'AGEING-0-30D', metric: '1:1 Audit', tag: 'Ledger Sync', lane: 0.77, offset: 0.8, speed: 0.047, accent: '#FF6E4A' },
  ],
  3: [
    { title: 'CLIENT-PORTAL', metric: '0 Disputed', tag: 'Portal Live', lane: 0.24, offset: 0.1, speed: 0.05, accent: '#9582FF' },
    { title: 'UAT-SIGN-OFF', metric: 'Authorized', tag: 'Tenant Safe', lane: 0.53, offset: 0.46, speed: 0.054, accent: '#EC63AA' },
    { title: 'SLA-DELIVERY', metric: '98.4% SLA', tag: 'On-Time', lane: 0.78, offset: 0.76, speed: 0.046, accent: '#FF6E4A' },
  ],
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function ServiceHubHeroCanvas({
  playing,
  activeChapter,
  onChapterAutoAdvance,
  className = '',
}: {
  playing: boolean;
  activeChapter: number;
  onChapterAutoAdvance?: (chapter: number) => void;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playingRef = useRef(playing);
  const chapterRef = useRef(activeChapter);
  const advanceRef = useRef(onChapterAutoAdvance);
  const elapsedChapterRef = useRef(0);
  const timeRef = useRef(2.4);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    if (chapterRef.current !== activeChapter) {
      chapterRef.current = activeChapter;
      elapsedChapterRef.current = 0;
    }
  }, [activeChapter]);

  useEffect(() => {
    advanceRef.current = onChapterAutoAdvance;
  }, [onChapterAutoAdvance]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let width = canvas.clientWidth || 1280;
    let height = canvas.clientHeight || 600;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(320, Math.round(rect.width));
      height = Math.max(220, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      if (playingRef.current) {
        timeRef.current += dt;
        elapsedChapterRef.current += dt;
        if (elapsedChapterRef.current >= 7.5) {
          elapsedChapterRef.current = 0;
          const next = (chapterRef.current + 1) % 4;
          chapterRef.current = next;
          advanceRef.current?.(next);
        }
      }

      const t = timeRef.current;
      const ch = chapterRef.current;

      // Editorial Ink -> Deep Violet -> Plum -> Vermilion architectural base
      const bg = ctx.createLinearGradient(0, 0, width, height);
      bg.addColorStop(0, '#12110F');
      bg.addColorStop(0.45, '#1E163B');
      bg.addColorStop(0.78, '#3B112B');
      bg.addColorStop(1, '#3D150D');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Additive radial light meshes
      const orbs = [
        {
          x: width * (0.22 + 0.18 * Math.sin(t * 0.55 + ch * 1.1)),
          y: height * (0.34 + 0.22 * Math.cos(t * 0.42)),
          r: Math.max(width, height) * 0.48,
          c0: 'rgba(91, 61, 245, 0.65)',
          c1: 'rgba(91, 61, 245, 0)',
        },
        {
          x: width * (0.54 + 0.22 * Math.cos(t * 0.48 + 1.4)),
          y: height * (0.58 + 0.2 * Math.sin(t * 0.62)),
          r: Math.max(width, height) * 0.44,
          c0: 'rgba(190, 36, 118, 0.55)',
          c1: 'rgba(190, 36, 118, 0)',
        },
        {
          x: width * (0.82 + 0.14 * Math.sin(t * 0.65 + 2.3)),
          y: height * (0.42 + 0.24 * Math.cos(t * 0.5 + ch)),
          r: Math.max(width, height) * 0.46,
          c0: 'rgba(220, 74, 37, 0.58)',
          c1: 'rgba(220, 74, 37, 0)',
        },
        {
          x: width * (0.38 + 0.28 * Math.sin(t * 0.38 + 4)),
          y: height * (0.76 + 0.15 * Math.cos(t * 0.7)),
          r: Math.max(width, height) * 0.36,
          c0: 'rgba(149, 130, 255, 0.42)',
          c1: 'rgba(149, 130, 255, 0)',
        },
      ];

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const orb of orbs) {
        const g = ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.r);
        g.addColorStop(0, orb.c0);
        g.addColorStop(1, orb.c1);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.restore();

      // Subtle scrolling architectural coordinate grid
      ctx.save();
      ctx.strokeStyle = 'rgba(247, 244, 238, 0.08)';
      ctx.lineWidth = 1;
      const step = Math.max(44, Math.round(width / 22));
      const ox = (t * 18) % step;
      const oy = (t * 9) % step;
      ctx.beginPath();
      for (let x = -step + ox; x < width + step; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      for (let y = -step + oy; y < height + step; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();
      ctx.restore();

      // 5 Kinetic wave paths + glowing pulse nodes
      ctx.save();
      for (let i = 0; i < 5; i += 1) {
        const phase = t * (0.9 + i * 0.14) + i * 1.15 + ch * 0.8;
        const baseY = height * (0.18 + i * 0.16);
        const amp = height * (0.065 + (i % 2) * 0.035);

        ctx.beginPath();
        for (let x = 0; x <= width; x += 18) {
          const u = x / width;
          const y = baseY + Math.sin(u * 5.2 + phase) * amp + Math.cos(u * 2.8 - phase * 0.7) * (amp * 0.5);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        const lineGrad = ctx.createLinearGradient(0, 0, width, 0);
        lineGrad.addColorStop(0, 'rgba(149, 130, 255, 0.14)');
        lineGrad.addColorStop(0.35, i % 2 === 0 ? 'rgba(149, 130, 255, 0.65)' : 'rgba(236, 99, 170, 0.62)');
        lineGrad.addColorStop(0.75, 'rgba(255, 110, 74, 0.72)');
        lineGrad.addColorStop(1, 'rgba(220, 74, 37, 0.18)');
        ctx.strokeStyle = lineGrad;
        ctx.lineWidth = 2.4;
        ctx.stroke();

        const u = (t * (0.16 + i * 0.03) + i * 0.23) % 1;
        const px = u * width;
        const py = baseY + Math.sin(u * 5.2 + phase) * amp + Math.cos(u * 2.8 - phase * 0.7) * (amp * 0.5);
        const spark = ctx.createRadialGradient(px, py, 0, px, py, 16);
        spark.addColorStop(0, '#F7F4EE');
        spark.addColorStop(0.35, i % 2 === 0 ? 'rgba(149, 130, 255, 0.9)' : 'rgba(255, 110, 74, 0.9)');
        spark.addColorStop(1, 'rgba(149, 130, 255, 0)');
        ctx.fillStyle = spark;
        ctx.beginPath();
        ctx.arc(px, py, 16, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Chapter-specific central geometry behind knockout letters
      ctx.save();
      const cx = width * 0.5;
      const cy = height * 0.5;
      const minDim = Math.min(width, height);

      if (ch === 0) {
        for (let i = 0; i < 3; i += 1) {
          const rad = minDim * (0.22 + i * 0.11);
          const angle = t * (0.45 - i * 0.12) * (i % 2 === 0 ? 1 : -1);
          ctx.beginPath();
          ctx.arc(cx, cy, rad, angle, angle + Math.PI * 1.45);
          ctx.strokeStyle =
            i === 0 ? 'rgba(149, 130, 255, 0.65)' : i === 1 ? 'rgba(236, 99, 170, 0.52)' : 'rgba(255, 110, 74, 0.58)';
          ctx.lineWidth = i === 0 ? 3.5 : 2;
          ctx.stroke();
        }
      } else if (ch === 1) {
        const pts = [
          { x: width * 0.16, y: height * 0.3 },
          { x: width * 0.34, y: height * 0.66 },
          { x: width * 0.52, y: height * 0.34 },
          { x: width * 0.72, y: height * 0.62 },
          { x: width * 0.85, y: height * 0.28 },
        ];
        ctx.strokeStyle = 'rgba(149, 130, 255, 0.45)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < pts.length - 1; i += 1) {
          ctx.moveTo(pts[i].x, pts[i].y);
          ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
        }
        ctx.stroke();
        pts.forEach((pt, idx) => {
          const pulse = (t * 0.9 + idx * 0.28) % 1;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 8 + pulse * 36, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(149, 130, 255, ${(1 - pulse) * 0.55})`;
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
          ctx.fillStyle = idx % 2 === 0 ? '#9582FF' : '#FF6E4A';
          ctx.fill();
        });
      } else if (ch === 2) {
        const barW = Math.max(8, (width * 0.76) / 26 - 8);
        const startX = width * 0.12;
        for (let i = 0; i < 26; i += 1) {
          const factor = 0.22 + 0.58 * (0.5 + 0.5 * Math.sin(t * 1.45 + i * 0.42));
          const barH = height * 0.52 * factor;
          const x = startX + i * (barW + 8);
          const y = height * 0.78 - barH;
          const g = ctx.createLinearGradient(x, y, x, height * 0.78);
          g.addColorStop(0, i % 4 === 0 ? 'rgba(255, 110, 74, 0.75)' : i % 3 === 0 ? 'rgba(236, 99, 170, 0.7)' : 'rgba(149, 130, 255, 0.72)');
          g.addColorStop(1, 'rgba(23, 22, 20, 0.2)');
          ctx.fillStyle = g;
          drawRoundedRect(ctx, x, y, barW, barH, 3);
          ctx.fill();
        }
      } else {
        const leftX = width * 0.26;
        const rightX = width * 0.74;
        const rad = minDim * 0.2;
        [leftX, rightX].forEach((x, idx) => {
          ctx.beginPath();
          ctx.arc(x, cy, rad, 0, Math.PI * 2);
          ctx.strokeStyle = idx === 0 ? 'rgba(149, 130, 255, 0.55)' : 'rgba(255, 110, 74, 0.58)';
          ctx.lineWidth = 2.5;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(x, cy, rad * 0.65, t * (idx === 0 ? 0.7 : -0.7), t * (idx === 0 ? 0.7 : -0.7) + Math.PI * 1.2);
          ctx.strokeStyle = 'rgba(247, 244, 238, 0.65)';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        });
        for (let i = 0; i < 6; i += 1) {
          const u = (t * 0.45 + i / 6) % 1;
          const dir = i % 2 === 0 ? u : 1 - u;
          const px = leftX + (rightX - leftX) * dir;
          const py = cy + Math.sin(dir * Math.PI) * (i % 2 === 0 ? -height * 0.14 : height * 0.14);
          ctx.beginPath();
          ctx.arc(px, py, 5, 0, Math.PI * 2);
          ctx.fillStyle = i % 2 === 0 ? '#9582FF' : '#EC63AA';
          ctx.fill();
        }
      }
      ctx.restore();

      // Subtle drifting telemetry stream pills inside the backdrop
      const tags = CHAPTER_STREAMS[ch] || CHAPTER_STREAMS[0];
      ctx.save();
      tags.forEach((tag) => {
        const cardW = Math.min(200, Math.max(148, width * 0.15));
        const span = width + cardW + 120;
        const x = ((t * tag.speed * span + tag.offset * span) % span) - cardW - 40;
        const y = height * tag.lane - 22;

        ctx.globalAlpha = 0.72;
        drawRoundedRect(ctx, x, y, cardW, 44, 10);
        ctx.fillStyle = 'rgba(23, 22, 20, 0.62)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(247, 244, 238, 0.22)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = tag.accent;
        ctx.beginPath();
        ctx.arc(x + 14, y + 15, 3, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#D4CEC3';
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.fillText(tag.title, x + 24, y + 18);

        ctx.fillStyle = '#F7F4EE';
        ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(`${tag.metric} · ${tag.tag}`, x + 14, y + 34);
      });
      ctx.restore();

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className={`block h-full w-full ${className}`} aria-hidden="true" />;
}
