export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type Difficulty = 'easy' | 'normal' | 'hard';

export type WeaponId = 'rifle' | 'pistol' | 'baton';

export type BotPolicy = 'flanker' | 'marksman' | 'aggressor';

export type ObstacleKind = 'wall' | 'containerBlue' | 'containerOrange' | 'crate' | 'concrete' | 'pillar' | 'platform';

export interface WeaponSpec {
  id: WeaponId;
  slot: 1 | 2 | 3;
  name: string;
  role: string;
  auto: boolean;
  melee: boolean;
  damageBody: number;
  damageHead: number;
  fireRate: number; // shots per second
  magSize: number; // 0 for melee
  reserveMax: number; // 0 for melee
  reloadTime: number; // seconds
  range: number; // meters
  spreadBase: number; // radians
  spreadMove: number;
  spreadAir: number;
  spreadAds: number;
  recoilKick: number;
  recoilSpread: number;
  adsFov: number;
  moveSpeedMult: number;
}

export interface DifficultyConfig {
  id: Difficulty;
  label: string;
  subtitle: string;
  botCount: number;
  botMaxHp: number;
  botSpeed: number;
  botReactionTime: number; // telegraph duration before firing
  botFireInterval: number;
  botDamage: number;
  botAccuracy: number; // 0..1 chance laser lands cleanly
  botDetectRange: number;
}

export interface ArenaObstacle {
  id: string;
  kind: ObstacleKind;
  x: number;
  y: number; // bottom Y
  z: number;
  w: number; // X size
  h: number; // Y height
  d: number; // Z size
  blocksBullets: boolean;
  blocksMovement: boolean;
  walkableTop?: boolean;
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface MinimapBot {
  x: number;
  z: number;
  alive: boolean;
  alerted: boolean;
}

export interface HudCallout {
  id: number;
  text: string;
  subtext?: string;
  tone: 'headshot' | 'streak' | 'kill' | 'info' | 'warning';
}

export interface WeaponSlotState {
  id: WeaponId;
  ammo: number;
  reserve: number;
}

export interface MatchSnapshot {
  outcome: 'victory' | 'defeat' | 'draw';
  difficulty: Difficulty;
  playerScore: number;
  botScore: number;
  bestScore: number;
  kills: number;
  deaths: number;
  headshots: number;
  shotsFired: number;
  shotsHit: number;
  durationSec: number;
}

export interface HudState {
  phase: GamePhase;
  difficulty: Difficulty;
  hp: number;
  maxHp: number;
  score: number;
  bestScore: number;
  botScore: number;
  kills: number;
  deaths: number;
  headshots: number;
  timeRemaining: number;
  weaponId: WeaponId;
  ammo: number;
  magSize: number;
  reserve: number;
  isReloading: boolean;
  reloadProgress: number;
  isAds: boolean;
  isSprinting: boolean;
  crosshairSpread: number;
  hitmarkerKind: 'none' | 'body' | 'head';
  damageFlash: number;
  damageAngle: number | null;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  minimapBots: MinimapBot[];
  callout: HudCallout | null;
  muted: boolean;
  aimSensitivity: number;
  pointerLocked: boolean;
  slots: WeaponSlotState[];
  snapshot: MatchSnapshot | null;
  respawnTimer: number;
}
