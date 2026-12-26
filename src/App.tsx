import { useCallback, useEffect, useRef, useState } from 'react';
import { PlayingHud } from './components/PlayingHud';
import { MatchEndModal, PauseModal } from './components/StatusModals';
import { TitleOverlay } from './components/TitleOverlay';
import { TouchControls } from './components/TouchControls';
import { MATCH_DURATION_SEC, WEAPONS } from './game/constants';
import { TacticalFpsEngine } from './game/engine';
import { reportMatchPlay } from './game/hubApi';
import { createInitialWeaponSlots } from './game/rules';
import { AIM_SENS_DEFAULT, detectTouchDevice } from './game/settings';
import type { HudState } from './game/types';

const INITIAL_HUD: HudState = {
  phase: 'title',
  difficulty: 'normal',
  hp: 100,
  maxHp: 100,
  score: 0,
  bestScore: 0,
  botScore: 0,
  kills: 0,
  deaths: 0,
  headshots: 0,
  timeRemaining: MATCH_DURATION_SEC,
  weaponId: 'rifle',
  ammo: WEAPONS.rifle.magSize,
  magSize: WEAPONS.rifle.magSize,
  reserve: WEAPONS.rifle.reserveMax,
  isReloading: false,
  reloadProgress: 0,
  isAds: false,
  isSprinting: false,
  crosshairSpread: 4,
  hitmarkerKind: 'none',
  damageFlash: 0,
  damageAngle: null,
  playerX: 0,
  playerZ: 28.5,
  playerYaw: 0,
  minimapBots: [],
  callout: null,
  muted: false,
  aimSensitivity: AIM_SENS_DEFAULT,
  pointerLocked: false,
  slots: createInitialWeaponSlots(),
  snapshot: null,
  respawnTimer: 0,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<TacticalFpsEngine | null>(null);
  const [hud, setHud] = useState<HudState>(INITIAL_HUD);
  const [isTouch, setIsTouch] = useState<boolean>(() => detectTouchDevice());

  useEffect(() => {
    const mq = window.matchMedia?.('(pointer: coarse)');
    if (!mq) return;
    const handleChange = () => {
      const next = detectTouchDevice();
      setIsTouch(next);
      engineRef.current?.setTouchDevice(next);
    };
    mq.addEventListener?.('change', handleChange);
    return () => {
      mq.removeEventListener?.('change', handleChange);
    };
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new TacticalFpsEngine(container, (nextState) => {
      setHud(nextState);
    }, {
      isTouch: detectTouchDevice(),
      onMatchStart: () => {
        void reportMatchPlay();
      },
    });
    engineRef.current = engine;

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      engine.startMatch('normal');
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleTouchMove = useCallback((x: number, y: number, sprint: boolean) => {
    engineRef.current?.setTouchMove(x, y, sprint);
  }, []);

  const handleTouchLook = useCallback((dx: number, dy: number) => {
    engineRef.current?.applyTouchLook(dx, dy);
  }, []);

  const handleTouchFire = useCallback((held: boolean) => {
    engineRef.current?.setTouchFire(held);
  }, []);

  const handleTouchJump = useCallback(() => {
    engineRef.current?.triggerTouchJump();
  }, []);

  const handleTouchReload = useCallback(() => {
    engineRef.current?.requestReload();
  }, []);

  const handleTouchToggleAds = useCallback(() => {
    engineRef.current?.toggleTouchAds();
  }, []);

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-[#141921]">
      {/* Dedicated isolated WebGL canvas container - never re-mounted on HUD updates */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {hud.phase === 'title' && (
        <TitleOverlay
          difficulty={hud.difficulty}
          bestScore={hud.bestScore}
          aimSensitivity={hud.aimSensitivity}
          isTouch={isTouch}
          onSelectDifficulty={(diff) => engineRef.current?.setDifficulty(diff)}
          onChangeAimSensitivity={(val) => engineRef.current?.setAimSensitivity(val)}
          onStart={() => engineRef.current?.startMatch(hud.difficulty)}
        />
      )}

      {(hud.phase === 'playing' || hud.phase === 'paused') && (
        <PlayingHud
          hud={hud}
          isTouch={isTouch}
          onSelectWeapon={(id) => engineRef.current?.selectWeapon(id)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onPause={() => engineRef.current?.pauseMatch()}
          onRestart={() => engineRef.current?.startMatch(hud.difficulty)}
          onLockPointer={() => engineRef.current?.requestPointerLockSafe()}
        />
      )}

      {isTouch && hud.phase === 'playing' && (
        <TouchControls
          weaponId={hud.weaponId}
          ammo={hud.ammo}
          reserve={hud.reserve}
          isReloading={hud.isReloading}
          isAds={hud.isAds}
          onMove={handleTouchMove}
          onLookDelta={handleTouchLook}
          onFireChange={handleTouchFire}
          onJump={handleTouchJump}
          onReload={handleTouchReload}
          onToggleAds={handleTouchToggleAds}
        />
      )}

      {hud.phase === 'paused' && (
        <PauseModal
          hud={hud}
          onResume={() => engineRef.current?.resumeMatch()}
          onRestart={() => engineRef.current?.startMatch(hud.difficulty)}
          onTitle={() => engineRef.current?.returnToTitle()}
          onChangeAimSensitivity={(val) => engineRef.current?.setAimSensitivity(val)}
        />
      )}

      {hud.phase === 'gameover' && (
        <MatchEndModal
          hud={hud}
          onPlayAgain={() => engineRef.current?.startMatch(hud.difficulty)}
          onTitle={() => engineRef.current?.returnToTitle()}
        />
      )}
    </div>
  );
}
