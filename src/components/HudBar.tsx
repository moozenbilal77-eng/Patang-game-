import { Pause, Play, Shield, Volume2, VolumeX } from 'lucide-react';
import type { HudSnapshot } from '../game/types';

interface HudBarProps {
  hud: HudSnapshot;
  onTogglePause: () => void;
  onToggleMute: () => void;
}

export function HudBar({ hud, onTogglePause, onToggleMute }: HudBarProps) {
  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
      {/* Left: Score & quiet unboxed run metadata */}
      <div className="pointer-events-auto flex items-baseline gap-4 rounded-xl bg-[#1c130d]/65 px-4 py-2 backdrop-blur-md">
        <div className="flex items-baseline gap-2">
          <span className="text-xs font-medium text-amber-200/80">Score</span>
          <span className="font-display text-2xl font-bold leading-none text-amber-50 tabular-nums sm:text-3xl">
            {hud.score.toLocaleString()}
          </span>
        </div>

        <div className="hidden items-center gap-2 text-xs text-amber-100/75 sm:flex tabular-nums">
          <span aria-hidden="true">·</span>
          <span>Cut {hud.cuts}</span>
          <span aria-hidden="true">·</span>
          <span>Best {hud.bestScore.toLocaleString()}</span>
          <span aria-hidden="true">·</span>
          <span>Level {hud.level}</span>
        </div>

        {hud.combo > 1 && (
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-amber-300 tabular-nums">
              x{hud.combo}
            </span>
            <div className="h-1.5 w-12 overflow-hidden rounded-full bg-amber-950/70">
              <div
                className="h-full bg-amber-300 transition-transform duration-75 origin-left"
                style={{ transform: `scaleX(${hud.comboTimerRatio})` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Center: Compact active power-up strip */}
      {(hud.hasShield || hud.activePowerUps.length > 0) && (
        <div className="hidden items-center gap-3 rounded-xl bg-[#1c130d]/60 px-3.5 py-2 text-xs font-medium text-amber-50 backdrop-blur-md md:flex tabular-nums">
          {hud.hasShield && (
            <span className="flex items-center gap-1.5 text-sky-200">
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              Shield
            </span>
          )}
          {hud.activePowerUps.map((p) => (
            <span
              key={p.type}
              className={p.type === 'razor' ? 'text-amber-300' : 'text-emerald-300'}
            >
              {p.type === 'razor' ? 'Golden Manjha' : 'Magnet'} {p.remaining.toFixed(1)}s
            </span>
          ))}
        </div>
      )}

      {/* Right: Lives & functional audio/pause controls */}
      <div className="pointer-events-auto flex items-center gap-2 rounded-xl bg-[#1c130d]/65 px-3 py-1.5 backdrop-blur-md">
        <div
          className="flex items-center gap-1.5 pr-1"
          aria-label={`Lives: ${hud.lives} of ${hud.maxLives}`}
        >
          {Array.from({ length: hud.maxLives }).map((_, i) => {
            const active = i < hud.lives;
            return (
              <svg
                key={i}
                viewBox="0 0 24 24"
                className={`h-5 w-5 transition-opacity duration-200 ${
                  active ? 'text-amber-400 opacity-100' : 'text-stone-400 opacity-30'
                }`}
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M12 2L20 11L12 21L4 11L12 2Z" />
              </svg>
            );
          })}
          <span className="ml-0.5 text-xs font-semibold text-amber-50/90 tabular-nums">
            {hud.lives}/{hud.maxLives}
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={hud.muted ? 'Unmute sound' : 'Mute sound'}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-amber-100/90 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-300"
        >
          {hud.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={onTogglePause}
          aria-label={hud.state === 'PAUSED' ? 'Resume game' : 'Pause game'}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-amber-100/90 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-300"
        >
          {hud.state === 'PAUSED' ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
        </button>
      </div>
    </header>
  );
}
