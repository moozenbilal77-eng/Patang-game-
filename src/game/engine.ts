import { GameAudio } from './audio';
import { loadProgress, recordGameResult, saveProgress } from './storage';
import type {
  ActivePowerUp,
  CloudEntity,
  Collectible,
  Difficulty,
  FloatingText,
  GameState,
  HudSnapshot,
  KiteEntity,
  Particle,
  Point,
  PowerUpType,
  RivalKind,
  StoredProgress,
  TailSegment,
  WindRing,
} from './types';

interface DifficultyConfig {
  spawnInterval: number;
  maxRivals: number;
  speedMult: number;
  fighterChance: number;
  peacockChance: number;
  attackRate: number;
}

const DIFFICULTY_CONFIG: Record<Difficulty, DifficultyConfig> = {
  easy: {
    spawnInterval: 2.35,
    maxRivals: 5,
    speedMult: 0.78,
    fighterChance: 0.16,
    peacockChance: 0.18,
    attackRate: 0.45,
  },
  classic: {
    spawnInterval: 1.75,
    maxRivals: 7,
    speedMult: 1.0,
    fighterChance: 0.3,
    peacockChance: 0.17,
    attackRate: 0.85,
  },
  pro: {
    spawnInterval: 1.25,
    maxRivals: 9,
    speedMult: 1.28,
    fighterChance: 0.44,
    peacockChance: 0.16,
    attackRate: 1.3,
  },
};

const COMBO_WINDOW = 4.2;
const MAX_LIVES = 3;
const TAIL_LENGTH = 10;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

function segmentsIntersect(
  a: Point,
  b: Point,
  c: Point,
  d: Point
): Point | null {
  const rX = b.x - a.x;
  const rY = b.y - a.y;
  const sX = d.x - c.x;
  const sY = d.y - c.y;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 0.0001) return null;
  const qpx = c.x - a.x;
  const qpy = c.y - a.y;
  const t = (qpx * sY - qpy * sX) / denom;
  const u = (qpx * rY - qpy * rX) / denom;
  if (t >= 0.04 && t <= 0.96 && u >= 0.04 && u <= 0.96) {
    return { x: a.x + t * rX, y: a.y + t * rY };
  }
  return null;
}

function createTail(x: number, y: number, count: number): TailSegment[] {
  const tail: TailSegment[] = [];
  for (let i = 0; i < count; i++) {
    tail.push({ x: x - i * 4, y: y + i * 7 });
  }
  return tail;
}

export class PatangEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private audio: GameAudio;
  private progress: StoredProgress;

  private rafId: number | null = null;
  private lastTime = 0;
  private hudEmitTimer = 0;
  private width = 1280;
  private height = 720;
  private dpr = 1;

  private state: GameState = 'TITLE_MENU';
  private difficulty: Difficulty;
  private score = 0;
  private isNewBest = false;
  private lives = MAX_LIVES;
  private cuts = 0;
  private caught = 0;
  private combo = 0;
  private comboTimer = 0;
  private maxCombo = 0;
  private level = 1;
  private elapsed = 0;

  // Player kite state
  private player = {
    x: 640,
    y: 340,
    vx: 0,
    vy: 0,
    tilt: 0,
    size: 28,
    tail: createTail(640, 340, TAIL_LENGTH),
    anchorX: 640,
    anchorY: 700,
    invulnTimer: 0,
    dashEnergy: 100,
    dashing: false,
    dashCooldownSound: 0,
    trail: [] as { x: number; y: number; alpha: number }[],
    hasShield: false,
    razorTimer: 0,
    magnetTimer: 0,
  };

  // Input state
  private pointerActive = false;
  private pointerX = 640;
  private pointerY = 340;
  private pointerDown = false;
  private dashButtonHeld = false;
  private keys = new Set<string>();

  // Entities
  private nextId = 1;
  private rivals: KiteEntity[] = [];
  private collectibles: Collectible[] = [];
  private rings: WindRing[] = [];
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];
  private clouds: CloudEntity[] = [];

  // Timers & Juice
  private spawnTimer = 0.6;
  private starTimer = 1.6;
  private ringTimer = 6.2;
  private powerUpTimer = 11;
  private petalTimer = 0.25;
  private hitstopTimer = 0;
  private shakeTime = 0;
  private shakeStrength = 0;
  private flashAlpha = 0;
  private flashColor = '#fde68a';
  private ambientWind = 18;
  private spoolSpin = 0;

  constructor(canvas: HTMLCanvasElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = context;
    this.onHudUpdate = onHudUpdate;
    this.progress = loadProgress();
    this.difficulty = this.progress.lastDifficulty;
    this.audio = new GameAudio(this.progress.muted);

    this.resize();
    this.initClouds();
    this.seedTitleKites();
    this.bindEvents();
    this.emitHud();
    this.startLoop();
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.unbindEvents();
  }

  public getProgress(): StoredProgress {
    return this.progress;
  }

  public setDifficulty(difficulty: Difficulty): void {
    this.difficulty = difficulty;
    this.progress = { ...this.progress, lastDifficulty: difficulty };
    saveProgress(this.progress);
    this.emitHud();
  }

  public toggleMute(): void {
    const nextMuted = !this.audio.isMuted();
    this.audio.setMuted(nextMuted);
    this.progress = { ...this.progress, muted: nextMuted };
    saveProgress(this.progress);
    if (!nextMuted) {
      this.audio.unlock();
      this.audio.playStar();
    }
    this.emitHud();
  }

  public setDashHeld(held: boolean): void {
    this.audio.unlock();
    this.dashButtonHeld = held;
  }

  public startGame(): void {
    this.audio.unlock();
    this.state = 'PLAYING';
    this.score = 0;
    this.isNewBest = false;
    this.lives = MAX_LIVES;
    this.cuts = 0;
    this.caught = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.maxCombo = 0;
    this.level = 1;
    this.elapsed = 0;
    this.hitstopTimer = 0;
    this.shakeTime = 0;
    this.flashAlpha = 0;

    this.rivals = [];
    this.collectibles = [];
    this.rings = [];
    this.floatingTexts = [];
    this.particles = [];

    this.player.x = this.width * 0.5;
    this.player.y = this.height * 0.54;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.tilt = 0;
    this.player.anchorX = this.width * 0.5;
    this.player.anchorY = this.height + 16;
    this.player.tail = createTail(this.player.x, this.player.y, TAIL_LENGTH);
    this.player.invulnTimer = 1.1;
    this.player.dashEnergy = 100;
    this.player.dashing = false;
    this.player.trail = [];
    this.player.hasShield = false;
    this.player.razorTimer = 0;
    this.player.magnetTimer = 0;

    this.pointerX = this.player.x;
    this.pointerY = this.player.y;
    this.pointerActive = false;
    this.pointerDown = false;
    this.dashButtonHeld = false;

    this.spawnTimer = 0.35;
    this.starTimer = 1.2;
    this.ringTimer = 4.8;
    this.powerUpTimer = 9.5;

    // Give immediate inviting targets in the sky
    this.spawnRival('scout', this.width * 0.28, this.height * 0.3);
    this.spawnRival('scout', this.width * 0.72, this.height * 0.26);
    this.spawnStarArc();

    this.audio.playRing();
    this.emitHud();
  }

  public pauseGame(): void {
    if (this.state !== 'PLAYING') return;
    this.state = 'PAUSED';
    this.keys.clear();
    this.pointerDown = false;
    this.dashButtonHeld = false;
    this.emitHud();
  }

  public resumeGame(): void {
    if (this.state !== 'PAUSED') return;
    this.audio.unlock();
    this.state = 'PLAYING';
    this.lastTime = performance.now();
    this.emitHud();
  }

  public togglePause(): void {
    if (this.state === 'PLAYING') {
      this.pauseGame();
    } else if (this.state === 'PAUSED') {
      this.resumeGame();
    }
  }

  public returnToTitle(): void {
    this.state = 'TITLE_MENU';
    this.keys.clear();
    this.pointerDown = false;
    this.dashButtonHeld = false;
    this.collectibles = [];
    this.rings = [];
    this.floatingTexts = [];
    this.rivals = [];
    this.seedTitleKites();
    this.emitHud();
  }

  private initClouds(): void {
    this.clouds = [];
    for (let i = 0; i < 6; i++) {
      this.clouds.push({
        x: Math.random() * this.width,
        y: this.height * (0.09 + Math.random() * 0.42),
        scale: 0.65 + Math.random() * 0.85,
        speed: 8 + Math.random() * 14,
        opacity: 0.16 + Math.random() * 0.2,
      });
    }
  }

  private seedTitleKites(): void {
    this.player.x = this.width * 0.5;
    this.player.y = this.height * 0.56;
    this.player.anchorX = this.width * 0.5;
    this.player.anchorY = this.height + 16;
    this.player.tail = createTail(this.player.x, this.player.y, TAIL_LENGTH);
    this.player.trail = [];
    this.spawnRival('scout', this.width * 0.18, this.height * 0.28);
    this.spawnRival('peacock', this.width * 0.82, this.height * 0.24);
    this.spawnRival('fighter', this.width * 0.26, this.height * 0.5);
    this.spawnRival('scout', this.width * 0.76, this.height * 0.46);
  }

  private handleResize = (): void => {
    this.resize();
  };

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(320, rect.width || window.innerWidth);
    this.height = Math.max(320, rect.height || window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.player.anchorX = this.width * 0.5;
    this.player.anchorY = this.height + 16;
    this.player.x = clamp(this.player.x, 40, this.width - 40);
    this.player.y = clamp(this.player.y, 76, this.height - 95);
  }

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.state !== 'PLAYING') return;
    const rect = this.canvas.getBoundingClientRect();
    this.pointerX = e.clientX - rect.left;
    this.pointerY = e.clientY - rect.top;
    this.pointerActive = true;
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.state !== 'PLAYING') return;
    this.audio.unlock();
    const rect = this.canvas.getBoundingClientRect();
    this.pointerX = e.clientX - rect.left;
    this.pointerY = e.clientY - rect.top;
    this.pointerActive = true;
    this.pointerDown = true;
  };

  private handlePointerUp = (): void => {
    this.pointerDown = false;
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    this.keys.add(code);
    if (code === 'Space' && this.state === 'PLAYING') {
      this.audio.unlock();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
  }

  private unbindEvents(): void {
    window.removeEventListener('resize', this.handleResize);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
  }

  private startLoop(): void {
    this.lastTime = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      const dt = Math.min(rawDt, 0.05);

      this.update(dt);
      this.render();

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private update(dt: number): void {
    this.elapsed += dt;
    this.ambientWind = 18 + Math.sin(this.elapsed * 0.45) * 10;

    // Clouds always drift calmly
    for (const c of this.clouds) {
      c.x += (c.speed + this.ambientWind * 0.25) * dt;
      if (c.x > this.width + 180) {
        c.x = -180;
        c.y = this.height * (0.09 + Math.random() * 0.42);
      }
    }

    // Marigold petals floating softly across sky
    this.petalTimer -= dt;
    if (this.petalTimer <= 0 && this.particles.length < 160) {
      this.petalTimer = this.state === 'PLAYING' ? 0.38 : 0.55;
      this.particles.push({
        x: -10,
        y: Math.random() * this.height * 0.85,
        vx: 45 + Math.random() * 55,
        vy: 14 + Math.random() * 24,
        size: 3.5 + Math.random() * 2.5,
        color: Math.random() > 0.4 ? '#f59e0b' : '#fb923c',
        alpha: 0.72,
        life: 0,
        maxLife: 12,
        rotation: Math.random() * Math.PI * 2,
        rotationVel: (Math.random() - 0.5) * 4,
        shape: 'petal',
      });
    }

    if (this.state === 'PAUSED') {
      return;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      this.updateParticles(dt * 0.35);
      return;
    }

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
    }
    if (this.flashAlpha > 0) {
      this.flashAlpha = Math.max(0, this.flashAlpha - dt * 2.4);
    }

    if (this.state === 'TITLE_MENU') {
      this.updateTitleScene(dt);
      this.updateParticles(dt);
      return;
    }

    if (this.state === 'GAME_OVER') {
      this.updateGameOverDrift(dt);
      this.updateParticles(dt);
      this.updateFloatingTexts(dt);
      return;
    }

    // Active PLAYING simulation
    this.updatePlayer(dt);
    this.updateSpawners(dt);
    this.updateRivals(dt);
    this.updateCollectibles(dt);
    this.updateRings(dt);
    this.checkStringClashes();
    this.updateParticles(dt);
    this.updateFloatingTexts(dt);

    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.comboTimer = 0;
      }
    }

    this.hudEmitTimer -= dt;
    if (this.hudEmitTimer <= 0) {
      this.hudEmitTimer = 0.06;
      this.emitHud();
    }
  }

  private updateTitleScene(dt: number): void {
    // Graceful idle figure-eight glide for hero kite
    const cx = this.width * 0.5;
    const cy = this.height * 0.56;
    const tx = cx + Math.sin(this.elapsed * 0.85) * Math.min(180, this.width * 0.16);
    const ty = cy + Math.sin(this.elapsed * 1.7) * 34;
    this.player.vx = (tx - this.player.x) * 4;
    this.player.vy = (ty - this.player.y) * 4;
    this.player.x += this.player.vx * dt;
    this.player.y += this.player.vy * dt;
    this.player.tilt = clamp(this.player.vx * 0.0022, -0.45, 0.45);
    this.updateTail(this.player.tail, this.player.x, this.player.y, this.player.size * 0.9, this.player.tilt, dt);

    for (const r of this.rivals) {
      r.phase += dt * 1.1;
      const goalX = r.targetX + Math.sin(r.phase) * r.swayAmp;
      const goalY = r.targetY + Math.cos(r.phase * 1.4) * 26;
      r.vx = (goalX - r.x) * 2.2;
      r.vy = (goalY - r.y) * 2.2;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.tilt = clamp(r.vx * 0.0025, -0.4, 0.4);
      this.updateTail(r.tail, r.x, r.y, r.size * 0.9, r.tilt, dt);
      if (r.tailSecondary) {
        this.updateTail(r.tailSecondary, r.x + 8, r.y, r.size * 0.9, r.tilt - 0.1, dt);
      }
    }
  }

  private updateGameOverDrift(dt: number): void {
    for (const r of this.rivals) {
      r.phase += dt * 0.9;
      r.x += Math.sin(r.phase) * 22 * dt;
      r.y += Math.cos(r.phase * 1.2) * 14 * dt;
      r.tilt = clamp(Math.sin(r.phase) * 0.2, -0.3, 0.3);
      this.updateTail(r.tail, r.x, r.y, r.size * 0.9, r.tilt, dt);
      if (r.tailSecondary) {
        this.updateTail(r.tailSecondary, r.x + 8, r.y, r.size * 0.9, r.tilt - 0.1, dt);
      }
    }
  }

  private updatePlayer(dt: number): void {
    const p = this.player;
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.razorTimer > 0) p.razorTimer = Math.max(0, p.razorTimer - dt);
    if (p.magnetTimer > 0) p.magnetTimer = Math.max(0, p.magnetTimer - dt);
    if (p.dashCooldownSound > 0) p.dashCooldownSound = Math.max(0, p.dashCooldownSound - dt);

    const wantsDash =
      this.pointerDown ||
      this.dashButtonHeld ||
      this.keys.has('Space') ||
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight');

    const wasDashing = p.dashing;
    if (wantsDash && p.dashEnergy > (wasDashing ? 2 : 16)) {
      p.dashing = true;
      p.dashEnergy = Math.max(0, p.dashEnergy - dt * 52);
      if (!wasDashing && p.dashCooldownSound <= 0) {
        this.audio.playDash();
        p.dashCooldownSound = 0.22;
      }
    } else {
      p.dashing = false;
      p.dashEnergy = Math.min(100, p.dashEnergy + dt * 36);
    }

    // Keyboard input overrides pointer temporarily when pressed
    let kbX = 0;
    let kbY = 0;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) kbX -= 1;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) kbX += 1;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) kbY -= 1;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) kbY += 1;

    const maxSpeed = p.dashing ? 690 : 450;

    if (kbX !== 0 || kbY !== 0) {
      this.pointerActive = false;
      const len = Math.hypot(kbX, kbY);
      const targetVx = (kbX / len) * maxSpeed;
      const targetVy = (kbY / len) * maxSpeed;
      const lerp = 1 - Math.exp(-12 * dt);
      p.vx += (targetVx - p.vx) * lerp;
      p.vy += (targetVy - p.vy) * lerp;
    } else if (this.pointerActive) {
      const dx = this.pointerX - p.x;
      const dy = this.pointerY - p.y;
      const d = Math.hypot(dx, dy);
      const responsiveness = p.dashing ? 11.5 : 8.2;
      const desiredVx = clamp(dx * responsiveness, -maxSpeed, maxSpeed);
      const desiredVy = clamp(dy * responsiveness, -maxSpeed, maxSpeed);
      const lerp = 1 - Math.exp(-14 * dt);
      p.vx += (desiredVx - p.vx) * lerp;
      p.vy += (desiredVy - p.vy) * lerp;
      if (d < 4) {
        p.vx *= 0.85;
        p.vy *= 0.85;
      }
    } else {
      // Gentle natural kite float
      p.vx *= Math.exp(-5 * dt);
      p.vy *= Math.exp(-5 * dt);
      p.vy += Math.sin(this.elapsed * 2.4) * 18 * dt;
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;

    // Keep kite in comfortable sky bounds (below top HUD, above rooftops)
    const minX = 36;
    const maxX = this.width - 36;
    const minY = 78;
    const maxY = this.height - 96;
    p.x = clamp(p.x, minX, maxX);
    p.y = clamp(p.y, minY, maxY);

    // Dynamic spool anchor shifts slightly with player for lively depth
    p.anchorX = this.width * 0.5 + (p.x - this.width * 0.5) * 0.18;
    p.anchorY = this.height + 16;

    const targetTilt = clamp(p.vx / 620, -0.58, 0.58);
    p.tilt += (targetTilt - p.tilt) * Math.min(1, dt * 12);
    this.spoolSpin += (p.dashing ? 12 : 2.5) * dt;

    this.updateTail(p.tail, p.x, p.y, p.size * 0.92, p.tilt, dt);

    // Ribbon trail when dashing or razor-active
    if (p.dashing || p.razorTimer > 0) {
      p.trail.push({ x: p.x, y: p.y, alpha: 0.72 });
      if (p.trail.length > 16) p.trail.shift();
    }
    for (let i = p.trail.length - 1; i >= 0; i--) {
      p.trail[i].alpha -= dt * 2.4;
      if (p.trail[i].alpha <= 0) {
        p.trail.splice(i, 1);
      }
    }
  }

  private updateTail(
    tail: TailSegment[],
    headX: number,
    headY: number,
    offset: number,
    tilt: number,
    dt: number
  ): void {
    if (tail.length === 0) return;
    tail[0].x = headX - Math.sin(tilt) * offset;
    tail[0].y = headY + Math.cos(tilt) * offset;

    const segDist = 8.2;
    for (let i = 1; i < tail.length; i++) {
      const prev = tail[i - 1];
      const curr = tail[i];
      // Breeze flutter pushes tail sideways and slightly downward
      curr.x += (this.ambientWind * 1.4 + Math.sin(this.elapsed * 8 + i * 0.7) * 58) * dt;
      curr.y += 42 * dt;

      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      const d = Math.hypot(dx, dy) || 0.001;
      curr.x = prev.x + (dx / d) * segDist;
      curr.y = prev.y + (dy / d) * segDist;
    }
  }

  private updateSpawners(dt: number): void {
    const cfg = DIFFICULTY_CONFIG[this.difficulty];
    const levelScale = Math.min(1.85, 1 + (this.level - 1) * 0.11);

    this.spawnTimer -= dt;
    const activeRivals = this.rivals.filter((r) => !r.cut).length;
    if (this.spawnTimer <= 0 && activeRivals < Math.min(11, cfg.maxRivals + Math.floor((this.level - 1) / 2))) {
      this.spawnTimer = cfg.spawnInterval / levelScale;
      const roll = Math.random();
      let kind: RivalKind = 'scout';
      if (roll < cfg.peacockChance) {
        kind = 'peacock';
      } else if (roll < cfg.peacockChance + cfg.fighterChance) {
        kind = 'fighter';
      }
      this.spawnRival(kind);
    }

    this.starTimer -= dt;
    if (this.starTimer <= 0 && this.collectibles.length < 9) {
      this.starTimer = 3.8 + Math.random() * 1.8;
      this.spawnStarArc();
    }

    this.ringTimer -= dt;
    if (this.ringTimer <= 0 && this.rings.length < 2) {
      this.ringTimer = 7.2 + Math.random() * 3.5;
      this.spawnRing();
    }

    this.powerUpTimer -= dt;
    if (this.powerUpTimer <= 0) {
      this.powerUpTimer = 11.5 + Math.random() * 4.5;
      this.spawnPowerUp();
    }
  }

  private spawnRival(kind: RivalKind, forcedX?: number, forcedY?: number): void {
    const fromLeft = forcedX !== undefined ? forcedX < this.width * 0.5 : Math.random() > 0.5;
    const startX = forcedX !== undefined ? forcedX : fromLeft ? -48 : this.width + 48;
    const startY =
      forcedY !== undefined ? forcedY : 108 + Math.random() * Math.max(120, this.height * 0.48);

    const anchorX = fromLeft
      ? this.width * (0.04 + Math.random() * 0.24)
      : this.width * (0.72 + Math.random() * 0.24);
    const anchorY = this.height + 24;

    const palette =
      kind === 'fighter'
        ? { p: '#dc2626', s: '#fef2f2', a: '#f59e0b', size: 26 }
        : kind === 'peacock'
        ? { p: '#059669', s: '#7e22ce', a: '#fbbf24', size: 30 }
        : { p: '#0284c7', s: '#f0f9ff', a: '#fb923c', size: 24 };

    const targetX = fromLeft
      ? this.width * (0.18 + Math.random() * 0.38)
      : this.width * (0.44 + Math.random() * 0.38);
    const targetY = 112 + Math.random() * Math.max(140, this.height * 0.44);

    const entity: KiteEntity = {
      id: this.nextId++,
      kind,
      x: startX,
      y: startY,
      vx: 0,
      vy: 0,
      anchorX,
      anchorY,
      targetX,
      targetY,
      size: palette.size,
      tilt: 0,
      primaryColor: palette.p,
      secondaryColor: palette.s,
      accentColor: palette.a,
      tail: createTail(startX, startY, kind === 'peacock' ? 13 : 9),
      tailSecondary: kind === 'peacock' ? createTail(startX + 8, startY, 11) : undefined,
      phase: Math.random() * Math.PI * 2,
      cut: false,
      caught: false,
      spin: 0,
      spinVel: 0,
      cutTimer: 0,
      state: 'patrol',
      stateTimer: 2.2 + Math.random() * 2,
      attackCooldown: 2.5 + Math.random() * 2.2,
      swayAmp: kind === 'peacock' ? 125 + Math.random() * 60 : 75 + Math.random() * 55,
      swayFreq: kind === 'peacock' ? 1.55 : kind === 'fighter' ? 1.25 : 0.95,
    };

    this.rivals.push(entity);
  }

  private spawnStarArc(): void {
    const count = 3 + Math.floor(Math.random() * 2);
    const centerX = this.width * (0.2 + Math.random() * 0.6);
    const centerY = this.height * (0.22 + Math.random() * 0.34);
    const spacing = 54;
    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) / 2) * spacing;
      this.collectibles.push({
        id: this.nextId++,
        kind: 'star',
        x: centerX + offset,
        y: centerY + Math.abs(offset) * 0.25,
        vx: (Math.random() - 0.5) * 14,
        vy: 0,
        radius: 14,
        phase: Math.random() * Math.PI * 2,
        life: 11,
      });
    }
  }

  private spawnRing(): void {
    const fromLeft = Math.random() > 0.5;
    this.rings.push({
      id: this.nextId++,
      x: fromLeft ? -50 : this.width + 50,
      y: this.height * (0.22 + Math.random() * 0.38),
      vx: fromLeft ? 78 : -78,
      radius: 42,
      phase: Math.random() * Math.PI * 2,
      triggered: false,
      triggerAnim: 0,
    });
  }

  private spawnPowerUp(): void {
    const types: PowerUpType[] = ['shield', 'razor', 'magnet'];
    // Favor shield if player is hurt and doesn't have one
    let chosen: PowerUpType = types[Math.floor(Math.random() * types.length)];
    if (this.lives < MAX_LIVES && !this.player.hasShield && Math.random() < 0.45) {
      chosen = 'shield';
    }
    this.collectibles.push({
      id: this.nextId++,
      kind: 'powerup',
      powerUp: chosen,
      x: this.width * (0.18 + Math.random() * 0.64),
      y: 96,
      vx: (Math.random() - 0.5) * 32,
      vy: 38,
      radius: 20,
      phase: Math.random() * Math.PI * 2,
      life: 13,
    });
  }

  private updateRivals(dt: number): void {
    const cfg = DIFFICULTY_CONFIG[this.difficulty];
    const speedFactor = cfg.speedMult * Math.min(1.55, 1 + (this.level - 1) * 0.08);

    for (let i = this.rivals.length - 1; i >= 0; i--) {
      const r = this.rivals[i];

      if (r.cut) {
        r.cutTimer += dt;
        r.vy += 88 * dt;
        r.vx = Math.sin(r.cutTimer * 5.2 + r.phase) * 95 + this.ambientWind * 1.1;
        r.x += r.vx * dt;
        r.y += Math.min(r.vy, 165) * dt;
        r.spin += r.spinVel * dt;
        this.updateTail(r.tail, r.x, r.y, r.size * 0.85, r.spin, dt);
        if (r.tailSecondary) {
          this.updateTail(r.tailSecondary, r.x + 8, r.y, r.size * 0.85, r.spin - 0.2, dt);
        }

        // Player can swoop in to catch the falling cut kite!
        const catchDist = this.player.magnetTimer > 0 ? 110 : 54;
        if (!r.caught && dist(this.player.x, this.player.y, r.x, r.y) < catchDist) {
          r.caught = true;
          this.caught += 1;
          const bonus = 120 * Math.max(1, this.combo);
          this.score += bonus;
          this.audio.playCatch();
          this.spawnConfetti(r.x, r.y, '#fbbf24', '#ffffff', 16);
          this.addFloatingText(r.x, r.y - 12, 'CAUGHT!', `+${bonus}`, '#fef08a', 1.1);
          this.rivals.splice(i, 1);
          continue;
        }

        if (r.y > this.height + 90 || r.x < -120 || r.x > this.width + 120) {
          this.rivals.splice(i, 1);
        }
        continue;
      }

      r.phase += dt * r.swayFreq * speedFactor;

      if (r.kind === 'fighter') {
        r.attackCooldown -= dt * cfg.attackRate;
        if (r.state === 'patrol') {
          const goalX = r.targetX + Math.sin(r.phase) * r.swayAmp;
          const goalY = r.targetY + Math.cos(r.phase * 1.4) * 34;
          r.vx += ((goalX - r.x) * 2.5 - r.vx) * Math.min(1, dt * 4.5);
          r.vy += ((goalY - r.y) * 2.5 - r.vy) * Math.min(1, dt * 4.5);
          if (r.attackCooldown <= 0 && r.x > 60 && r.x < this.width - 60) {
            r.state = 'telegraph';
            r.stateTimer = 0.72;
          }
        } else if (r.state === 'telegraph') {
          r.vx *= Math.exp(-5 * dt);
          r.vy *= Math.exp(-5 * dt);
          r.stateTimer -= dt;
          if (r.stateTimer <= 0) {
            r.state = 'dive';
            r.stateTimer = 0.92;
            const aimX = this.player.x + (Math.random() - 0.5) * 40;
            const aimY = this.player.y + 42;
            const angle = Math.atan2(aimY - r.y, aimX - r.x);
            const diveSpeed = 320 * speedFactor;
            r.vx = Math.cos(angle) * diveSpeed;
            r.vy = Math.sin(angle) * diveSpeed;
          }
        } else if (r.state === 'dive') {
          r.stateTimer -= dt;
          if (r.stateTimer <= 0) {
            r.state = 'recover';
            r.stateTimer = 1.1;
          }
        } else if (r.state === 'recover') {
          r.stateTimer -= dt;
          const goalX = r.targetX + Math.sin(r.phase) * r.swayAmp;
          const goalY = r.targetY;
          r.vx += ((goalX - r.x) * 2.6 - r.vx) * Math.min(1, dt * 4);
          r.vy += ((goalY - r.y) * 2.6 - r.vy) * Math.min(1, dt * 4);
          if (r.stateTimer <= 0) {
            r.state = 'patrol';
            r.attackCooldown = 3.1 + Math.random() * 2.2;
          }
        }
      } else {
        // Scout and Peacock glide along inviting aerial waves
        const goalX = r.targetX + Math.sin(r.phase) * r.swayAmp;
        const goalY = r.targetY + Math.cos(r.phase * 1.45) * (r.kind === 'peacock' ? 48 : 30);
        const pull = r.kind === 'peacock' ? 3.2 : 2.3;
        r.vx += ((goalX - r.x) * pull - r.vx) * Math.min(1, dt * 5);
        r.vy += ((goalY - r.y) * pull - r.vy) * Math.min(1, dt * 5);
      }

      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.x = clamp(r.x, -60, this.width + 60);
      r.y = clamp(r.y, 82, this.height - 110);
      r.tilt = clamp(r.vx / 480, -0.52, 0.52);

      this.updateTail(r.tail, r.x, r.y, r.size * 0.9, r.tilt, dt);
      if (r.tailSecondary) {
        this.updateTail(r.tailSecondary, r.x + 8, r.y, r.size * 0.9, r.tilt - 0.14, dt);
      }
    }
  }

  private updateCollectibles(dt: number): void {
    const magnetRange = this.player.magnetTimer > 0 ? 250 : 0;

    for (let i = this.collectibles.length - 1; i >= 0; i--) {
      const c = this.collectibles[i];
      c.phase += dt * 3.5;
      c.life -= dt;
      if (c.life <= 0 || c.y > this.height - 68) {
        this.collectibles.splice(i, 1);
        continue;
      }

      c.x += c.vx * dt;
      c.y += (c.vy + Math.sin(c.phase) * 14) * dt;
      if (c.x < 34 || c.x > this.width - 34) {
        c.vx *= -1;
      }

      const d = dist(this.player.x, this.player.y, c.x, c.y);
      if (magnetRange > 0 && d < magnetRange && d > 1) {
        const pull = 360 * dt;
        c.x += ((this.player.x - c.x) / d) * pull;
        c.y += ((this.player.y - c.y) / d) * pull;
      }

      if (d < c.radius + this.player.size * 0.95) {
        if (c.kind === 'star') {
          const pts = 35 * Math.max(1, this.combo);
          this.score += pts;
          this.audio.playStar();
          this.spawnSparks(c.x, c.y, '#fef08a', 8);
          this.addFloatingText(c.x, c.y - 10, `+${pts}`, undefined, '#fef08a', 0.88);
        } else if (c.powerUp) {
          this.applyPowerUp(c.powerUp, c.x, c.y);
        }
        this.collectibles.splice(i, 1);
      }
    }
  }

  private applyPowerUp(type: PowerUpType, x: number, y: number): void {
    this.audio.playPowerUp();
    if (type === 'shield') {
      this.player.hasShield = true;
      this.spawnSparks(x, y, '#60a5fa', 16);
      this.addFloatingText(x, y - 14, 'SHIELD READY', undefined, '#bfdbfe', 1.05);
    } else if (type === 'razor') {
      this.player.razorTimer = 6.5;
      this.player.dashEnergy = 100;
      this.spawnSparks(x, y, '#f59e0b', 18);
      this.addFloatingText(x, y - 14, 'GOLDEN MANJHA', undefined, '#fde68a', 1.08);
    } else if (type === 'magnet') {
      this.player.magnetTimer = 7.5;
      this.spawnSparks(x, y, '#34d399', 16);
      this.addFloatingText(x, y - 14, 'BREEZE MAGNET', undefined, '#a7f3d0', 1.05);
    }
    this.emitHud();
  }

  private updateRings(dt: number): void {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const ring = this.rings[i];
      ring.phase += dt * 4;
      ring.x += ring.vx * dt;

      if (ring.triggered) {
        ring.triggerAnim += dt * 3.5;
        if (ring.triggerAnim >= 1) {
          this.rings.splice(i, 1);
        }
        continue;
      }

      if (ring.x < -90 || ring.x > this.width + 90) {
        this.rings.splice(i, 1);
        continue;
      }

      const d = dist(this.player.x, this.player.y, ring.x, ring.y);
      if (d < ring.radius + 14) {
        ring.triggered = true;
        this.player.dashEnergy = 100;
        if (this.combo > 0) {
          this.comboTimer = COMBO_WINDOW;
        }
        const pts = 75 * Math.max(1, this.combo);
        this.score += pts;
        this.audio.playRing();
        this.spawnSparks(ring.x, ring.y, '#fcd34d', 14);
        this.addFloatingText(ring.x, ring.y - 14, 'GUST BOOST!', `+${pts}`, '#fde68a', 1.02);
      }
    }
  }

  private checkStringClashes(): void {
    const pTop = { x: this.player.x, y: this.player.y };
    const pAnchor = { x: this.player.anchorX, y: this.player.anchorY };
    const playerSpeed = Math.hypot(this.player.vx, this.player.vy);

    for (const r of this.rivals) {
      if (r.cut) continue;

      const rTop = { x: r.x, y: r.y };
      const rAnchor = { x: r.anchorX, y: r.anchorY };

      // 1) Body-to-body kite swipe while dashing / razor-active cuts cleanly
      const bodyDist = dist(this.player.x, this.player.y, r.x, r.y);
      if (bodyDist < this.player.size + r.size * 0.72) {
        if (this.player.dashing || this.player.razorTimer > 0 || r.state !== 'dive') {
          this.cutRival(r, (this.player.x + r.x) * 0.5, (this.player.y + r.y) * 0.5);
          continue;
        } else {
          this.damagePlayer(r.x, r.y);
          r.state = 'recover';
          r.stateTimer = 1.2;
          continue;
        }
      }

      // 2) String-to-string pecha intersection!
      const hit = segmentsIntersect(pTop, pAnchor, rTop, rAnchor);
      if (hit) {
        const fighterDiving = r.kind === 'fighter' && r.state === 'dive';
        const playerWins =
          this.player.razorTimer > 0 ||
          this.player.dashing ||
          !fighterDiving ||
          playerSpeed > 320 ||
          this.player.y < r.y - 24;

        if (playerWins) {
          this.cutRival(r, hit.x, hit.y);
        } else {
          this.damagePlayer(hit.x, hit.y);
          r.state = 'recover';
          r.stateTimer = 1.25;
        }
      }
    }
  }

  private cutRival(r: KiteEntity, hitX: number, hitY: number): void {
    r.cut = true;
    r.cutTimer = 0;
    r.vy = -55;
    r.spinVel = (Math.random() > 0.5 ? 1 : -1) * (4.5 + Math.random() * 3.5);

    this.cuts += 1;
    this.combo = this.comboTimer > 0 ? this.combo + 1 : 1;
    this.comboTimer = COMBO_WINDOW;
    if (this.combo > this.maxCombo) {
      this.maxCombo = this.combo;
    }

    const basePts = r.kind === 'peacock' ? 300 : r.kind === 'fighter' ? 180 : 100;
    const pts = basePts * this.combo;
    this.score += pts;

    // Gentle level progression every 8 cuts
    const newLevel = 1 + Math.floor(this.cuts / 8);
    if (newLevel > this.level) {
      this.level = newLevel;
      this.addFloatingText(
        this.width * 0.5,
        this.height * 0.28,
        `BREEZE LEVEL ${this.level}`,
        'Faster skies ahead',
        '#fef3c7',
        1.25
      );
    }

    // Juice: hitstop + micro shake + confetti + sparks + crisp audio
    this.hitstopTimer = 0.042;
    this.shakeTime = 0.16;
    this.shakeStrength = Math.min(8, 3.5 + this.combo * 0.65);
    this.flashColor = r.accentColor;
    this.flashAlpha = 0.14;
    this.player.dashEnergy = Math.min(100, this.player.dashEnergy + 22);

    this.audio.playCut(this.combo);
    this.spawnConfetti(r.x, r.y, r.primaryColor, r.accentColor, r.kind === 'peacock' ? 24 : 16);
    this.spawnSparks(hitX, hitY, '#fef08a', 14);
    this.particles.push({
      x: hitX,
      y: hitY,
      vx: 0,
      vy: 0,
      size: 12,
      color: '#fef08a',
      alpha: 0.9,
      life: 0,
      maxLife: 0.34,
      rotation: 0,
      rotationVel: 0,
      shape: 'ring',
    });

    const label = this.combo >= 3 ? `BO-KATA! x${this.combo}` : 'BO-KATA!';
    this.addFloatingText(
      hitX,
      Math.max(104, hitY - 12),
      label,
      `+${pts}`,
      this.combo >= 3 ? '#fde047' : '#fffbeb',
      this.combo >= 3 ? 1.24 : 1.05
    );

    if (r.kind === 'peacock') {
      // Bonus golden stars scatter on Peacock cut
      for (let i = 0; i < 3; i++) {
        this.collectibles.push({
          id: this.nextId++,
          kind: 'star',
          x: r.x + (i - 1) * 32,
          y: r.y - 10,
          vx: (i - 1) * 48,
          vy: 12,
          radius: 14,
          phase: Math.random() * Math.PI * 2,
          life: 9,
        });
      }
    }

    this.emitHud();
  }

  private damagePlayer(hitX: number, hitY: number): void {
    if (this.player.invulnTimer > 0) return;

    if (this.player.hasShield) {
      this.player.hasShield = false;
      this.player.invulnTimer = 1.1;
      this.shakeTime = 0.14;
      this.shakeStrength = 5;
      this.audio.playShieldBlock();
      this.spawnSparks(hitX, hitY, '#93c5fd', 18);
      this.addFloatingText(hitX, hitY - 12, 'SAVED!', 'Shield broke', '#dbeafe', 1.08);
      this.emitHud();
      return;
    }

    this.lives -= 1;
    this.combo = 0;
    this.comboTimer = 0;
    this.player.invulnTimer = 1.65;
    this.shakeTime = 0.28;
    this.shakeStrength = 10;
    this.flashColor = '#ef4444';
    this.flashAlpha = 0.24;
    this.audio.playHurt();
    this.spawnSparks(hitX, hitY, '#fca5a5', 20);
    this.addFloatingText(hitX, hitY - 14, 'STRING SNAPPED', undefined, '#fecaca', 1.12);

    if (this.lives <= 0) {
      this.lives = 0;
      this.state = 'GAME_OVER';
      const result = recordGameResult(
        this.progress,
        this.difficulty,
        this.score,
        this.cuts,
        this.maxCombo
      );
      this.progress = result.progress;
      this.isNewBest = result.isNewBest;
      this.audio.playGameOver(this.isNewBest);
      this.pointerDown = false;
      this.dashButtonHeld = false;
    }
    this.emitHud();
  }

  private spawnConfetti(x: number, y: number, c1: string, c2: string, count: number): void {
    const colors = [c1, c2, '#fffbeb', '#fbbf24'];
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 210;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 65,
        size: 5 + Math.random() * 5,
        color: colors[i % colors.length],
        alpha: 1,
        life: 0,
        maxLife: 0.8 + Math.random() * 0.55,
        rotation: Math.random() * Math.PI * 2,
        rotationVel: (Math.random() - 0.5) * 12,
        shape: 'confetti',
      });
    }
  }

  private spawnSparks(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 80 + Math.random() * 220;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 2.5 + Math.random() * 2.5,
        color,
        alpha: 1,
        life: 0,
        maxLife: 0.28 + Math.random() * 0.24,
        rotation: ang,
        rotationVel: 0,
        shape: 'spark',
      });
    }
  }

  private addFloatingText(
    x: number,
    y: number,
    text: string,
    subText: string | undefined,
    color: string,
    scale: number
  ): void {
    this.floatingTexts.push({
      x: clamp(x, 86, this.width - 86),
      y: clamp(y, 92, this.height - 120),
      vy: -56,
      text,
      subText,
      color,
      scale,
      life: 0,
      maxLife: 1.05,
    });
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife || pt.x > this.width + 60 || pt.y > this.height + 60) {
        this.particles.splice(i, 1);
        continue;
      }
      if (pt.shape === 'confetti') {
        pt.vy += 260 * dt;
        pt.vx *= Math.exp(-2.2 * dt);
      } else if (pt.shape === 'petal') {
        pt.vy += Math.sin(this.elapsed * 2.8 + pt.rotation) * 18 * dt;
      } else if (pt.shape === 'ring') {
        pt.size += 165 * dt;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.rotation += pt.rotationVel * dt;
      pt.alpha = pt.shape === 'petal' ? 0.68 : 1 - pt.life / pt.maxLife;
    }
  }

  private updateFloatingTexts(dt: number): void {
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life += dt;
      ft.y += ft.vy * dt;
      ft.vy *= Math.exp(-2.5 * dt);
      if (ft.life >= ft.maxLife) {
        this.floatingTexts.splice(i, 1);
      }
    }
  }

  private emitHud(): void {
    const activePowerUps: ActivePowerUp[] = [];
    if (this.player.razorTimer > 0) {
      activePowerUps.push({ type: 'razor', remaining: this.player.razorTimer, duration: 6.5 });
    }
    if (this.player.magnetTimer > 0) {
      activePowerUps.push({ type: 'magnet', remaining: this.player.magnetTimer, duration: 7.5 });
    }

    this.onHudUpdate({
      state: this.state,
      score: this.score,
      bestScore: Math.max(this.progress.bestScores[this.difficulty] ?? 0, this.score),
      isNewBest: this.isNewBest,
      lives: this.lives,
      maxLives: MAX_LIVES,
      cuts: this.cuts,
      caught: this.caught,
      combo: this.combo,
      comboTimerRatio: this.combo > 0 ? clamp(this.comboTimer / COMBO_WINDOW, 0, 1) : 0,
      maxCombo: this.maxCombo,
      level: this.level,
      dashEnergy: this.player.dashEnergy,
      dashing: this.player.dashing,
      hasShield: this.player.hasShield,
      activePowerUps,
      difficulty: this.difficulty,
      muted: this.audio.isMuted(),
    });
  }

  // ===================== RENDERING =====================

  private render(): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    ctx.save();
    if (this.shakeTime > 0) {
      const ox = (Math.random() - 0.5) * this.shakeStrength * 2;
      const oy = (Math.random() - 0.5) * this.shakeStrength * 2;
      ctx.translate(ox, oy);
    }

    this.drawClouds(ctx);
    this.drawRings(ctx);
    this.drawCollectibles(ctx);

    // Draw rival strings behind kites
    for (const r of this.rivals) {
      if (!r.cut) {
        this.drawKiteString(
          ctx,
          r.anchorX,
          r.anchorY,
          r.x,
          r.y,
          r.kind === 'fighter' && r.state === 'dive'
            ? 'rgba(220, 38, 38, 0.85)'
            : r.kind === 'fighter' && r.state === 'telegraph'
            ? 'rgba(251, 191, 36, 0.8)'
            : 'rgba(255, 251, 235, 0.42)',
          r.kind === 'fighter' && r.state === 'dive' ? 2.6 : 1.4,
          r.kind === 'fighter' && (r.state === 'dive' || r.state === 'telegraph')
        );
      }
    }

    // Draw player string (prominent golden taut manjha)
    const playerStrColor =
      this.player.razorTimer > 0
        ? '#facc15'
        : this.player.dashing
        ? '#fef08a'
        : 'rgba(255, 250, 235, 0.88)';
    this.drawKiteString(
      ctx,
      this.player.anchorX,
      this.player.anchorY,
      this.player.x,
      this.player.y,
      playerStrColor,
      this.player.razorTimer > 0 ? 3.5 : this.player.dashing ? 2.9 : 2.1,
      this.player.dashing || this.player.razorTimer > 0
    );

    // Draw player motion ribbon
    this.drawPlayerTrail(ctx);

    // Draw rival kites
    for (const r of this.rivals) {
      this.drawRivalKite(ctx, r);
    }

    // Draw player kite
    this.drawPlayerKite(ctx);

    // Draw wooden spool (charkhi) anchor subtly at bottom center
    if (this.state === 'PLAYING' || this.state === 'PAUSED') {
      this.drawSpool(ctx, this.player.anchorX, this.height - 6);
    }

    // Draw particles (confetti, petals, sparks, shockwaves)
    this.drawParticles(ctx);

    // Draw floating callouts
    this.drawFloatingTexts(ctx);

    ctx.restore();

    // Subtle impact flash
    if (this.flashAlpha > 0.005) {
      ctx.save();
      ctx.fillStyle = this.flashColor;
      ctx.globalAlpha = this.flashAlpha;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.restore();
    }
  }

  private drawClouds(ctx: CanvasRenderingContext2D): void {
    for (const c of this.clouds) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.scale, c.scale);
      ctx.fillStyle = `rgba(255, 248, 235, ${c.opacity})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, 58, 20, 0, 0, Math.PI * 2);
      ctx.ellipse(-28, -8, 34, 18, 0, 0, Math.PI * 2);
      ctx.ellipse(24, -10, 38, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawKiteString(
    ctx: CanvasRenderingContext2D,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    color: string,
    lineWidth: number,
    glow: boolean
  ): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    if (glow) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
    }
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    const midX = (ax + bx) * 0.5 + (glow ? 0 : 12);
    const midY = (ay + by) * 0.5 + (glow ? 0 : 16);
    ctx.quadraticCurveTo(midX, midY, bx, by);
    ctx.stroke();
    ctx.restore();
  }

  private drawPlayerTrail(ctx: CanvasRenderingContext2D): void {
    const trail = this.player.trail;
    if (trail.length < 2) return;
    ctx.save();
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1];
      const b = trail[i];
      ctx.strokeStyle =
        this.player.razorTimer > 0
          ? `rgba(250, 204, 21, ${b.alpha * 0.65})`
          : `rgba(255, 247, 214, ${b.alpha * 0.52})`;
      ctx.lineWidth = (i / trail.length) * (this.player.razorTimer > 0 ? 11 : 7);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawKiteShape(
    ctx: CanvasRenderingContext2D,
    size: number,
    primary: string,
    secondary: string,
    accent: string,
    isHero: boolean
  ): void {
    // Classic diamond patang silhouette
    ctx.beginPath();
    ctx.moveTo(0, -size * 1.15);
    ctx.lineTo(size * 0.96, -size * 0.04);
    ctx.lineTo(0, size * 1.05);
    ctx.lineTo(-size * 0.96, -size * 0.04);
    ctx.closePath();
    ctx.fillStyle = primary;
    ctx.fill();

    // Inner decorative diamond panels
    ctx.beginPath();
    ctx.moveTo(0, -size * 1.15);
    ctx.lineTo(size * 0.48, -size * 0.04);
    ctx.lineTo(0, size * 0.48);
    ctx.lineTo(-size * 0.48, -size * 0.04);
    ctx.closePath();
    ctx.fillStyle = secondary;
    ctx.fill();

    // Center accent stripe
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.5);
    ctx.lineTo(size * 0.24, -size * 0.04);
    ctx.lineTo(0, size * 0.32);
    ctx.lineTo(-size * 0.24, -size * 0.04);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.fill();

    // Bottom triangular tassel fin (phunda)
    ctx.beginPath();
    ctx.moveTo(0, size * 0.86);
    ctx.lineTo(size * 0.28, size * 1.24);
    ctx.lineTo(-size * 0.28, size * 1.24);
    ctx.closePath();
    ctx.fillStyle = isHero ? '#dc2626' : accent;
    ctx.fill();

    // Outer crisp ink outline
    ctx.beginPath();
    ctx.moveTo(0, -size * 1.15);
    ctx.lineTo(size * 0.96, -size * 0.04);
    ctx.lineTo(0, size * 1.05);
    ctx.lineTo(-size * 0.96, -size * 0.04);
    ctx.closePath();
    ctx.lineWidth = isHero ? 2.2 : 1.7;
    ctx.strokeStyle = isHero ? '#451a03' : 'rgba(28, 25, 23, 0.72)';
    ctx.stroke();

    // Curved bamboo cross-spar & spine
    ctx.strokeStyle = isHero ? '#78350f' : 'rgba(69, 26, 3, 0.58)';
    ctx.lineWidth = isHero ? 1.8 : 1.3;
    ctx.beginPath();
    ctx.moveTo(0, -size * 1.12);
    ctx.lineTo(0, size * 1.02);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-size * 0.94, -size * 0.04);
    ctx.quadraticCurveTo(0, -size * 0.56, size * 0.94, -size * 0.04);
    ctx.stroke();
  }

  private drawTail(
    ctx: CanvasRenderingContext2D,
    tail: TailSegment[],
    color: string,
    width: number
  ): void {
    if (tail.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(tail[0].x, tail[0].y);
    for (let i = 1; i < tail.length; i++) {
      ctx.lineTo(tail[i].x, tail[i].y);
    }
    ctx.stroke();

    // Tiny decorative diamond knot at the tip
    const tip = tail[tail.length - 1];
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, width * 0.95, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawPlayerKite(ctx: CanvasRenderingContext2D): void {
    const p = this.player;
    const blink = p.invulnTimer > 0 && Math.floor(p.invulnTimer * 14) % 2 === 0;

    this.drawTail(ctx, p.tail, p.razorTimer > 0 ? '#facc15' : '#f59e0b', 4);

    ctx.save();
    ctx.translate(p.x, p.y);

    // Shield bubble
    if (p.hasShield) {
      ctx.save();
      ctx.strokeStyle = 'rgba(147, 197, 253, 0.92)';
      ctx.fillStyle = 'rgba(59, 130, 246, 0.14)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, p.size * 1.48 + Math.sin(this.elapsed * 6) * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Golden manjha aura
    if (p.razorTimer > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.78)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, p.size * 1.38, this.elapsed * 2.5, this.elapsed * 2.5 + Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (blink) ctx.globalAlpha = 0.45;
    ctx.rotate(p.tilt);
    if (p.dashing) {
      ctx.shadowColor = '#fde047';
      ctx.shadowBlur = 16;
    }
    this.drawKiteShape(ctx, p.size, '#f59e0b', '#dc2626', '#fef08a', true);
    ctx.restore();
  }

  private drawRivalKite(ctx: CanvasRenderingContext2D, r: KiteEntity): void {
    this.drawTail(ctx, r.tail, r.cut ? '#fde68a' : r.accentColor, 3.1);
    if (r.tailSecondary) {
      this.drawTail(ctx, r.tailSecondary, r.primaryColor, 2.7);
    }

    ctx.save();
    ctx.translate(r.x, r.y);

    // Subtle golden catch halo for falling cut kites
    if (r.cut) {
      ctx.strokeStyle = `rgba(254, 240, 138, ${0.55 + Math.sin(this.elapsed * 12) * 0.3})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r.size * 1.28, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Telegraph glint before Crimson Fighter dives
    if (!r.cut && r.kind === 'fighter' && r.state === 'telegraph') {
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 24);
      ctx.strokeStyle = `rgba(251, 191, 36, ${0.55 + pulse * 0.45})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r.size * (1.28 + pulse * 0.25), 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.rotate(r.cut ? r.spin : r.tilt);
    this.drawKiteShape(ctx, r.size, r.primaryColor, r.secondaryColor, r.accentColor, false);
    ctx.restore();
  }

  private drawCollectibles(ctx: CanvasRenderingContext2D): void {
    for (const c of this.collectibles) {
      ctx.save();
      ctx.translate(c.x, c.y);
      const bob = Math.sin(c.phase) * 0.08 + 1;
      ctx.scale(bob, bob);

      if (c.kind === 'star') {
        ctx.fillStyle = '#fde047';
        ctx.strokeStyle = '#92400e';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4 + this.elapsed * 1.5;
          const rad = i % 2 === 0 ? c.radius : c.radius * 0.46;
          if (i === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
          else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (c.powerUp) {
        const colors: Record<PowerUpType, { bg: string; ring: string; label: string }> = {
          shield: { bg: '#2563eb', ring: '#bfdbfe', label: 'S' },
          razor: { bg: '#d97706', ring: '#fef08a', label: 'R' },
          magnet: { bg: '#059669', ring: '#a7f3d0', label: 'M' },
        };
        const style = colors[c.powerUp];
        ctx.shadowColor = style.ring;
        ctx.shadowBlur = 12;

        ctx.beginPath();
        ctx.moveTo(0, -c.radius);
        ctx.lineTo(c.radius, 0);
        ctx.lineTo(0, c.radius);
        ctx.lineTo(-c.radius, 0);
        ctx.closePath();
        ctx.fillStyle = style.bg;
        ctx.fill();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = style.ring;
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 14px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(style.label, 0, 1);
      }

      ctx.restore();
    }
  }

  private drawRings(ctx: CanvasRenderingContext2D): void {
    for (const ring of this.rings) {
      ctx.save();
      ctx.translate(ring.x, ring.y);
      const scale = ring.triggered ? 1 + ring.triggerAnim * 0.7 : 1 + Math.sin(ring.phase) * 0.05;
      const alpha = ring.triggered ? 1 - ring.triggerAnim : 0.88;
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;

      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 4;
      ctx.setLineDash([16, 10]);
      ctx.rotate(this.elapsed * 1.4);
      ctx.beginPath();
      ctx.arc(0, 0, ring.radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, ring.radius - 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawSpool(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.translate(x, y);
    // Horizontal carved handle
    ctx.fillStyle = '#5c2d0c';
    ctx.fillRect(-38, -5, 76, 10);
    // Spool cylinder with golden thread
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(-18, -14, 36, 20);
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 1.4;
    for (let i = -14; i <= 14; i += 5) {
      const shift = Math.sin(this.spoolSpin + i * 0.3) * 1.5;
      ctx.beginPath();
      ctx.moveTo(i + shift, -14);
      ctx.lineTo(i - shift, 6);
      ctx.stroke();
    }
    // End rims
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-23, -17, 6, 26);
    ctx.fillRect(17, -17, 6, 26);
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const pt of this.particles) {
      ctx.save();
      ctx.globalAlpha = clamp(pt.alpha, 0, 1);
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.rotation);

      if (pt.shape === 'confetti') {
        ctx.fillStyle = pt.color;
        ctx.fillRect(-pt.size * 0.6, -pt.size * 0.35, pt.size * 1.2, pt.size * 0.7);
      } else if (pt.shape === 'petal') {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, pt.size, pt.size * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (pt.shape === 'spark') {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(0, 0, pt.size * 0.85, 0, Math.PI * 2);
        ctx.fill();
      } else if (pt.shape === 'ring') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, pt.size, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D): void {
    for (const ft of this.floatingTexts) {
      const progress = ft.life / ft.maxLife;
      const alpha = progress < 0.7 ? 1 : 1 - (progress - 0.7) / 0.3;
      const pop = progress < 0.14 ? 0.7 + (progress / 0.14) * 0.42 : 1.0;

      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.translate(ft.x, ft.y);
      ctx.scale(ft.scale * pop, ft.scale * pop);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      ctx.font = '700 22px "Fraunces", Georgia, serif';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(28, 25, 23, 0.75)';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, 0, 0);

      if (ft.subText) {
        ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(28, 25, 23, 0.7)';
        ctx.strokeText(ft.subText, 0, 20);
        ctx.fillStyle = '#fffbeb';
        ctx.fillText(ft.subText, 0, 20);
      }

      ctx.restore();
    }
  }
}
