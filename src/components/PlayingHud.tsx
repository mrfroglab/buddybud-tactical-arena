import { useEffect, useState } from 'react';
import { Volume2, VolumeX, Pause, RotateCcw } from 'lucide-react';
import { WEAPON_ORDER, WEAPONS } from '../game/constants';
import { formatMatchTime } from '../game/rules';
import type { HudState, WeaponId } from '../game/types';
import { Minimap } from './Minimap';

interface PlayingHudProps {
  hud: HudState;
  isTouch: boolean;
  onSelectWeapon: (id: WeaponId) => void;
  onToggleMute: () => void;
  onPause: () => void;
  onRestart: () => void;
  onLockPointer: () => void;
}

export function PlayingHud({
  hud,
  isTouch,
  onSelectWeapon,
  onToggleMute,
  onPause,
  onRestart,
  onLockPointer,
}: PlayingHudProps) {
  const [ghostHp, setGhostHp] = useState(hud.hp);

  // Delayed trailing damage ghost bar on HP loss
  useEffect(() => {
    if (hud.hp >= ghostHp) {
      setGhostHp(hud.hp);
      return;
    }
    const timer = window.setTimeout(() => {
      setGhostHp(hud.hp);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [hud.hp, ghostHp]);

  const currentWeapon = WEAPONS[hud.weaponId];
  const hpPct = Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100));
  const ghostPct = Math.max(0, Math.min(100, (ghostHp / hud.maxHp) * 100));
  const gap = currentWeapon.melee ? 6 : hud.isAds ? 4 : Math.max(6, Math.min(34, 7 + hud.crosshairSpread));
  const isCriticalHp = hud.hp <= 30;
  const lowAmmo = !currentWeapon.melee && hud.ammo <= Math.max(3, Math.floor(currentWeapon.magSize * 0.25));

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden safe-area-pad">
      {/* Damage peripheral vignette */}
      {(hud.damageFlash > 0.01 || isCriticalHp) && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            boxShadow: `inset 0 0 120px rgba(220, 38, 38, ${Math.min(
              0.72,
              hud.damageFlash * 0.65 + (isCriticalHp ? 0.28 : 0),
            )})`,
          }}
        />
      )}

      {/* Directional damage arc near center */}
      {hud.damageAngle !== null && (
        <div
          className="pointer-events-none fixed top-1/2 left-1/2 h-36 w-36 -translate-x-1/2 -translate-y-1/2"
          style={{ transform: `translate(-50%, -50%) rotate(${(hud.damageAngle * 180) / Math.PI}deg)` }}
        >
          <div className="mx-auto h-2 w-12 rounded-full bg-red-500/90" />
        </div>
      )}

      {/* Center Dynamic Crosshair */}
      {hud.respawnTimer <= 0 && (
        <div
          className="pointer-events-none fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
          aria-hidden="true"
        >
          {/* Center dot */}
          <div
            className="h-1.5 w-1.5 rounded-full"
            style={{
              background: hud.hitmarkerKind === 'head' ? '#fbbf24' : '#22d3ee',
              boxShadow: '0 0 0 1px rgba(0,0,0,0.7)',
            }}
          />
          {!currentWeapon.melee && (
            <>
              <div
                className="absolute left-1/2 h-3 w-[2px] -translate-x-1/2 bg-white"
                style={{ bottom: `${gap}px`, boxShadow: '0 0 0 1px rgba(0,0,0,0.6)' }}
              />
              <div
                className="absolute left-1/2 h-3 w-[2px] -translate-x-1/2 bg-white"
                style={{ top: `${gap}px`, boxShadow: '0 0 0 1px rgba(0,0,0,0.6)' }}
              />
              <div
                className="absolute top-1/2 h-[2px] w-3 -translate-y-1/2 bg-white"
                style={{ right: `${gap}px`, boxShadow: '0 0 0 1px rgba(0,0,0,0.6)' }}
              />
              <div
                className="absolute top-1/2 h-[2px] w-3 -translate-y-1/2 bg-white"
                style={{ left: `${gap}px`, boxShadow: '0 0 0 1px rgba(0,0,0,0.6)' }}
              />
            </>
          )}

          {/* Hitmarker X flash */}
          {hud.hitmarkerKind !== 'none' && (
            <svg
              width="34"
              height="34"
              viewBox="0 0 34 34"
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
            >
              <g
                stroke={hud.hitmarkerKind === 'head' ? '#fbbf24' : '#ffffff'}
                strokeWidth={hud.hitmarkerKind === 'head' ? 3 : 2.2}
                strokeLinecap="round"
              >
                <line x1="6" y1="6" x2="12" y2="12" />
                <line x1="28" y1="6" x2="22" y2="12" />
                <line x1="6" y1="28" x2="12" y2="22" />
                <line x1="28" y1="28" x2="22" y2="22" />
              </g>
            </svg>
          )}

          {/* Reload progress ring directly around crosshair */}
          {hud.isReloading && (
            <div className="absolute top-10 left-1/2 w-24 -translate-x-1/2 text-center">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900/90">
                <div
                  className="h-full bg-amber-400 transition-[width] duration-75"
                  style={{ width: `${Math.round(hud.reloadProgress * 100)}%` }}
                />
              </div>
              <div className="mt-1 text-[10px] font-bold tracking-widest text-amber-300 uppercase hud-text-shadow">
                Reloading
              </div>
            </div>
          )}
        </div>
      )}

      {/* Top-Left Tactical Minimap (desktop only so touch view stays uncluttered) */}
      {!isTouch && (
        <div className="fixed top-4 left-4 hidden sm:block">
          <Minimap
            playerX={hud.playerX}
            playerZ={hud.playerZ}
            playerYaw={hud.playerYaw}
            bots={hud.minimapBots}
          />
        </div>
      )}

      {/* Scoreboard & Timer */}
      <div
        className={
          isTouch
            ? 'absolute top-2 left-2 flex flex-col items-start gap-1'
            : 'fixed top-4 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1'
        }
      >
        <div
          className={`hud-plate flex items-center rounded-lg ${
            isTouch ? 'gap-3 px-3 py-1.5' : 'gap-5 px-5 py-2'
          }`}
        >
          <div className="text-right">
            <div className="text-[9px] font-semibold tracking-wider text-cyan-300 uppercase sm:text-[10px]">
              Anda
            </div>
            <div
              className={`font-mono-num font-bold leading-none text-white ${
                isTouch ? 'text-lg' : 'text-2xl'
              }`}
              data-testid="hud-player-score"
            >
              {hud.score}
            </div>
          </div>

          <div
            className={`border-x border-slate-700/80 text-center ${
              isTouch ? 'px-2.5' : 'px-4'
            }`}
          >
            <div className="text-[9px] font-semibold tracking-wider text-slate-400 uppercase sm:text-[10px]">
              TDM
            </div>
            <div
              className={`font-mono-num font-bold leading-none ${
                isTouch ? 'text-lg' : 'text-2xl'
              } ${hud.timeRemaining <= 30 ? 'text-red-400' : 'text-amber-400'}`}
              data-testid="hud-timer"
            >
              {formatMatchTime(hud.timeRemaining)}
            </div>
          </div>

          <div className="text-left">
            <div className="text-[9px] font-semibold tracking-wider text-red-400 uppercase sm:text-[10px]">
              Bots
            </div>
            <div
              className={`font-mono-num font-bold leading-none text-white ${
                isTouch ? 'text-lg' : 'text-2xl'
              }`}
              data-testid="hud-bot-score"
            >
              {hud.botScore}
            </div>
          </div>
        </div>

        {/* Kill / Headshot mini readout */}
        <div className="text-[11px] font-semibold text-slate-200 hud-text-shadow">
          <span className="font-mono-num" data-testid="hud-kills">
            {hud.kills} K
          </span>
          <span className="mx-1.5 text-slate-400">·</span>
          <span className="font-mono-num text-amber-300" data-testid="hud-headshots">
            {hud.headshots} HS
          </span>
          <span className="mx-1.5 text-slate-400">·</span>
          <span className="font-mono-num text-slate-300">{hud.deaths} D</span>
        </div>
      </div>

      {/* Top-Right Compact Utility Controls */}
      <div
        className={`pointer-events-auto absolute flex items-center ${
          isTouch ? 'top-2 right-2 gap-1.5' : 'top-4 right-4 gap-2'
        }`}
      >
        <button
          type="button"
          tabIndex={-1}
          data-touch-control={isTouch ? 'true' : undefined}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          aria-label={hud.muted ? 'Aktifkan suara' : 'Bisukan suara'}
          className={`hud-plate flex items-center justify-center rounded-lg text-slate-200 transition-colors hover:border-amber-400/60 hover:text-white ${
            isTouch ? 'h-9 w-9' : 'h-10 w-10'
          }`}
        >
          {hud.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
        <button
          type="button"
          tabIndex={-1}
          data-touch-control={isTouch ? 'true' : undefined}
          onClick={(e) => {
            e.currentTarget.blur();
            onRestart();
          }}
          aria-label="Mulai ulang pertandingan"
          className={`hud-plate flex items-center justify-center rounded-lg text-slate-200 transition-colors hover:border-amber-400/60 hover:text-white ${
            isTouch ? 'h-9 w-9' : 'h-10 w-10'
          }`}
        >
          <RotateCcw className="h-4 w-4" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          data-touch-control={isTouch ? 'true' : undefined}
          onClick={(e) => {
            e.currentTarget.blur();
            onPause();
          }}
          aria-label="Jeda pertandingan"
          className={`hud-plate flex items-center justify-center rounded-lg text-slate-200 transition-colors hover:border-amber-400/60 hover:text-white ${
            isTouch ? 'h-9 w-9' : 'h-10 w-10'
          }`}
        >
          <Pause className="h-4 w-4" />
        </button>
      </div>

      {/* Center-Upper Tactical Callout Banner ("HEADSHOT!", "DOUBLE KILL!") */}
      {hud.callout && (
        <div
          key={hud.callout.id}
          className={`pointer-events-none fixed left-1/2 max-w-[90vw] -translate-x-1/2 text-center ${
            isTouch ? 'top-[146px] sm:top-2' : 'top-28'
          }`}
        >
          <div className={`hud-plate inline-flex flex-col items-center rounded-lg ${isTouch ? 'px-3.5 py-1' : 'px-5 py-1.5'}`}>
            <div
              className={`font-display font-extrabold leading-tight tracking-wider uppercase whitespace-nowrap ${
                isTouch ? 'text-xl sm:text-2xl' : 'text-3xl'
              } ${
                hud.callout.tone === 'headshot'
                  ? 'text-amber-300'
                  : hud.callout.tone === 'streak'
                    ? 'text-orange-400'
                    : hud.callout.tone === 'warning'
                      ? 'text-red-400'
                      : 'text-cyan-300'
              }`}
            >
              {hud.callout.text}
            </div>
            {hud.callout.subtext && (
              <div className="text-[10px] font-semibold tracking-widest text-slate-200 uppercase sm:text-[11px]">
                {hud.callout.subtext}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Respawn notice */}
      {hud.respawnTimer > 0 && (
        <div className="pointer-events-none fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-center">
          <div className="hud-plate rounded-lg px-6 py-4">
            <div className="font-display text-3xl font-bold tracking-wider text-red-400 uppercase">
              Anda Gugur
            </div>
            <div className="mt-1 text-sm text-slate-200">
              Respawn dalam <span className="font-mono-num font-bold text-amber-300">{hud.respawnTimer.toFixed(1)}d</span>
            </div>
          </div>
        </div>
      )}

      {/* Subtle Pointer Lock helper pill when unlocked during active match (desktop only) */}
      {!isTouch && !hud.pointerLocked && hud.respawnTimer <= 0 && (
        <div className="pointer-events-auto fixed bottom-24 left-1/2 -translate-x-1/2">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onLockPointer();
            }}
            className="hud-plate rounded-lg px-4 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-400/60"
          >
            Klik arena untuk mengunci mouse · Panah untuk menoleh
          </button>
        </div>
      )}

      {/* HP Bar: upper-left on touch (clears joystick), bottom-left on desktop */}
      <div
        className={
          isTouch
            ? 'absolute top-[74px] left-2 w-32 sm:w-36'
            : 'fixed bottom-4 left-4 w-64 max-w-[44vw]'
        }
      >
        <div className={`hud-plate rounded-lg ${isTouch ? 'px-2.5 py-1.5' : 'px-4 py-3'}`}>
          <div className="flex items-end justify-between">
            <div>
              <div className="text-[9px] font-semibold tracking-widest text-slate-400 uppercase sm:text-[10px]">
                {isTouch ? 'HP' : 'Kesehatan'}
              </div>
              <div
                className={`font-mono-num font-bold leading-none ${
                  isTouch ? 'text-xl' : 'text-3xl'
                } ${isCriticalHp ? 'text-red-400' : 'text-white'}`}
                data-testid="hud-hp"
              >
                {hud.hp}
              </div>
            </div>
            <div className="text-right text-[10px] font-semibold tracking-wider text-slate-300 uppercase sm:text-[11px]">
              {hud.isSprinting ? 'Sprint' : hud.isAds ? 'Zoom' : 'Siap'}
            </div>
          </div>

          <div className={`relative w-full overflow-hidden rounded bg-slate-800 ${isTouch ? 'mt-1.5 h-2' : 'mt-2.5 h-2.5'}`}>
            {/* Delayed trailing damage ghost bar */}
            <div
              className="absolute inset-y-0 left-0 bg-amber-300/80 transition-[width] duration-300"
              style={{ width: `${ghostPct}%` }}
            />
            <div
              className={`absolute inset-y-0 left-0 transition-[width] duration-75 ${
                isCriticalHp ? 'bg-red-500' : hud.hp <= 60 ? 'bg-amber-400' : 'bg-cyan-400'
              }`}
              style={{ width: `${hpPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Weapon Name, Ammo & Slot Switcher: upper-right on touch (clears fire cluster), bottom-right on desktop */}
      <div
        className={`pointer-events-auto flex flex-col items-end gap-1.5 ${
          isTouch ? 'absolute top-[52px] right-2 z-30' : 'fixed right-4 bottom-4 gap-2'
        }`}
      >
        <div
          className={`hud-plate rounded-lg text-right ${
            isTouch ? 'px-2.5 py-1.5' : 'min-w-[240px] px-4 py-3'
          }`}
        >
          <div
            className={`font-display font-bold tracking-wider text-amber-300 uppercase ${
              isTouch ? 'text-xs leading-tight' : 'text-lg'
            }`}
            data-testid="hud-weapon-name"
          >
            {isTouch ? (hud.weaponId === 'rifle' ? 'Pulse Rifle' : hud.weaponId === 'pistol' ? 'Pistol' : 'Baton') : currentWeapon.name}
          </div>
          <div className="mt-0.5 flex items-baseline justify-end gap-1.5 sm:gap-2">
            {currentWeapon.melee ? (
              <span className={`font-mono-num font-bold leading-none text-cyan-300 ${isTouch ? 'text-xl' : 'text-3xl'}`}>
                ∞
              </span>
            ) : (
              <>
                <span
                  className={`font-mono-num font-bold leading-none ${
                    isTouch ? 'text-xl' : 'text-3xl'
                  } ${lowAmmo ? 'text-red-400' : 'text-white'}`}
                  data-testid="hud-ammo"
                >
                  {hud.ammo}
                </span>
                <span className={`font-mono-num font-medium text-slate-400 ${isTouch ? 'text-xs' : 'text-sm'}`}>
                  / {hud.reserve}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Compact 1-2-3 Weapon Selector */}
        <div className="flex items-center gap-1 sm:gap-1.5">
          {WEAPON_ORDER.map((id) => {
            const spec = WEAPONS[id];
            const active = hud.weaponId === id;
            const slotState = hud.slots.find((s) => s.id === id);
            return (
              <button
                key={id}
                type="button"
                tabIndex={-1}
                data-touch-control={isTouch ? 'true' : undefined}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSelectWeapon(id);
                }}
                aria-label={`Pilih senjata ${spec.slot}: ${spec.name}`}
                className={`rounded-md border text-left transition-colors ${
                  isTouch ? 'px-2 py-1' : 'px-2.5 py-1.5'
                } ${
                  active
                    ? 'border-amber-400 bg-[#131a24] text-white'
                    : 'border-slate-700/80 bg-[#0e131b]/80 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center gap-1">
                  <span className="font-mono-num text-[10px] font-bold text-amber-400">
                    {spec.slot}
                  </span>
                  <span className="text-[10px] font-semibold whitespace-nowrap sm:text-[11px]">
                    {id === 'rifle' ? 'Rifle' : id === 'pistol' ? 'Pistol' : 'Baton'}
                  </span>
                </div>
                {!isTouch && (
                  <div className="font-mono-num mt-0.5 text-[10px] text-slate-400">
                    {spec.melee ? 'Melee' : `${slotState?.ammo ?? spec.magSize}/${slotState?.reserve ?? spec.reserveMax}`}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
