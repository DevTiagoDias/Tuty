"use client";

import React, { useEffect, useRef, useState } from "react";
import { InputHandler } from "../engine/InputHandler";

export interface TouchControlsProps {
  input: InputHandler;
  variant: "overlay" | "inline";
}

type Direction = "left" | "right" | null;

export default function TouchControls({ input, variant }: TouchControlsProps) {
  const dpadRef = useRef<HTMLDivElement | null>(null);
  const dpadPointerIdRef = useRef<number | null>(null);
  const jumpPointerIdRef = useRef<number | null>(null);

  const [activeDir, setActiveDir] = useState<Direction>(null);
  const [jumpPressed, setJumpPressed] = useState(false);

  const applyDirection = (dir: Direction) => {
    input.setAction("left", dir === "left");
    input.setAction("right", dir === "right");
    setActiveDir(dir);
  };

  const applyJump = (pressed: boolean) => {
    input.setAction("jump", pressed);
    setJumpPressed(pressed);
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
      input.setAction("left", false);
      input.setAction("right", false);
      input.setAction("jump", false);
      setActiveDir(null);
      setJumpPressed(false);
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

  const dpadBtnSize = isOverlay
    ? "w-16 h-16 rounded-2xl text-2xl"
    : "w-16 h-16 rounded-2xl text-2xl";

  const jumpBtnSize = isOverlay
    ? "w-20 h-20 rounded-full text-xs tracking-wider"
    : "w-20 h-20 rounded-full text-xs tracking-wider";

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

      {/* Botão direito independente (multitoque real para andar + pular) */}
      <button
        type="button"
        aria-label="Pular"
        aria-pressed={jumpPressed}
        onPointerDown={handleJumpPointerDown}
        onPointerUp={handleJumpPointerRelease}
        onPointerCancel={handleJumpPointerRelease}
        onLostPointerCapture={handleJumpPointerRelease}
        onContextMenu={(e) => e.preventDefault()}
        className={`pointer-events-auto ${baseButton} ${jumpBtnSize} ${
          jumpPressed ? activeGlass : idleGlass
        }`}
      >
        PULAR
      </button>
    </div>
  );
}