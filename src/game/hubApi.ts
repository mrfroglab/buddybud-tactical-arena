export const HUB_BASE_URL = 'https://buddybud.hallojanu.me';
export const HUB_VOTE_URL = `${HUB_BASE_URL}/?vote=arena`;
export const ORIGINAL_REPO_URL = 'https://github.com/almaynabilsutrisna/GameAIStudio';
export const GAME_ID = 'arena';
export const PLAYER_NAME_KEY = 'tactical-arena-bot-ops-player-name-v1';

const MAX_SCORE = 1_000_000_000;
const REQUEST_TIMEOUT_MS = 5000;

export function sanitizePlayerName(name: string): string {
  if (typeof name !== 'string') return '';
  return name
    .replace(/[<>&"'`]/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 24);
}

export function normalizeScoreValue(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(0, Math.min(MAX_SCORE, Math.floor(score)));
}

export function loadSavedPlayerName(): string {
  try {
    return sanitizePlayerName(window.localStorage.getItem(PLAYER_NAME_KEY) || '');
  } catch {
    return '';
  }
}

export function savePlayerName(name: string): void {
  const clean = sanitizePlayerName(name);
  try {
    if (clean) {
      window.localStorage.setItem(PLAYER_NAME_KEY, clean);
    }
  } catch {
    // Ignore storage quota or privacy restrictions
  }
}

async function postHubJson(
  path: '/api/plays' | '/api/scores',
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
  keepalive = false,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${HUB_BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      keepalive,
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function reportMatchPlay(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  return postHubJson('/api/plays', { game: GAME_ID }, fetchImpl, true);
}

export async function submitHubScore(
  name: string,
  score: number,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; reason?: 'empty_name' | 'failed' }> {
  const cleanName = sanitizePlayerName(name);
  if (!cleanName) {
    return { ok: false, reason: 'empty_name' };
  }
  const normalizedScore = normalizeScoreValue(score);
  const ok = await postHubJson(
    '/api/scores',
    {
      game: GAME_ID,
      name: cleanName,
      score: normalizedScore,
    },
    fetchImpl,
  );
  if (!ok) {
    return { ok: false, reason: 'failed' };
  }
  return { ok: true };
}
