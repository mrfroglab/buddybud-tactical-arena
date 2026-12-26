import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Crosshair, Focus, RotateCw, Swords } from 'lucide-react';
import { WEAPONS } from '../game/constants';
import { mapJoystickVector } from '../game/settings';
import type { WeaponId } from '../game/types';

interface TouchControlsProps {
  weaponId: WeaponId;
  ammo: number;
  reserve: number;
  isReloading: boolean;
  isAds: boolean;
  onMove: (x: number, y: number, sprint: boolean) => void;
  onLookDelta: (dx: number, dy: number) => void;
  onFireChange: (held: boolean) => void;
  onJump: () => void;
  onReload: () => void;
  onToggleAds: () => void;
}

const JOYSTICK_MAX_RADIUS = 44;

export function TouchControls({
  weaponId,
  ammo,
  reserve,
  isReloading,
  isAds,
  onMove,
  onLookDelta,
  onFireChange,
  onJump,
  onReload,
  onToggleAds,
}: TouchControlsProps) {
  const isMelee = WEAPONS[weaponId].melee;
  const lowAmmo = !isMelee && ammo <= Math.max(3, Math.floor(WEAPONS[weaponId].magSize * 0.25));

  // Joystick state
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const joyPointerId = useRef<number | null>(null);
  const joyCenter = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number; sprint: boolean }>({
    x: 0,
    y: 0,
    sprint: false,
  });

  // Aim drag pad state
  const aimPointerId = useRef<number | null>(null);
  const aimLast = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Fire button (also allows thumb drag to aim while shooting)
  const firePointerId = useRef<number | null>(null);
  const fireLast = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [firing, setFiring] = useState(false);

  // Ensure stuck inputs are released on unmount
  useEffect(() => {
    return () => {
      onMove(0, 0, false);
      onFireChange(false);
    };
  }, [onMove, onFireChange]);

  const handleJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerId.current !== null) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = joyBaseRef.current?.getBoundingClientRect();
    if (!rect) return;
    joyPointerId.current = e.pointerId;
    joyCenter.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    e.currentTarget.setPointerCapture(e.pointerId);
    const res = mapJoystickVector(
      e.clientX - joyCenter.current.x,
      e.clientY - joyCenter.current.y,
      JOYSTICK_MAX_RADIUS,
    );
    setKnobOffset({ x: res.visualX, y: res.visualY, sprint: res.sprint });
    onMove(res.x, res.y, res.sprint);
  };

  const handleJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerId.current !== e.pointerId) return;
    e.preventDefault();
    const res = mapJoystickVector(
      e.clientX - joyCenter.current.x,
      e.clientY - joyCenter.current.y,
      JOYSTICK_MAX_RADIUS,
    );
    setKnobOffset({ x: res.visualX, y: res.visualY, sprint: res.sprint });
    onMove(res.x, res.y, res.sprint);
  };

  const releaseJoy = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerId.current !== e.pointerId) return;
    joyPointerId.current = null;
    setKnobOffset({ x: 0, y: 0, sprint: false });
    onMove(0, 0, false);
  };

  const handleAimDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (aimPointerId.current !== null) return;
    e.preventDefault();
    aimPointerId.current = e.pointerId;
    aimLast.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleAimMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (aimPointerId.current !== e.pointerId) return;
    e.preventDefault();
    const dx = e.clientX - aimLast.current.x;
    const dy = e.clientY - aimLast.current.y;
    aimLast.current = { x: e.clientX, y: e.clientY };
    if (dx !== 0 || dy !== 0) {
      onLookDelta(dx, dy);
    }
  };

  const releaseAim = (e: React.PointerEvent<HTMLDivElement>) => {
    if (aimPointerId.current !== e.pointerId) return;
    aimPointerId.current = null;
  };

  const handleFireDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (firePointerId.current !== null) return;
    firePointerId.current = e.pointerId;
    fireLast.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
    setFiring(true);
    onFireChange(true);
  };

  const handleFireMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (firePointerId.current !== e.pointerId) return;
    e.preventDefault();
    const dx = e.clientX - fireLast.current.x;
    const dy = e.clientY - fireLast.current.y;
    fireLast.current = { x: e.clientX, y: e.clientY };
    if (dx !== 0 || dy !== 0) {
      onLookDelta(dx, dy);
    }
  };

  const releaseFire = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (firePointerId.current !== e.pointerId) return;
    firePointerId.current = null;
    setFiring(false);
    onFireChange(false);
  };

  return (
    <div
      data-touch-control="true"
      className="pointer-events-none fixed inset-0 z-20 select-none"
      style={{ touchAction: 'none' }}
    >
      {/* Right-side aim drag pad (behind buttons) */}
      <div
        data-touch-control="true"
        onPointerDown={handleAimDown}
        onPointerMove={handleAimMove}
        onPointerUp={releaseAim}
        onPointerCancel={releaseAim}
        onLostPointerCapture={releaseAim}
        aria-label="Area geser bidik"
        className="pointer-events-auto absolute top-28 right-0 bottom-0 left-[38%]"
        style={{ touchAction: 'none' }}
      />

      {/* Left Virtual Analog Joystick */}
      <div
        className="pointer-events-none absolute bottom-0 left-0 safe-area-pad"
      >
        <div
          ref={joyBaseRef}
          data-touch-control="true"
          onPointerDown={handleJoyDown}
          onPointerMove={handleJoyMove}
          onPointerUp={releaseJoy}
          onPointerCancel={releaseJoy}
          onLostPointerCapture={releaseJoy}
          role="application"
          aria-label="Joystick gerak"
          className={`pointer-events-auto relative m-4 flex h-[120px] w-[120px] items-center justify-center rounded-full border-2 bg-[#0b0f16]/45 backdrop-blur-[1px] sm:m-5 sm:h-[132px] sm:w-[132px] ${
            knobOffset.sprint ? 'border-amber-400/90' : 'border-slate-300/35'
          }`}
          style={{ touchAction: 'none' }}
        >
          {/* Sprint hint notch */}
          <div
            className={`absolute top-1.5 text-[9px] font-bold tracking-widest uppercase ${
              knobOffset.sprint ? 'text-amber-300' : 'text-slate-400/80'
            }`}
          >
            Lari
          </div>
          <div className="h-10 w-10 rounded-full border border-slate-300/20" />
          <div
            className={`pointer-events-none absolute h-12 w-12 rounded-full border-2 shadow-lg transition-colors ${
              knobOffset.sprint
                ? 'border-amber-300 bg-amber-500/80'
                : 'border-white/75 bg-slate-200/35'
            }`}
            style={{
              transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
            }}
          />
        </div>
      </div>

      {/* Right Action Cluster: ADS, Jump, Reload, Fire */}
      <div className="pointer-events-none absolute right-0 bottom-0 safe-area-pad">
        <div className="pointer-events-auto relative m-4 h-[156px] w-[166px] sm:m-5 sm:h-[164px] sm:w-[176px]">
          {/* Jump button (top-right above fire) */}
          <button
            type="button"
            data-touch-control="true"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onJump();
            }}
            aria-label="Lompat"
            className="absolute top-0 right-1 flex h-13 w-13 flex-col items-center justify-center rounded-full border border-slate-300/45 bg-[#0e131b]/72 text-white active:scale-95 active:border-cyan-300 active:bg-cyan-500/40"
            style={{ touchAction: 'none' }}
          >
            <ArrowUp className="h-5 w-5" />
            <span className="text-[9px] font-bold tracking-wider uppercase">Lompat</span>
          </button>

          {/* Reload button (middle-left of cluster) */}
          {!isMelee && (
            <button
              type="button"
              data-touch-control="true"
              disabled={isReloading || reserve <= 0}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onReload();
              }}
              aria-label="Reload senjata"
              className={`absolute top-3 left-0 flex h-12 w-12 flex-col items-center justify-center rounded-full border active:scale-95 ${
                isReloading
                  ? 'border-amber-400/70 bg-amber-500/30 text-amber-200'
                  : lowAmmo
                    ? 'border-red-400/80 bg-red-950/75 text-red-200'
                    : 'border-slate-300/45 bg-[#0e131b]/72 text-white active:border-amber-300 active:bg-amber-500/35'
              }`}
              style={{ touchAction: 'none' }}
            >
              <RotateCw className={`h-4 w-4 ${isReloading ? 'animate-spin' : ''}`} />
              <span className="text-[8px] font-bold tracking-wider uppercase">Isi</span>
            </button>
          )}

          {/* ADS / Zoom toggle button (bottom-left of cluster) */}
          {!isMelee && (
            <button
              type="button"
              data-touch-control="true"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onToggleAds();
              }}
              aria-label={isAds ? 'Matikan bidik zoom' : 'Aktifkan bidik zoom'}
              aria-pressed={isAds}
              className={`absolute bottom-2 left-1 flex h-13 w-13 flex-col items-center justify-center rounded-full border active:scale-95 ${
                isAds
                  ? 'border-cyan-300 bg-cyan-500/45 text-white'
                  : 'border-slate-300/45 bg-[#0e131b]/72 text-slate-100'
              }`}
              style={{ touchAction: 'none' }}
            >
              <Focus className="h-5 w-5" />
              <span className="text-[9px] font-bold tracking-wider uppercase">Bidik</span>
            </button>
          )}

          {/* Primary Fire Button (supports drag-to-aim while firing) */}
          <button
            type="button"
            data-touch-control="true"
            onPointerDown={handleFireDown}
            onPointerMove={handleFireMove}
            onPointerUp={releaseFire}
            onPointerCancel={releaseFire}
            onLostPointerCapture={releaseFire}
            aria-label={isMelee ? 'Serang melee' : 'Tembak'}
            className={`absolute right-0 bottom-0 flex h-[78px] w-[78px] flex-col items-center justify-center rounded-full border-2 shadow-xl transition-transform ${
              firing
                ? 'scale-95 border-white bg-amber-400 text-slate-950'
                : 'border-amber-300/90 bg-amber-500/85 text-slate-950'
            }`}
            style={{ touchAction: 'none' }}
          >
            {isMelee ? <Swords className="h-7 w-7" /> : <Crosshair className="h-7 w-7" />}
            <span className="font-display text-xs font-extrabold tracking-widest uppercase">
              {isMelee ? 'Serang' : 'Tembak'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
