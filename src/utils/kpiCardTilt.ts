import type React from 'react';

export interface KpiTiltDegrees {
  rotateX: number;
  rotateY: number;
  glowX: number;
  glowY: number;
}

const DEFAULT_MAX_TILT_DEG = 4.5;

/**
 * Computes clamped 3D perspective tilt angles and highlight coordinates from a
 * pointer position relative to a KPI card bounding box.
 */
export function computeKpiTiltDegrees(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  maxTiltDeg = DEFAULT_MAX_TILT_DEG
): KpiTiltDegrees {
  if (
    !rect ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    rect.width <= 0 ||
    rect.height <= 0
  ) {
    return { rotateX: 0, rotateY: 0, glowX: 50, glowY: 50 };
  }

  const ratioX = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  const ratioY = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));

  // Center-normalized offsets in [-1, 1]
  const normX = ratioX * 2 - 1;
  const normY = ratioY * 2 - 1;

  // Top edge tilts toward viewer (+rotateX), right edge tilts away (-rotateY -> +rotateY feels natural)
  const rotateX = Number((-normY * maxTiltDeg).toFixed(2));
  const rotateY = Number((normX * maxTiltDeg).toFixed(2));

  return {
    rotateX,
    rotateY,
    glowX: Number((ratioX * 100).toFixed(1)),
    glowY: Number((ratioY * 100).toFixed(1)),
  };
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function handleKpiTiltMouseMove(
  event: React.MouseEvent<HTMLElement>,
  maxTiltDeg = DEFAULT_MAX_TILT_DEG
): void {
  if (prefersReducedMotion()) return;
  const target = event.currentTarget;
  if (!target || typeof target.getBoundingClientRect !== 'function') return;

  const rect = target.getBoundingClientRect();
  const { rotateX, rotateY, glowX, glowY } = computeKpiTiltDegrees(
    event.clientX,
    event.clientY,
    rect,
    maxTiltDeg
  );

  target.style.setProperty('--kpi-rx', `${rotateX}deg`);
  target.style.setProperty('--kpi-ry', `${rotateY}deg`);
  target.style.setProperty('--kpi-glow-x', `${glowX}%`);
  target.style.setProperty('--kpi-glow-y', `${glowY}%`);
}

export function handleKpiTiltMouseLeave(event: React.MouseEvent<HTMLElement>): void {
  const target = event.currentTarget;
  if (!target) return;
  target.style.removeProperty('--kpi-rx');
  target.style.removeProperty('--kpi-ry');
  target.style.removeProperty('--kpi-glow-x');
  target.style.removeProperty('--kpi-glow-y');
}

export const kpiTiltHandlers = {
  onMouseMove: handleKpiTiltMouseMove,
  onMouseLeave: handleKpiTiltMouseLeave,
} as const;
