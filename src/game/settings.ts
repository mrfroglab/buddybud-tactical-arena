export const SETTINGS_KEY = 'tactical-arena-bot-ops-settings-v1';

export const AIM_SENS_MIN = 0.4;
export const AIM_SENS_MAX = 2.5;
export const AIM_SENS_STEP = 0.1;
export const AIM_SENS_DEFAULT = 1.0;

export function clampAimSensitivity(value: number): number {
  if (!Number.isFinite(value)) return AIM_SENS_DEFAULT;
  const clamped = Math.max(AIM_SENS_MIN, Math.min(AIM_SENS_MAX, value));
  return Math.round(clamped * 10) / 10;
}

export function loadAimSensitivity(): number {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return AIM_SENS_DEFAULT;
    const parsed = JSON.parse(raw) as { aimSensitivity?: unknown };
    return clampAimSensitivity(Number(parsed?.aimSensitivity));
  } catch {
    return AIM_SENS_DEFAULT;
  }
}

export function saveAimSensitivity(value: number): void {
  const clean = clampAimSensitivity(value);
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aimSensitivity: clean }));
  } catch {
    // Ignore storage quota or privacy restrictions
  }
}

export function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const hasTouchPoints = (navigator.maxTouchPoints || 0) > 0;
  const noHover = window.matchMedia?.('(hover: none)').matches ?? false;
  return coarsePointer && (hasTouchPoints || noHover);
}

export function detectLowEndMobile(isTouch: boolean): boolean {
  if (!isTouch || typeof navigator === 'undefined') return false;
  const cores = navigator.hardwareConcurrency || 8;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return cores <= 4 || (typeof mem === 'number' && mem <= 3);
}

export function computeTargetPixelRatio(
  devicePixelRatio: number,
  isSoftwareGl: boolean,
  isTouch: boolean,
  isLowEndMobile: boolean,
): number {
  if (isSoftwareGl) return 1;
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  if (isTouch) {
    return Math.min(safeDpr, isLowEndMobile ? 1.25 : 1.5);
  }
  return Math.min(safeDpr, 2);
}

export function computeTouchAimDelta(
  dx: number,
  dy: number,
  sensitivity: number,
  isAds: boolean,
): { yawDelta: number; pitchDelta: number } {
  const sensMult = clampAimSensitivity(sensitivity);
  const baseRadPerPx = isAds ? 0.0029 : 0.0046;
  const rate = baseRadPerPx * sensMult;
  return {
    yawDelta: -dx * rate,
    pitchDelta: -dy * rate,
  };
}

export function mapJoystickVector(
  rawDx: number,
  rawDy: number,
  maxRadius: number,
  deadzone = 0.12,
  sprintThreshold = 0.88,
): { x: number; y: number; visualX: number; visualY: number; sprint: boolean } {
  if (maxRadius <= 0) {
    return { x: 0, y: 0, visualX: 0, visualY: 0, sprint: false };
  }
  const dist = Math.hypot(rawDx, rawDy);
  if (dist < 1e-4) {
    return { x: 0, y: 0, visualX: 0, visualY: 0, sprint: false };
  }
  const clampedDist = Math.min(dist, maxRadius);
  const visualX = (rawDx / dist) * clampedDist;
  const visualY = (rawDy / dist) * clampedDist;
  const norm = clampedDist / maxRadius;
  if (norm <= deadzone) {
    return { x: 0, y: 0, visualX, visualY, sprint: false };
  }
  const scaled = (norm - deadzone) / (1 - deadzone);
  const nx = (rawDx / dist) * scaled;
  // Screen Y increases downward, forward movement is positive Y
  const ny = (-rawDy / dist) * scaled;
  return {
    x: nx,
    y: ny,
    visualX,
    visualY,
    sprint: norm >= sprintThreshold && ny > 0.5,
  };
}
