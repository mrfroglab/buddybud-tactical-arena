import { useState, type FormEvent } from 'react';
import { ArrowLeft, Check, Send, Vote } from 'lucide-react';
import { DIFFICULTIES } from '../game/constants';
import {
  HUB_BASE_URL,
  HUB_VOTE_URL,
  ORIGINAL_REPO_URL,
  loadSavedPlayerName,
  sanitizePlayerName,
  savePlayerName,
  submitHubScore,
} from '../game/hubApi';
import { formatMatchTime } from '../game/rules';
import { AIM_SENS_MAX, AIM_SENS_MIN, AIM_SENS_STEP } from '../game/settings';
import type { HudState } from '../game/types';

interface PauseModalProps {
  hud: HudState;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
  onChangeAimSensitivity: (value: number) => void;
}

export function PauseModal({
  hud,
  onResume,
  onRestart,
  onTitle,
  onChangeAimSensitivity,
}: PauseModalProps) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090d14]/72 p-4 safe-area-pad">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pause-title"
        className="hud-plate max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-xl p-6 text-center sm:p-7"
      >
        <div className="text-xs font-semibold tracking-[0.2em] text-amber-400 uppercase">
          {DIFFICULTIES[hud.difficulty].label} · Sisa {formatMatchTime(hud.timeRemaining)}
        </div>
        <h2 id="pause-title" className="font-display mt-1 text-4xl font-bold tracking-wide text-white uppercase sm:text-5xl">
          Jeda
        </h2>

        <div className="mt-4 grid grid-cols-3 gap-3 border-y border-slate-700/80 py-3.5 sm:mt-5 sm:py-4">
          <div>
            <div className="text-[11px] text-slate-400 uppercase">Skor</div>
            <div className="font-mono-num mt-0.5 text-2xl font-bold text-white">{hud.score}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400 uppercase">Eliminasi</div>
            <div className="font-mono-num mt-0.5 text-2xl font-bold text-cyan-300">{hud.kills}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400 uppercase">Headshot</div>
            <div className="font-mono-num mt-0.5 text-2xl font-bold text-amber-300">{hud.headshots}</div>
          </div>
        </div>

        {/* Aim Sensitivity Slider */}
        <div className="mt-4 rounded-lg border border-slate-700/70 bg-slate-900/60 px-4 py-3 text-left">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
            <label htmlFor="pause-aim-sens">Sensitivitas Bidik</label>
            <span className="font-mono-num text-amber-300">{hud.aimSensitivity.toFixed(1)}x</span>
          </div>
          <input
            id="pause-aim-sens"
            type="range"
            min={AIM_SENS_MIN}
            max={AIM_SENS_MAX}
            step={AIM_SENS_STEP}
            value={hud.aimSensitivity}
            onChange={(e) => onChangeAimSensitivity(parseFloat(e.target.value))}
            className="mt-2 w-full accent-amber-400"
          />
        </div>

        <div className="mt-5 flex flex-col gap-2.5 sm:mt-6">
          <button
            type="button"
            onClick={onResume}
            className="font-display w-full rounded-lg bg-amber-500 py-3 text-xl font-bold tracking-wider text-slate-950 uppercase transition-colors hover:bg-amber-400"
          >
            Lanjutkan
          </button>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onRestart}
              className="rounded-lg border border-slate-600 bg-slate-800/80 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-700"
            >
              Mulai Ulang
            </button>
            <button
              type="button"
              onClick={onTitle}
              className="rounded-lg border border-slate-700 bg-slate-900/80 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:bg-slate-800"
            >
              Menu Utama
            </button>
          </div>
          <a
            href={HUB_BASE_URL}
            className="mt-1 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-slate-400 transition-colors hover:text-slate-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Kembali ke BuddyBud Hub</span>
          </a>
        </div>
      </div>
    </div>
  );
}

interface MatchEndModalProps {
  hud: HudState;
  onPlayAgain: () => void;
  onTitle: () => void;
}

export function MatchEndModal({ hud, onPlayAgain, onTitle }: MatchEndModalProps) {
  const snap = hud.snapshot;
  const [playerName, setPlayerName] = useState(() => loadSavedPlayerName());
  const [submitState, setSubmitState] = useState<'idle' | 'sending' | 'sent' | 'offline' | 'invalid'>('idle');

  if (!snap) return null;

  const accuracy = snap.shotsFired > 0 ? Math.round((snap.shotsHit / snap.shotsFired) * 100) : 0;
  const heading =
    snap.outcome === 'victory'
      ? 'Menang'
      : snap.outcome === 'defeat'
        ? 'Kalah'
        : 'Seri';
  const accentClass =
    snap.outcome === 'victory'
      ? 'text-cyan-300'
      : snap.outcome === 'defeat'
        ? 'text-red-400'
        : 'text-amber-300';

  const handleSubmitScore = async (e: FormEvent) => {
    e.preventDefault();
    if (submitState === 'sending' || submitState === 'sent') return;
    const clean = sanitizePlayerName(playerName);
    if (!clean) {
      setSubmitState('invalid');
      return;
    }
    savePlayerName(clean);
    setPlayerName(clean);
    setSubmitState('sending');
    const result = await submitHubScore(clean, snap.playerScore);
    if (result.ok) {
      setSubmitState('sent');
    } else if (result.reason === 'empty_name') {
      setSubmitState('invalid');
    } else {
      // Fail quietly while keeping the local high score intact
      setSubmitState('offline');
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090d14]/78 p-4 safe-area-pad">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="end-title"
        className="hud-plate max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-xl p-6 text-center sm:p-8"
      >
        <div className="text-xs font-semibold tracking-[0.2em] text-slate-400 uppercase">
          Team Deathmatch Selesai · {DIFFICULTIES[snap.difficulty].label}
        </div>
        <h2 id="end-title" className={`font-display mt-1 text-5xl font-extrabold tracking-wide uppercase sm:text-6xl ${accentClass}`}>
          {heading}
        </h2>

        <div className="mt-3 flex items-center justify-center gap-6 sm:mt-4">
          <div>
            <div className="text-xs text-cyan-300 uppercase">Anda</div>
            <div className="font-mono-num text-3xl font-bold text-white sm:text-4xl">{snap.playerScore}</div>
          </div>
          <div className="font-display text-2xl font-bold text-slate-500">VS</div>
          <div>
            <div className="text-xs text-red-400 uppercase">Bots</div>
            <div className="font-mono-num text-3xl font-bold text-white sm:text-4xl">{snap.botScore}</div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-4 gap-2 border-y border-slate-700/80 py-3.5 sm:mt-5 sm:py-4">
          <div>
            <div className="text-[11px] text-slate-400 uppercase">Kill</div>
            <div className="font-mono-num mt-0.5 text-xl font-bold text-white">{snap.kills}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400 uppercase">Headshot</div>
            <div className="font-mono-num mt-0.5 text-xl font-bold text-amber-300">{snap.headshots}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400 uppercase">Akurasi</div>
            <div className="font-mono-num mt-0.5 text-xl font-bold text-cyan-300">{accuracy}%</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400 uppercase">Rekor</div>
            <div className="font-mono-num mt-0.5 text-xl font-bold text-white">{snap.bestScore}</div>
          </div>
        </div>

        {/* Optional Hub leaderboard submission (fails silently) */}
        <form onSubmit={handleSubmitScore} className="mt-4 rounded-lg border border-slate-700/70 bg-slate-900/60 p-3 text-left">
          <label htmlFor="hub-player-name" className="block text-[11px] font-semibold tracking-wider text-slate-300 uppercase">
            Kirim Skor ke Leaderboard Hub (Opsional)
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id="hub-player-name"
              type="text"
              maxLength={24}
              value={playerName}
              disabled={submitState === 'sent' || submitState === 'sending'}
              onChange={(e) => {
                setPlayerName(e.target.value);
                if (submitState === 'invalid' || submitState === 'offline') {
                  setSubmitState('idle');
                }
              }}
              placeholder="Nama kamu"
              className="min-w-0 flex-1 select-text rounded-md border border-slate-600 bg-slate-950/90 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={submitState === 'sent' || submitState === 'sending'}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-bold uppercase transition-colors ${
                submitState === 'sent'
                  ? 'bg-emerald-600/80 text-white'
                  : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-60'
              }`}
            >
              {submitState === 'sent' ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Terkirim</span>
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  <span>{submitState === 'sending' ? 'Kirim...' : 'Kirim'}</span>
                </>
              )}
            </button>
          </div>
          {submitState === 'sent' && (
            <div className="mt-1.5 text-[11px] text-emerald-300">
              Skor berhasil dikirim ke leaderboard BuddyBud.
            </div>
          )}
          {submitState === 'invalid' && (
            <div className="mt-1.5 text-[11px] text-amber-300">
              Isi nama dulu sebelum mengirim skor.
            </div>
          )}
          {submitState === 'offline' && (
            <div className="mt-1.5 text-[11px] text-slate-400">
              Leaderboard sedang tidak terjangkau, rekor tetap tersimpan lokal.
            </div>
          )}
        </form>

        <div className="mt-5 flex flex-col gap-2.5 sm:mt-6 sm:flex-row">
          <button
            type="button"
            data-start="true"
            onClick={onPlayAgain}
            className="font-display flex-1 rounded-lg bg-amber-500 py-3 text-xl font-bold tracking-wider text-slate-950 uppercase transition-colors hover:bg-amber-400"
          >
            Main Lagi
          </button>
          <button
            type="button"
            onClick={onTitle}
            className="rounded-lg border border-slate-600 bg-slate-800/80 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-700"
          >
            Menu Utama
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5">
          <a
            href={HUB_BASE_URL}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:border-slate-500 hover:text-white"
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

        <div className="mt-3 text-[11px] text-slate-400">
          Karya Nabil ·{' '}
          <a
            href={ORIGINAL_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-amber-300/90 underline decoration-amber-400/40 underline-offset-2 hover:text-amber-200"
          >
            almaynabilsutrisna/GameAIStudio
          </a>
        </div>
      </div>
    </div>
  );
}
