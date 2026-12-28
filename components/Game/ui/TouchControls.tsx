"use client";

import React, { useEffect, useRef, useState } from "react";
import { InputHandler } from "../engine/InputHandler";

export interface TouchControlsProps {
  input: InputHandler;
  variant: "overlay" | "inline";
  showFlash?: boolean;
}

type Direction = "left" | "right" | null;

export default function TouchControls({
  input,
  variant,
  showFlash = false,
}: TouchControlsProps) {
  const dpadRef = useRef<HTMLDivElement | null>(null);
  const dpadPointerIdRef = useRef<number | null>(null);
  const jumpPointerIdRef = useRef<number | null>(null);
  const flashPointerIdRef = useRef<number | null>(null);

  const [activeDir, setActiveDir] = useState<Direction>(null);
  const [jumpPressed, setJumpPressed] = useState(false);
  const [flashPressed, setFlashPressed] = useState(false);

  const applyDirection = (dir: Direction) => {
    input.setAction("left", dir === "left");
    input.setAction("right", dir === "right");
    setActiveDir(dir);
  };

  const applyJump = (pressed: boolean) => {
    input.setAction("jump", pressed);
    setJumpPressed(pressed);
  };

  const applyFlash = (pressed: boolean) => {
    input.setAction("flash", pressed);
    setFlashPressed(pressed);
  };

  const resolveDirection = (clientX: number): Direction => {
    const el = dpadRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const midX = rect.left + rect.width / 2;
    return clientX < midX ? "left" : "right";
  };

  useEffect(() => {
    const clearAll = () => {
      dpadPointerIdRef.current = null;
      jumpPointerIdRef.current = null;
      flashPointerIdRef.current = null;
      input.setAction("left", false);
      input.setAction("right", false);
      input.setAction("jump", false);
      input.setAction("flash", false);
      setActiveDir(null);
      setJumpPressed(false);
      setFlashPressed(false);
    };
    const handleVisibility = () => {
      if (document.hidden) clearAll();
    };

    window.addEventListener("blur", clearAll);
    window.addEventListener("pagehide", clearAll);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.removeEventListener("blur", clearAll);
      window.removeEventListener("pagehide", clearAll);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [input]);

  const handleDpadPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (dpadPointerIdRef.current !== null && dpadPointerIdRef.current !== e.pointerId) {
      return;
    }
    dpadPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    applyDirection(resolveDirection(e.clientX));
  };

  const handleDpadPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dpadPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    const nextDir = resolveDirection(e.clientX);
    if (nextDir !== activeDir) {
      applyDirection(nextDir);
    }
  };

  const handleDpadPointerRelease = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dpadPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dpadPointerIdRef.current = null;
    applyDirection(null);
  };

  const handleJumpPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (jumpPointerIdRef.current !== null && jumpPointerIdRef.current !== e.pointerId) {
      return;
    }
    jumpPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    applyJump(true);
  };

  const handleJumpPointerRelease = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (jumpPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    jumpPointerIdRef.current = null;
    applyJump(false);
  };

  const handleFlashPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (flashPointerIdRef.current !== null && flashPointerIdRef.current !== e.pointerId) {
      return;
    }
    flashPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    applyFlash(true);
  };

  const handleFlashPointerRelease = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (flashPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    flashPointerIdRef.current = null;
    applyFlash(false);
  };

  const isOverlay = variant === "overlay";

  const containerClass = isOverlay
    ? "absolute inset-x-0 bottom-0 z-20 flex items-end justify-between pointer-events-none touch-none select-none"
    : "w-full max-w-[800px] flex items-center justify-between px-3 py-4 mt-2 touch-none select-none";

  const overlayStyle: React.CSSProperties | undefined = isOverlay
    ? {
        paddingLeft: "max(16px, env(safe-area-inset-left))",
        paddingRight: "max(16px, env(safe-area-inset-right))",
        paddingBottom: "max(12px, env(safe-area-inset-bottom))",
      }
    : undefined;

  const baseButton =
    "flex items-center justify-center font-bold transition-all duration-75 select-none touch-none";

  const idleGlass = isOverlay
    ? "bg-white/10 border border-white/25 text-white/75 backdrop-blur-[2px]"
    : "bg-neutral-900/70 border border-white/15 text-white/90 shadow-lg";

  const activeGlass = isOverlay
    ? "bg-rose-500/35 border border-rose-300/70 text-white scale-95 shadow-[0_0_16px_rgba(251,113,133,0.35)] backdrop-blur-[2px]"
    : "bg-rose-500/45 border border-rose-300/75 text-white scale-95 shadow-[0_0_14px_rgba(251,113,133,0.35)]";

  const flashIdleGlass = isOverlay
    ? "bg-teal-400/15 border border-teal-200/35 text-white/85 backdrop-blur-[2px]"
    : "bg-teal-950/75 border border-teal-300/40 text-white/95 shadow-lg";

  const flashActiveGlass =
    "bg-amber-300/45 border border-amber-200/85 text-white scale-95 shadow-[0_0_18px_rgba(253,224,71,0.5)] backdrop-blur-[2px]";

  const dpadBtnSize = "w-16 h-16 rounded-2xl text-2xl";
  const jumpBtnSize = "w-20 h-20 rounded-full text-xs tracking-wider";

  return (
    <div
      className={containerClass}
      style={overlayStyle}
      onContextMenu={(e) => e.preventDefault()}
      data-touch-controls-variant={variant}
    >
      {/* D-Pad esquerdo deslizável (arraste o polegar entre ◀ e ▶ sem soltar) */}
      <div
        ref={dpadRef}
        role="group"
        aria-label="Controles de direção"
        onPointerDown={handleDpadPointerDown}
        onPointerMove={handleDpadPointerMove}
        onPointerUp={handleDpadPointerRelease}
        onPointerCancel={handleDpadPointerRelease}
        onLostPointerCapture={handleDpadPointerRelease}
        className="pointer-events-auto flex gap-3 touch-none select-none"
      >
        <div
          aria-label="Mover para a esquerda"
          aria-pressed={activeDir === "left"}
          className={`${baseButton} ${dpadBtnSize} ${
            activeDir === "left" ? activeGlass : idleGlass
          }`}
        >
          ◀
        </div>
        <div
          aria-label="Mover para a direita"
          aria-pressed={activeDir === "right"}
          className={`${baseButton} ${dpadBtnSize} ${
            activeDir === "right" ? activeGlass : idleGlass
          }`}
        >
          ▶
        </div>
      </div>

      {/* Botões direitos independentes (multitoque real: andar + pular + flash) */}
      <div className="pointer-events-auto flex items-end gap-3">
        {showFlash && (
          <button
            type="button"
            aria-label="Disparar flash da câmera"
            aria-pressed={flashPressed}
            onPointerDown={handleFlashPointerDown}
            onPointerUp={handleFlashPointerRelease}
            onPointerCancel={handleFlashPointerRelease}
            onLostPointerCapture={handleFlashPointerRelease}
            onContextMenu={(e) => e.preventDefault()}
            className={`${baseButton} w-16 h-16 rounded-full flex-col leading-none gap-0.5 ${
              flashPressed ? flashActiveGlass : flashIdleGlass
            }`}
          >
            <span className="text-lg" aria-hidden="true">
              📷
            </span>
            <span className="text-[10px] tracking-wider">FLASH</span>
          </button>
        )}

        <button
          type="button"
          aria-label="Pular"
          aria-pressed={jumpPressed}
          onPointerDown={handleJumpPointerDown}
          onPointerUp={handleJumpPointerRelease}
          onPointerCancel={handleJumpPointerRelease}
          onLostPointerCapture={handleJumpPointerRelease}
          onContextMenu={(e) => e.preventDefault()}
          className={`${baseButton} ${jumpBtnSize} ${
            jumpPressed ? activeGlass : idleGlass
          }`}
        >
          PULAR
        </button>
      </div>
    </div>
  );
}