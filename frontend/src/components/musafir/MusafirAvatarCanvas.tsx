"use client";

import React, { useEffect, useRef, useState } from "react";
import type { AvatarExpression, AvatarState, VisemeFrame } from "@/lib/musafirVoiceRig";

interface MusafirAvatarCanvasProps {
  state: AvatarState;
  expression?: AvatarExpression;
  getViseme: () => VisemeFrame;
  className?: string;
}

// Calibrated pixel landmarks on the official 736x736 MUSAFIR reference portrait
const TEX_SIZE = 736;
const NECK_PIVOT_X = 368;
const NECK_PIVOT_Y = 536;
const COLLAR_SPLIT_Y = 544;

const LEFT_EYE = { x: 294, y: 271, rx: 31, ry: 13 };
const RIGHT_EYE = { x: 442, y: 271, rx: 31, ry: 13 };
const MOUTH = { cx: 368, cy: 402, width: 112, jawWidth: 174 };

/**
 * Flood-fills ONLY exterior near-black pixels starting from outer edges so MUSAFIR's dark hair,
 * pupils, beard, and suit remain 100% opaque while the black studio square blends smoothly
 * into our warm ivory & teal ambient environment.
 */
function buildCutoutCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const off = document.createElement("canvas");
  off.width = TEX_SIZE;
  off.height = TEX_SIZE;
  const ctx = off.getContext("2d");
  if (!ctx) return off;

  ctx.drawImage(img, 0, 0, TEX_SIZE, TEX_SIZE);
  const frame = ctx.getImageData(0, 0, TEX_SIZE, TEX_SIZE);
  const data = frame.data;
  const total = TEX_SIZE * TEX_SIZE;
  const visited = new Uint8Array(total);
  const bgMask = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const isExteriorBlack = (idx: number) => {
    const p = idx * 4;
    return data[p] < 22 && data[p + 1] < 22 && data[p + 2] < 22;
  };

  const pushIfBg = (x: number, y: number) => {
    if (x < 0 || x >= TEX_SIZE || y < 0 || y >= TEX_SIZE) return;
    const idx = y * TEX_SIZE + x;
    if (visited[idx]) return;
    visited[idx] = 1;
    if (isExteriorBlack(idx)) {
      bgMask[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < TEX_SIZE; x++) {
    pushIfBg(x, 0);
    pushIfBg(x, TEX_SIZE - 1);
  }
  for (let y = 0; y < TEX_SIZE; y++) {
    pushIfBg(0, y);
    pushIfBg(TEX_SIZE - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % TEX_SIZE;
    const y = (idx - x) / TEX_SIZE;
    pushIfBg(x - 1, y);
    pushIfBg(x + 1, y);
    pushIfBg(x, y - 1);
    pushIfBg(x, y + 1);
  }

  for (let i = 0; i < total; i++) {
    if (bgMask[i]) {
      data[i * 4 + 3] = 0;
    }
  }

  // Soft 1px alpha feather on pixels adjacent to cleared exterior backdrop
  for (let y = 1; y < TEX_SIZE - 1; y++) {
    for (let x = 1; x < TEX_SIZE - 1; x++) {
      const idx = y * TEX_SIZE + x;
      if (bgMask[idx]) continue;
      if (bgMask[idx - 1] || bgMask[idx + 1] || bgMask[idx - TEX_SIZE] || bgMask[idx + TEX_SIZE]) {
        const p = idx * 4;
        const maxRgb = Math.max(data[p], data[p + 1], data[p + 2]);
        if (maxRgb < 42) {
          data[p + 3] = Math.round((maxRgb / 42) * 190);
        }
      }
    }
  }

  ctx.putImageData(frame, 0, 0);
  return off;
}

export function MusafirAvatarCanvas({ state, expression = "attentive", getViseme, className = "" }: MusafirAvatarCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cutoutRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<AvatarState>(state);
  const expressionRef = useRef<AvatarExpression>(expression);
  const getVisemeRef = useRef(getViseme);
  const [imageReady, setImageReady] = useState(false);

  stateRef.current = state;
  expressionRef.current = expression;
  getVisemeRef.current = getViseme;

  useEffect(() => {
    const img = new Image();
    img.src = "/assets/musafir-avatar.jpg";
    img.onload = () => {
      cutoutRef.current = buildCutoutCanvas(img);
      setImageReady(true);
    };
  }, []);

  useEffect(() => {
    if (!imageReady) return;
    let rafId = 0;

    let curNod = 0;
    let curTilt = 0;
    let curBreath = 0;
    let curBrowLift = 0;
    let curGazeX = 0;
    let curGazeY = 0;

    let nextBlinkAt = performance.now() + 2400;
    let blinkProgress = -1;

    const drawEyelid = (
      ctx: CanvasRenderingContext2D,
      ex: number,
      ey: number,
      rx: number,
      ry: number,
      closeRatio: number,
      browOffset: number
    ) => {
      if (closeRatio <= 0.01) return;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(ex, ey, rx + 3, ry + 5, 0, 0, Math.PI * 2);
      ctx.clip();

      const lidHeight = (ry * 2 + 8) * closeRatio;
      const lidTop = ey - ry - 4 + browOffset * 0.25;
      const grad = ctx.createLinearGradient(ex, lidTop, ex, lidTop + lidHeight);
      grad.addColorStop(0, "#d8a07c");
      grad.addColorStop(0.78, "#bf825f");
      grad.addColorStop(1, "#7b4c36");
      ctx.fillStyle = grad;
      ctx.fillRect(ex - rx - 5, lidTop, rx * 2 + 10, lidHeight);

      ctx.strokeStyle = "rgba(44, 24, 15, 0.72)";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(ex - rx + 2, lidTop + lidHeight - 1);
      ctx.quadraticCurveTo(ex, lidTop + lidHeight + 3.5 * closeRatio, ex + rx - 2, lidTop + lidHeight - 1);
      ctx.stroke();
      ctx.restore();
    };

    const drawLipRig = (
      ctx: CanvasRenderingContext2D,
      src: CanvasImageSource,
      v: VisemeFrame,
      browOffset: number
    ) => {
      const jawDrop = Math.max(0, Math.min(25, v.aperture * 24));
      const scaleX = 1 + v.spread * 0.095 - v.round * 0.11;
      const smileLift = v.smile * 3.1;

      if (Math.abs(browOffset) > 0.2) {
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(LEFT_EYE.x + 2, 234, 48, 17, -0.05, 0, Math.PI * 2);
        ctx.ellipse(RIGHT_EYE.x - 2, 234, 48, 17, 0.05, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(src, 0, -browOffset, TEX_SIZE, TEX_SIZE);
        ctx.restore();
      }

      // Subtle zygomatic cheek lift when speaking warmly or smiling
      if (smileLift > 0.85 || jawDrop > 6) {
        const cheekLift = Math.min(2.6, smileLift * 0.65 + jawDrop * 0.04);
        [LEFT_EYE.x - 16, RIGHT_EYE.x + 16].forEach((cx) => {
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(cx, 355, 34, 24, 0, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(src, 0, -cheekLift, TEX_SIZE, TEX_SIZE);
          ctx.restore();
        });
      }

      if (jawDrop < 0.5 && Math.abs(v.spread - 0.08) < 0.06 && smileLift < 0.4) {
        return;
      }

      ctx.save();
      const openHalfW = Math.max(20, MOUTH.width * 0.48 * scaleX - v.round * 11);
      const upperLipBaseY = MOUTH.cy - jawDrop * 0.16 - smileLift * 0.45;
      const lowerLipTopY = MOUTH.cy + jawDrop * 0.88;

      ctx.beginPath();
      ctx.moveTo(MOUTH.cx - openHalfW, MOUTH.cy + 1);
      ctx.quadraticCurveTo(MOUTH.cx, upperLipBaseY - 1.5, MOUTH.cx + openHalfW, MOUTH.cy + 1);
      ctx.quadraticCurveTo(MOUTH.cx, lowerLipTopY + 6, MOUTH.cx - openHalfW, MOUTH.cy + 1);
      ctx.closePath();

      const cavityGrad = ctx.createLinearGradient(MOUTH.cx, upperLipBaseY, MOUTH.cx, lowerLipTopY + 6);
      cavityGrad.addColorStop(0, "#1c0807");
      cavityGrad.addColorStop(0.62, "#3b1412");
      cavityGrad.addColorStop(1, "#662822");
      ctx.fillStyle = cavityGrad;
      ctx.fill();

      if (jawDrop > 2.6) {
        ctx.save();
        ctx.clip();
        const teethH = Math.min(8.5, (jawDrop - 2.0) * 0.45);
        const teethGrad = ctx.createLinearGradient(MOUTH.cx, upperLipBaseY, MOUTH.cx, upperLipBaseY + teethH);
        teethGrad.addColorStop(0, "rgba(232, 226, 218, 0.88)");
        teethGrad.addColorStop(1, "rgba(248, 245, 240, 0.96)");
        ctx.fillStyle = teethGrad;
        ctx.fillRect(MOUTH.cx - openHalfW * 0.74, upperLipBaseY - 1, openHalfW * 1.48, teethH);
        ctx.restore();
      }
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.ellipse(
        MOUTH.cx,
        MOUTH.cy + 48 + jawDrop * 0.42,
        MOUTH.jawWidth * 0.56,
        58 + jawDrop * 0.38,
        0,
        0,
        Math.PI * 2
      );
      ctx.clip();
      ctx.translate(MOUTH.cx, MOUTH.cy + jawDrop);
      ctx.scale(scaleX, 1);
      ctx.translate(-MOUTH.cx, -MOUTH.cy);
      ctx.drawImage(src, 0, 0, TEX_SIZE, TEX_SIZE);
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.ellipse(MOUTH.cx, upperLipBaseY - 4, openHalfW + 16, 15, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.translate(MOUTH.cx, -jawDrop * 0.15);
      ctx.scale(scaleX, 1);
      ctx.translate(-MOUTH.cx, 0);
      ctx.drawImage(src, 0, 0, TEX_SIZE, TEX_SIZE);
      ctx.restore();
    };

    const renderFrame = (now: number) => {
      const canvas = canvasRef.current;
      const cutout = cutoutRef.current;
      if (!canvas || !cutout) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const curState = stateRef.current;
      const curExpr = expressionRef.current;
      const v = getVisemeRef.current();
      const t = now * 0.001;

      if (blinkProgress < 0 && now >= nextBlinkAt) {
        blinkProgress = 0;
      }
      let blinkClose = 0;
      if (blinkProgress >= 0) {
        blinkProgress += 0.16;
        if (blinkProgress >= 1) {
          blinkProgress = -1;
          nextBlinkAt = now + 2600 + (Math.sin(t * 17.3) * 0.5 + 0.5) * 3000;
        } else {
          blinkClose = Math.sin(blinkProgress * Math.PI);
        }
      }

      let targetBreath = Math.sin(t * 1.45) * 1.35;
      let targetNod = 0;
      let targetTilt = 0;
      let targetBrow = 0;
      let targetGx = 0;
      let targetGy = 0;

      if (curState === "idle") {
        targetNod = Math.sin(t * 0.88) * 1.15;
        targetTilt = Math.sin(t * 0.52) * 0.009;
        targetBrow = Math.sin(t * 0.68) * 0.7 + (v.browBias || 0) * 1.1;
        // Subtle natural gaze adjustments every few seconds so idle avatar never looks frozen
        targetGx = Math.sin(t * 0.42) * 0.85;
        targetGy = Math.cos(t * 0.35) * 0.45;
      } else if (curState === "listening") {
        // Attentive slight forward nod & engaged brow
        targetNod = 2.5 + Math.sin(t * 1.85) * 1.15;
        targetTilt = -0.022 + Math.sin(t * 0.9) * 0.004;
        targetBrow = 2.7 + Math.sin(t * 1.4) * 0.4;
      } else if (curState === "thinking") {
        targetNod = -1.4;
        targetTilt = 0.016;
        targetBrow = -1.2;
        targetGx = Math.sin(t * 2.1) * 1.7;
        targetGy = -1.6;
      } else if (curState === "speaking") {
        const cadence = v.energy;
        const speedMul = curExpr === "serious" ? 2.4 : curExpr === "explanatory" ? 2.8 : 3.4;
        const nodAmp = curExpr === "serious" ? 3.2 : 4.5;
        targetNod = cadence * nodAmp * Math.sin(t * speedMul) + cadence * (curExpr === "serious" ? 0.8 : 1.5);
        targetTilt = Math.sin(t * 1.18) * (curExpr === "explanatory" ? 0.022 : 0.017) * (0.45 + cadence * 0.85);
        targetBrow = cadence * (curExpr === "serious" ? 1.4 : 3.3) + (v.browBias || 0) * 2.1;
        targetGx = Math.sin(t * 0.75) * 0.45;
      } else if (curState === "success") {
        targetNod = 3.2;
        targetTilt = 0.01;
        targetBrow = 2.5;
      } else if (curState === "interrupted") {
        targetNod = -2.2;
        targetTilt = 0.004;
        targetBrow = 3.1;
      } else if (curState === "error") {
        targetNod = 1.5;
        targetTilt = -0.014;
        targetBrow = -1.4;
      }

      curBreath += (targetBreath - curBreath) * 0.08;
      curNod += (targetNod - curNod) * 0.11;
      curTilt += (targetTilt - curTilt) * 0.08;
      curBrowLift += (targetBrow - curBrowLift) * 0.1;
      curGazeX += (targetGx - curGazeX) * 0.1;
      curGazeY += (targetGy - curGazeY) * 0.1;

      ctx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);

      // 1. Anchored suited torso & collar on transparent stage
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, COLLAR_SPLIT_Y - 12, TEX_SIZE, TEX_SIZE - (COLLAR_SPLIT_Y - 12));
      ctx.clip();
      ctx.drawImage(cutout, 0, curBreath * 0.65, TEX_SIZE, TEX_SIZE);
      ctx.restore();

      // 2. Articulated Head & Neck rotating naturally around neck pivot
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(TEX_SIZE, 0);
      ctx.lineTo(TEX_SIZE, COLLAR_SPLIT_Y + 6);
      ctx.quadraticCurveTo(NECK_PIVOT_X, COLLAR_SPLIT_Y + 28, 0, COLLAR_SPLIT_Y + 6);
      ctx.closePath();
      ctx.clip();

      ctx.translate(NECK_PIVOT_X, NECK_PIVOT_Y + curNod + curBreath * 0.45);
      ctx.rotate(curTilt);
      ctx.translate(-NECK_PIVOT_X, -NECK_PIVOT_Y);

      ctx.drawImage(cutout, 0, 0, TEX_SIZE, TEX_SIZE);

      if (Math.abs(curGazeX) > 0.3 || Math.abs(curGazeY) > 0.3) {
        [LEFT_EYE, RIGHT_EYE].forEach((eye) => {
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(eye.x, eye.y, 13, 12, 0, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(
            cutout,
            eye.x - 14,
            eye.y - 13,
            28,
            26,
            eye.x - 14 + curGazeX,
            eye.y - 13 + curGazeY,
            28,
            26
          );
          ctx.restore();
        });
      }

      drawLipRig(ctx, cutout, v, curBrowLift);
      drawEyelid(ctx, LEFT_EYE.x, LEFT_EYE.y, LEFT_EYE.rx, LEFT_EYE.ry, blinkClose, curBrowLift);
      drawEyelid(ctx, RIGHT_EYE.x, RIGHT_EYE.y, RIGHT_EYE.rx, RIGHT_EYE.ry, blinkClose, curBrowLift);

      ctx.restore();

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [imageReady]);

  return (
    <div className={`relative select-none ${className}`}>
      <canvas
        ref={canvasRef}
        width={TEX_SIZE}
        height={TEX_SIZE}
        aria-label="MUSAFIR AI Interactive Conversational Portrait"
        className="h-full w-full object-contain drop-shadow-[0_24px_48px_rgba(10,26,58,0.18)]"
      />
      {!imageReady && (
        <img
          src="/assets/musafir-avatar.jpg"
          alt="MUSAFIR AI"
          className="absolute inset-0 h-full w-full object-contain object-top"
        />
      )}
    </div>
  );
}
