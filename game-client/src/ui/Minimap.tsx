import { useEffect, useRef } from 'react';
import type { MinimapData } from '../scene.js';

export function Minimap({ getData }: { getData: () => MinimapData | null }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      const canvas = canvasRef.current;
      const data = getData();
      if (!canvas || !data) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const size = canvas.width;
      const sx = size / data.width;
      const sz = size / data.depth;
      const px = (x: number) => size / 2 + x * sx;
      const pz = (z: number) => size / 2 + z * sz;

      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = '#31402b';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = '#6d675c';
      ctx.fillRect(px(-3.2), 0, 6.4 * sx, size);
      ctx.fillRect(0, pz(-3.2), size, 6.4 * sz);
      ctx.beginPath();
      ctx.arc(px(0), pz(0), 10.5 * sx, 0, Math.PI * 2);
      ctx.fillStyle = '#837b6c';
      ctx.fill();

      ctx.fillStyle = 'rgba(70,62,52,0.8)';
      for (const o of data.obstacles) {
        ctx.beginPath();
        ctx.arc(px(o.x), pz(o.z), 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#5ec8ff';
      for (const p of data.portals) {
        ctx.fillRect(px(p.x) - 2.5, pz(p.z) - 2.5, 5, 5);
      }
      ctx.fillStyle = '#f4d06f';
      for (const n of data.npcs) {
        ctx.beginPath();
        ctx.arc(px(n.x), pz(n.z), 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const p of data.players) {
        ctx.fillStyle = '#f5f5f5';
        ctx.beginPath();
        ctx.arc(px(p.x), pz(p.z), 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#39b54a';
      ctx.beginPath();
      ctx.arc(px(data.myPos.x), pz(data.myPos.z), 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(220,210,180,0.5)';
      ctx.strokeRect(0.5, 0.5, size - 1, size - 1);
    }, 150);
    return () => clearInterval(timer);
  }, [getData]);

  return <div className="minimap-wrap">
    <b>Minimapa</b>
    <canvas ref={canvasRef} width={150} height={150} className="minimap" />
  </div>;
}
