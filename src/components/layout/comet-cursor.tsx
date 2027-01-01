"use client";

import { useEffect, useRef } from "react";

const DESKTOP_MOTION = "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (forced-colors: none)";
const TRAIL_MS = 260;
const MAX_POINTS = 22;
const MAX_DPR = 1.75;

type Point = { x: number; y: number; time: number };

/**
 * Paint only a short fading trail behind the real mouse pointer. It does not
 * replace the cursor or use React state for animation. Touch, reduced motion,
 * forced colors, hidden tabs and inactive pointers do no animation work.
 */
export function CometCursor() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) return;
    const media = window.matchMedia(DESKTOP_MOTION);
    const points: Point[] = [];
    let frame = 0;
    let dpr = 1;
    let width = 0;
    let height = 0;
    let listening = false;

    const clear = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      points.length = 0;
      context.clearRect(0, 0, width, height);
      canvas.dataset.active = "false";
    };

    const resize = () => {
      clear();
      if (!media.matches) return;
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.lineJoin = "round";
      context.lineCap = "round";
    };

    const draw = (now: number) => {
      frame = 0;
      context.clearRect(0, 0, width, height);
      while (points.length && now - points[0].time >= TRAIL_MS) points.shift();
      if (!points.length || !media.matches || document.hidden) {
        clear();
        return;
      }
      // A restrained blue/sapphire comet with a tapered soft glow.
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        const strength = Math.max(0, 1 - (now - b.time) / TRAIL_MS) * (i / points.length);
        context.beginPath();
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
        context.strokeStyle = `rgba(77, 155, 255, ${strength * 0.20})`;
        context.lineWidth = 2 + 6 * strength;
        context.stroke();
        context.strokeStyle = `rgba(55, 113, 239, ${strength * 0.68})`;
        context.lineWidth = 0.7 + 2.6 * strength;
        context.stroke();
      }
      const head = points[points.length - 1];
      const alpha = Math.max(0, 1 - (now - head.time) / TRAIL_MS);
      const glow = context.createRadialGradient(head.x, head.y, 0, head.x, head.y, 11);
      glow.addColorStop(0, `rgba(112, 200, 255, ${alpha * 0.65})`);
      glow.addColorStop(0.33, `rgba(74, 144, 255, ${alpha * 0.22})`);
      glow.addColorStop(1, "rgba(74, 144, 255, 0)");
      context.fillStyle = glow;
      context.fillRect(head.x - 11, head.y - 11, 22, 22);
      frame = requestAnimationFrame(draw);
    };

    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || document.hidden || !media.matches) {
        clear();
        return;
      }
      // Avoid distracting from typing or showing a trail over credentials.
      if (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable=true]")) {
        clear();
        return;
      }
      const now = performance.now();
      const last = points[points.length - 1];
      if (last && (now - last.time > TRAIL_MS || Math.hypot(event.clientX - last.x, event.clientY - last.y) > 150)) points.length = 0;
      if (!last || Math.hypot(event.clientX - last.x, event.clientY - last.y) >= 1 || !points.length) {
        points.push({ x: event.clientX, y: event.clientY, time: now });
        if (points.length > MAX_POINTS) points.shift();
      }
      canvas.dataset.active = "true";
      if (!frame) frame = requestAnimationFrame(draw);
    };

    const visibility = () => { if (document.hidden) clear(); };
    const sync = () => {
      if (media.matches && !listening) {
        listening = true;
        resize();
        window.addEventListener("pointermove", move, { passive: true });
        document.documentElement.addEventListener("pointerleave", clear);
        window.addEventListener("blur", clear);
        window.addEventListener("resize", resize, { passive: true });
        document.addEventListener("visibilitychange", visibility);
      } else if (!media.matches && listening) {
        listening = false;
        window.removeEventListener("pointermove", move);
        document.documentElement.removeEventListener("pointerleave", clear);
        window.removeEventListener("blur", clear);
        window.removeEventListener("resize", resize);
        document.removeEventListener("visibilitychange", visibility);
        clear();
        // Release canvas backing storage on phones and reduced-motion devices.
        canvas.width = 1;
        canvas.height = 1;
      }
    };
    sync();
    media.addEventListener("change", sync);
    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", clear);
      window.removeEventListener("blur", clear);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", visibility);
      clear();
    };
  }, []);

  return <canvas ref={canvasRef} className="rf-comet-cursor" aria-hidden="true" data-active="false" width={1} height={1} />;
}
