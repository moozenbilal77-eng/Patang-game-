export type GameState = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export type Difficulty = 'easy' | 'classic' | 'pro';

export type RivalKind = 'scout' | 'fighter' | 'peacock';

export type PowerUpType = 'shield' | 'razor' | 'magnet';

export interface Point {
  x: number;
  y: number;
}

export interface TailSegment {
  x: number;
  y: number;
}

export interface KiteEntity {
  id: number;
  kind: RivalKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  anchorX: number;
  anchorY: number;
  targetX: number;
  targetY: number;
  size: number;
  tilt: number;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  tail: TailSegment[];
  tailSecondary?: TailSegment[];
  phase: number;
  cut: boolean;
  caught: boolean;
  spin: number;
  spinVel: number;
  cutTimer: number;
  state: 'patrol' | 'telegraph' | 'dive' | 'recover';
  stateTimer: number;
  attackCooldown: number;
  swayAmp: number;
  swayFreq: number;
}

export interface Collectible {
  id: number;
  kind: 'star' | 'powerup';
  powerUp?: PowerUpType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  phase: number;
  life: number;
}

export interface WindRing {
  id: number;
  x: number;
  y: number;
  vx: number;
  radius: number;
  phase: number;
  triggered: boolean;
  triggerAnim: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  rotation: number;
  rotationVel: number;
  shape: 'confetti' | 'spark' | 'petal' | 'ring';
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  subText?: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

export interface CloudEntity {
  x: number;
  y: number;
  scale: number;
  speed: number;
  opacity: number;
}

export interface ActivePowerUp {
  type: PowerUpType;
  remaining: number;
  duration: number;
}

export interface HudSnapshot {
  state: GameState;
  score: number;
  bestScore: number;
  isNewBest: boolean;
  lives: number;
  maxLives: number;
  cuts: number;
  caught: number;
  combo: number;
  comboTimerRatio: number;
  maxCombo: number;
  level: number;
  dashEnergy: number;
  dashing: boolean;
  hasShield: boolean;
  activePowerUps: ActivePowerUp[];
  difficulty: Difficulty;
  muted: boolean;
}

export interface StoredProgress {
  bestScores: Record<Difficulty, number>;
  totalCuts: number;
  bestCombo: number;
  muted: boolean;
  lastDifficulty: Difficulty;
}
