import { useState } from 'react';
import { ArrowLeft, SlidersHorizontal, Trophy, Vote } from 'lucide-react';
import { DIFFICULTIES } from '../game/constants';
import { HUB_BASE_URL, HUB_VOTE_URL, ORIGINAL_REPO_URL } from '../game/hubApi';
import { AIM_SENS_MAX, AIM_SENS_MIN, AIM_SENS_STEP } from '../game/settings';
import type { Difficulty } from '../game/types';

interface TitleOverlayProps {
  difficulty: Difficulty;
  bestScore: number;
  aimSensitivity: number;
  isTouch: boolean;
  onSelectDifficulty: (diff: Difficulty) => void;
  onChangeAimSensitivity: (value: number) => void;
  onStart: () => void;
}

const DIFF_ORDER: Difficulty[] = ['easy', 'normal', 'hard'];

export function TitleOverlay({
  difficulty,
  bestScore,
  aimSensitivity,
  isTouch,
  onSelectDifficulty,
  onChangeAimSensitivity,
  onStart,
}: TitleOverlayProps) {
  const [showSens, setShowSens] = useState(false);

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between overflow-y-auto safe-area-pad">
      {/* Responsive scrim: stronger overall on mobile portrait, asymmetric left-third on desktop */}
      <div
        className="pointer-events-none fixed inset-0 sm:hidden"
        style={{
          background:
            'linear-gradient(180deg, rgba(11,15,22,0.88) 0%, rgba(11,15,22,0.74) 55%, rgba(11,15,22,0.86) 100%)',
        }}
      />
      <div
        className="pointer-events-none fixed inset-0 hidden sm:block"
        style={{
          background:
            'linear-gradient(96deg, rgba(11,15,22,0.92) 0%, rgba(11,15,22,0.74) 38%, rgba(11,15,22,0.12) 72%, rgba(11,15,22,0.22) 100%)',
        }}
      />

      {/* Main Title Lockup & Controls */}
      <div className="relative z-10 flex flex-1 items-center px-6 py-5 md:px-16 md:py-8">
        <div className="pointer-events-auto max-w-lg">
          {/* Custom inline SVG emblem + title lockup */}
          <div className="mb-3 flex flex-wrap items-center gap-3 md:mb-4">
            <svg
              width="42"
              height="42"
              viewBox="0 0 42 42"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <polygon
                points="21,2 38,11.5 38,30.5 21,40 4,30.5 4,11.5"
                fill="rgba(245, 158, 11, 0.16)"
                stroke="#f59e0b"
                strokeWidth="2"
              />
              <circle cx="21" cy="21" r="7" stroke="#f8fafc" strokeWidth="2" />
              <line x1="21" y1="8" x2="21" y2="14" stroke="#f59e0b" strokeWidth="2" />
              <line x1="21" y1="28" x2="21" y2="34" stroke="#f59e0b" strokeWidth="2" />
              <line x1="8" y1="21" x2="14" y2="21" stroke="#f59e0b" strokeWidth="2" />
              <line x1="28" y1="21" x2="34" y2="21" stroke="#f59e0b" strokeWidth="2" />
              <circle cx="21" cy="21" r="2" fill="#ef4444" />
            </svg>
            <div className="text-xs font-semibold tracking-[0.22em] text-amber-400 uppercase">
              Mode Team Deathmatch · 3 Menit
            </div>
            {bestScore > 0 && (
              <div className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/35 bg-slate-900/80 px-2.5 py-1 text-xs font-semibold text-amber-300">
                <Trophy className="h-3.5 w-3.5" />
                <span className="font-mono-num">Rekor {bestScore}</span>
              </div>
            )}
          </div>

          <h1 className="font-display text-5xl font-extrabold leading-[0.9] tracking-tight text-white uppercase sm:text-6xl md:text-7xl">
            Tactical Arena
            <span className="mt-1 block text-3xl font-bold tracking-[0.12em] text-amber-400 sm:text-4xl md:text-5xl">
              Bot Ops
            </span>
          </h1>

          <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-300 md:mt-4">
            Pertempuran FPS taktis 3D offline melawan squad Cyber Training Bots di arena tiga jalur. Incar kepala untuk skor critical lebih tinggi.
          </p>

          {/* Difficulty Selector */}
          <div className="mt-5 md:mt-7">
            <div className="mb-2 text-xs font-semibold tracking-wider text-slate-300 uppercase">
              Tingkat Kesulitan Bot
            </div>
            <div
              className="inline-flex rounded-lg bg-slate-900/90 p-1"
              role="group"
              aria-label="Tingkat kesulitan bot"
            >
              {DIFF_ORDER.map((id) => {
                const cfg = DIFFICULTIES[id];
                const active = difficulty === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSelectDifficulty(id)}
                    className={`min-w-[84px] rounded-md px-3.5 py-2 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 sm:min-w-[92px] sm:px-4 ${
                      active
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    {cfg.label}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 text-xs text-slate-300">
              {DIFFICULTIES[difficulty].subtitle}
            </div>
          </div>

          {/* Primary Start Action + compact sensitivity toggle */}
          <div className="mt-5 flex flex-wrap items-center gap-3 md:mt-7">
            <button
              type="button"
              data-start="true"
              onClick={onStart}
              className="font-display inline-flex items-center gap-3 rounded-lg bg-amber-500 px-7 py-3 text-2xl font-bold tracking-wider text-slate-950 uppercase transition-colors hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white md:px-8 md:py-3.5"
            >
              <span>Mulai Pertandingan</span>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
            </button>

            <button
              type="button"
              onClick={() => setShowSens((v) => !v)}
              aria-expanded={showSens}
              aria-label="Atur sensitivitas bidik"
              className="hud-plate inline-flex items-center gap-2 rounded-lg px-3.5 py-3 text-xs font-semibold text-slate-200 transition-colors hover:border-amber-400/60 hover:text-white"
            >
              <SlidersHorizontal className="h-4 w-4 text-amber-400" />
              <span className="font-mono-num">{aimSensitivity.toFixed(1)}x</span>
            </button>
          </div>

          {showSens && (
            <div className="hud-plate mt-3 max-w-xs rounded-lg px-4 py-3">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                <label htmlFor="title-aim-sens">Sensitivitas Bidik</label>
                <span className="font-mono-num text-amber-300">{aimSensitivity.toFixed(1)}x</span>
              </div>
              <input
                id="title-aim-sens"
                type="range"
                min={AIM_SENS_MIN}
                max={AIM_SENS_MAX}
                step={AIM_SENS_STEP}
                value={aimSensitivity}
                onChange={(e) => onChangeAimSensitivity(parseFloat(e.target.value))}
                className="mt-2 w-full accent-amber-400"
              />
            </div>
          )}

          {/* Hub Back & Vote links */}
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <a
              href={HUB_BASE_URL}
              className="hud-plate inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:border-slate-400 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Kembali</span>
            </a>
            <a
              href={HUB_VOTE_URL}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 transition-colors hover:bg-amber-500/25 hover:text-amber-200"
            >
              <Vote className="h-3.5 w-3.5" />
              <span>Vote Game Ini</span>
            </a>
          </div>
        </div>
      </div>

      {/* Bottom control hint + creator credit */}
      <div className="relative z-10 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 px-6 pb-4 md:px-16 md:pb-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-slate-200 hud-text-shadow">
          {isTouch ? (
            <>
              <span>Joystick Kiri Gerak</span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span>Geser Kanan Bidik</span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span>Tembak / Lompat / Isi di Kanan</span>
            </>
          ) : (
            <>
              <span>WASD Gerak</span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span>Shift Lari</span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span>Spasi Lompat</span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span>Klik Kiri Tembak</span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span>Klik Kanan Bidik</span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span>1-3 / Scroll Senjata</span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span>R Reload</span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span>ESC Pause</span>
            </>
          )}
        </div>

        <div className="pointer-events-auto rounded-md bg-slate-950/55 px-2.5 py-1 text-[11px] font-medium text-slate-200 backdrop-blur-[1px]">
          Karya <span className="font-semibold text-white">Nabil</span> ·{' '}
          <a
            href={ORIGINAL_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-amber-300 underline decoration-amber-400/60 underline-offset-2 hover:text-amber-200"
          >
            almaynabilsutrisna/GameAIStudio
          </a>
        </div>
      </div>
    </div>
  );
}
