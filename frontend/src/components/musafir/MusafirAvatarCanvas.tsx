"use client";

import React, { useEffect, useRef, useState } from "react";
import type { AvatarExpression, AvatarState, VisemeFrame } from "@/lib/musafirVoiceRig";

interface MusafirAvatarCanvasProps {
  state: AvatarState;
  expression?: AvatarExpression;
  getViseme: () => VisemeFrame;
  className?: string;
}

// Calibrated pixel landmarks on the official 714x1018 photoreal MUSAFIR reference portrait
const TEX_W = 714;
const TEX_H = 1018;
const NECK_PIVOT_X = 354;
const NECK_PIVOT_Y = 398;
const COLLAR_SPLIT_Y = 408;

// Pupils sit inside the black rectangular glasses apertures so blinks & gaze never intersect the frame
const LEFT_EYE = { x: 298, y: 220, rx: 19, ry: 7.5 };
const RIGHT_EYE = { x: 396, y: 218, rx: 19, ry: 7.5 };
const LEFT_BROW = { x: 294, y: 181, rx: 38, ry: 10 };
const RIGHT_BROW = { x: 398, y: 179, rx: 38, ry: 10 };
const MOUTH = { cx: 336, cy: 319, width: 92, jawWidth: 136 };

export function MusafirAvatarCanvas({
  state,
  expression = "attentive",
  getViseme,
  className = "",
}: MusafirAvatarCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const openCutoutRef = useRef<HTMLImageElement | null>(null);
  const closedCutoutRef = useRef<HTMLImageElement | null>(null);
  const stateRef = useRef<AvatarState>(state);
  const expressionRef = useRef<AvatarExpression>(expression);
  const getVisemeRef = useRef(getViseme);
  const [imageReady, setImageReady] = useState(false);

  stateRef.current = state;
  expressionRef.current = expression;
  getVisemeRef.current = getViseme;

  useEffect(() => {
    let loaded = 0;
    const onDone = () => {
      loaded++;
      if (loaded >= 2) setImageReady(true);
    };

    const openImg = new Image();
    openImg.src = "/assets/musafir-cutout.png";
    openImg.onload = () => {
      openCutoutRef.current = openImg;
      onDone();
    };
    openImg.onerror = onDone;

    const closedImg = new Image();
    closedImg.src = "/assets/musafir-closed.png";
    closedImg.onload = () => {
      closedCutoutRef.current = closedImg;
      onDone();
    };
    closedImg.onerror = onDone;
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

    let nextBlinkAt = performance.now() + 2600;
    let blinkProgress = -1;

    const drawEyelid = (
      ctx: CanvasRenderingContext2D,
      ex: number,
      ey: number,
      rx: number,
      ry: number,
      closeRatio: number
    ) => {
      if (closeRatio <= 0.02) return;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(ex, ey, rx, ry + 1, 0, 0, Math.PI * 2);
      ctx.clip();

      const lidHeight = (ry * 2 + 3) * closeRatio;
      const lidTop = ey - ry - 1.5;
      const grad = ctx.createLinearGradient(ex, lidTop, ex, lidTop + lidHeight);
      grad.addColorStop(0, "#9e725f");
      grad.addColorStop(0.75, "#835948");
      grad.addColorStop(1, "#57372c");
      ctx.fillStyle = grad;
      ctx.fillRect(ex - rx - 2, lidTop, rx * 2 + 4, lidHeight);

      ctx.strokeStyle = "rgba(28, 16, 12, 0.78)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(ex - rx + 2, lidTop + lidHeight - 0.6);
      ctx.quadraticCurveTo(
        ex,
        lidTop + lidHeight + 2.4 * closeRatio,
        ex + rx - 2,
        lidTop + lidHeight - 0.6
      );
      ctx.stroke();
      ctx.restore();
    };

    const drawArticulationRig = (
      ctx: CanvasRenderingContext2D,
      openImg: HTMLImageElement,
      closedImg: HTMLImageElement,
      v: VisemeFrame,
      browOffset: number,
      curState: AvatarState
    ) => {
      // Subtle expressive brow lift / furrow above glasses frame
      if (Math.abs(browOffset) > 0.2) {
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(LEFT_BROW.x, LEFT_BROW.y, LEFT_BROW.rx, LEFT_BROW.ry, -0.04, 0, Math.PI * 2);
        ctx.ellipse(RIGHT_BROW.x, RIGHT_BROW.y, RIGHT_BROW.rx, RIGHT_BROW.ry, 0.04, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(closedImg, 0, -browOffset, TEX_W, TEX_H);
        ctx.restore();
      }

      // Zygomatic cheek warmup when smiling warmly or vocalizing
      const cheekLift = Math.min(2.2, v.smile * 1.9 + v.aperture * 0.75);
      if (cheekLift > 0.65) {
        [
          { x: LEFT_EYE.x - 10, y: 274 },
          { x: RIGHT_EYE.x + 12, y: 272 },
        ].forEach((ck) => {
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(ck.x, ck.y, 26, 18, 0, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(closedImg, 0, -cheekLift * 0.65, TEX_W, TEX_H);
          ctx.restore();
        });
      }

      const jawDrop = Math.max(0, Math.min(20, v.aperture * 19));
      const scaleX = 1 + v.spread * 0.075 - v.pucker * 0.14 - v.funnel * 0.085;

      // Determine relaxed friendly closed-mouth vs open-smile visibility when silent/consonant
      const passiveOpenRatio =
        curState !== "speaking" && v.smile > 0.24 && v.lipClose < 0.99
          ? Math.min(0.65, (v.smile - 0.2) * 2.2)
          : 0;

      // Closed lip / bilabial closure layer (sil, M/B/P, F/V, listening, serious)
      if (jawDrop < 0.8 || v.lipClose > 0.82) {
        const closeAlpha =
          jawDrop < 0.8 ? Math.max(0.35, 1 - passiveOpenRatio) : Math.min(1, v.lipClose);
        if (closeAlpha > 0.02) {
          ctx.save();
          ctx.globalAlpha = closeAlpha;
          ctx.beginPath();
          ctx.ellipse(MOUTH.cx, MOUTH.cy + 1, 52, 26, -0.03, 0, Math.PI * 2);
          ctx.clip();
          const purseOffset = v.visemeCode === "PP" ? -1.4 : 0;
          ctx.translate(MOUTH.cx, MOUTH.cy + purseOffset);
          ctx.scale(scaleX, 1);
          ctx.translate(-MOUTH.cx, -MOUTH.cy);
          ctx.drawImage(closedImg, 0, 0, TEX_W, TEX_H);
          ctx.restore();
        }
        return;
      }

      // Active speech articulation: blend open upper teeth + shaded cavity + moving lower jaw/beard
      const openHalfW = Math.max(16, MOUTH.width * 0.44 * scaleX - v.pucker * 9);
      const upperLipY = MOUTH.cy - 5.5 - jawDrop * 0.08;
      const lowerLipTopY = MOUTH.cy + 2.5 + jawDrop * 0.88;

      // Dark oral cavity interior
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(MOUTH.cx - openHalfW, MOUTH.cy - 2);
      ctx.quadraticCurveTo(MOUTH.cx, upperLipY, MOUTH.cx + openHalfW, MOUTH.cy - 2);
      ctx.quadraticCurveTo(MOUTH.cx, lowerLipTopY + 5, MOUTH.cx - openHalfW, MOUTH.cy - 2);
      ctx.closePath();

      const cavityGrad = ctx.createLinearGradient(MOUTH.cx, upperLipY, MOUTH.cx, lowerLipTopY + 5);
      cavityGrad.addColorStop(0, "#1d0908");
      cavityGrad.addColorStop(0.55, "#3a1614");
      cavityGrad.addColorStop(1, "#5c2520");
      ctx.fillStyle = cavityGrad;
      ctx.fill();

      // Natural upper teeth revealed inside aperture (using actual teeth pixels from openImg)
      if (jawDrop > 1.8) {
        ctx.save();
        ctx.clip();
        ctx.drawImage(
          openImg,
          MOUTH.cx - 46,
          MOUTH.cy - 8,
          92,
          Math.min(13, 6 + jawDrop * 0.35),
          MOUTH.cx - 46 * scaleX,
          upperLipY + 1,
          92 * scaleX,
          Math.min(13, 6 + jawDrop * 0.35)
        );
        ctx.restore();
      }
      ctx.restore();

      // Moving lower lip + bearded goatee jaw (anchored from closedImg for zero double-teeth artifact)
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(
        MOUTH.cx,
        MOUTH.cy + 29 + jawDrop * 0.42,
        MOUTH.jawWidth * 0.50,
        34 + jawDrop * 0.38,
        0,
        0,
        Math.PI * 2
      );
      ctx.clip();
      ctx.translate(MOUTH.cx, MOUTH.cy + jawDrop * 0.85);
      ctx.scale(scaleX, 1);
      ctx.translate(-MOUTH.cx, -MOUTH.cy);
      ctx.drawImage(closedImg, 0, 0, TEX_W, TEX_H);
      ctx.restore();
    };

    const renderFrame = (now: number) => {
      const canvas = canvasRef.current;
      const openImg = openCutoutRef.current;
      const closedImg = closedCutoutRef.current || openImg;
      if (!canvas || !openImg || !closedImg) {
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
        blinkProgress += 0.17;
        if (blinkProgress >= 1) {
          blinkProgress = -1;
          nextBlinkAt = now + 2600 + (Math.sin(t * 17.3) * 0.5 + 0.5) * 3200;
        } else {
          blinkClose = Math.sin(blinkProgress * Math.PI);
        }
      }

      let targetBreath = Math.sin(t * 1.42) * 1.4;
      let targetNod = 0;
      let targetTilt = 0;
      let targetBrow = 0;
      let targetGx = 0;
      let targetGy = 0;

      if (curState === "idle") {
        targetNod = Math.sin(t * 0.85) * 1.1;
        targetTilt = Math.sin(t * 0.5) * 0.008;
        targetBrow = Math.sin(t * 0.65) * 0.55 + (v.browBias || 0) * 1.0;
        targetGx = Math.sin(t * 0.42) * 0.75;
        targetGy = Math.cos(t * 0.35) * 0.35;
      } else if (curState === "listening") {
        targetNod = 2.2 + Math.sin(t * 1.75) * 1.1;
        targetTilt = -0.02 + Math.sin(t * 0.85) * 0.004;
        targetBrow = 2.2 + Math.sin(t * 1.35) * 0.35;
      } else if (curState === "thinking") {
        targetNod = -1.2;
        targetTilt = 0.014;
        targetBrow = -1.1;
        targetGx = Math.sin(t * 2.1) * 1.3;
        targetGy = -1.1;
      } else if (curState === "speaking") {
        const cadence = v.energy;
        const speedMul = curExpr === "serious" ? 2.4 : curExpr === "explanatory" ? 2.8 : 3.3;
        const nodAmp = curExpr === "serious" ? 2.9 : 4.1;
        targetNod = cadence * nodAmp * Math.sin(t * speedMul) + cadence * (curExpr === "serious" ? 0.7 : 1.3);
        targetTilt = Math.sin(t * 1.15) * (curExpr === "explanatory" ? 0.02 : 0.015) * (0.45 + cadence * 0.8);
        targetBrow = cadence * (curExpr === "serious" ? 1.2 : 2.9) + (v.browBias || 0) * 1.9;
        targetGx = Math.sin(t * 0.72) * 0.35;
      } else if (curState === "success") {
        targetNod = 2.8;
        targetTilt = 0.008;
        targetBrow = 2.2;
      } else if (curState === "interrupted") {
        targetNod = -2.0;
        targetTilt = 0.004;
        targetBrow = 2.8;
      } else if (curState === "error") {
        targetNod = 1.2;
        targetTilt = -0.012;
        targetBrow = -1.2;
      }

      curBreath += (targetBreath - curBreath) * 0.08;
      curNod += (targetNod - curNod) * 0.11;
      curTilt += (targetTilt - curTilt) * 0.08;
      curBrowLift += (targetBrow - curBrowLift) * 0.1;
      curGazeX += (targetGx - curGazeX) * 0.1;
      curGazeY += (targetGy - curGazeY) * 0.1;

      ctx.clearRect(0, 0, TEX_W, TEX_H);

      // 1. Anchored Navy Suit Torso & Folded Arms with gentle chest breathing
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, COLLAR_SPLIT_Y - 10, TEX_W, TEX_H - (COLLAR_SPLIT_Y - 10));
      ctx.clip();
      ctx.drawImage(closedImg, 0, curBreath * 0.7, TEX_W, TEX_H);
      ctx.restore();

      // 2. Articulated Head & Neck rotating smoothly around neck pivot
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(TEX_W, 0);
      ctx.lineTo(TEX_W, COLLAR_SPLIT_Y + 6);
      ctx.quadraticCurveTo(NECK_PIVOT_X, COLLAR_SPLIT_Y + 26, 0, COLLAR_SPLIT_Y + 6);
      ctx.closePath();
      ctx.clip();

      ctx.translate(NECK_PIVOT_X, NECK_PIVOT_Y + curNod + curBreath * 0.45);
      ctx.rotate(curTilt);
      ctx.translate(-NECK_PIVOT_X, -NECK_PIVOT_Y);

      ctx.drawImage(closedImg, 0, 0, TEX_W, TEX_H);

      // Subtle eye iris gaze adjustments clipped strictly inside glasses lenses
      if (Math.abs(curGazeX) > 0.25 || Math.abs(curGazeY) > 0.25) {
        [LEFT_EYE, RIGHT_EYE].forEach((eye) => {
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(eye.x, eye.y, 10, 6.2, 0, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(
            closedImg,
            eye.x - 10,
            eye.y - 6.5,
            20,
            13,
            eye.x - 10 + curGazeX,
            eye.y - 6.5 + curGazeY,
            20,
            13
          );
          ctx.restore();
        });
      }

      drawArticulationRig(ctx, openImg, closedImg, v, curBrowLift, curState);
      drawEyelid(ctx, LEFT_EYE.x, LEFT_EYE.y, LEFT_EYE.rx, LEFT_EYE.ry, blinkClose);
      drawEyelid(ctx, RIGHT_EYE.x, RIGHT_EYE.y, RIGHT_EYE.rx, RIGHT_EYE.ry, blinkClose);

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
        width={TEX_W}
        height={TEX_H}
        aria-label="MUSAFIR AI Interactive Conversational Portrait"
        className="h-full w-full object-contain object-bottom drop-shadow-[0_24px_48px_rgba(10,26,58,0.22)]"
      />
      {!imageReady && (
        <img
          src="/assets/musafir-avatar.jpg"
          alt="MUSAFIR AI"
          className="absolute inset-0 h-full w-full object-contain object-bottom"
        />
      )}
    </div>
  );
}
