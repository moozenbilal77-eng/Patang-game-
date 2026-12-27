import type { HudSnapshot } from '../game/types';

interface EndOverlayProps {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onReturnToTitle: () => void;
}

export function EndOverlay({
  hud,
  onResume,
  onRestart,
  onReturnToTitle,
}: EndOverlayProps) {
  if (hud.state === 'PAUSED') {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#140e0a]/45 p-4 backdrop-blur-xs">
        <div className="w-full max-w-sm animate-settle-in rounded-3xl bg-[#1c130d]/88 p-7 text-center shadow-2xl backdrop-blur-lg">
          <h2 className="font-display text-3xl font-bold text-amber-50">Paused</h2>
          <p className="mt-1.5 text-sm text-amber-100/75 tabular-nums">
            Score {hud.score.toLocaleString()} · Cut {hud.cuts} · Level {hud.level}
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onResume}
              className="w-full whitespace-nowrap rounded-2xl bg-amber-400 px-6 py-3 text-sm font-bold text-[#1c130d] transition-colors hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-amber-200"
            >
              Resume
            </button>
            <button
              type="button"
              onClick={onRestart}
              className="w-full whitespace-nowrap rounded-2xl bg-white/10 px-6 py-3 text-sm font-semibold text-amber-50 transition-colors hover:bg-white/18 focus-visible:outline-2 focus-visible:outline-amber-200"
            >
              Restart
            </button>
            <button
              type="button"
              onClick={onReturnToTitle}
              className="w-full whitespace-nowrap rounded-2xl px-6 py-2.5 text-sm font-medium text-amber-100/75 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-amber-200"
            >
              Back to Menu
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#140e0a]/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md animate-settle-in rounded-3xl bg-[#1c130d]/88 p-8 text-center shadow-2xl backdrop-blur-lg">
        {hud.isNewBest && (
          <p className="text-xs font-semibold text-amber-300">New Best Score</p>
        )}
        <h2 className="font-display mt-1 text-4xl font-bold text-amber-50">
          Round Over
        </h2>

        <div className="mt-5">
          <div className="font-display text-6xl font-bold leading-none text-amber-300 tabular-nums">
            {hud.score.toLocaleString()}
          </div>
          <p className="mt-2 text-xs text-amber-100/70 tabular-nums">
            Best {hud.bestScore.toLocaleString()} ·{' '}
            {hud.difficulty.charAt(0).toUpperCase() + hud.difficulty.slice(1)}
          </p>
        </div>

        <div className="mt-6 grid grid-cols-3 gap-4 border-y border-white/10 py-4 tabular-nums">
          <div>
            <div className="text-xl font-bold text-amber-50">{hud.cuts}</div>
            <div className="mt-0.5 text-xs text-amber-100/65">Kites Cut</div>
          </div>
          <div>
            <div className="text-xl font-bold text-amber-50">{hud.caught}</div>
            <div className="mt-0.5 text-xs text-amber-100/65">Caught</div>
          </div>
          <div>
            <div className="text-xl font-bold text-amber-50">
              {hud.maxCombo > 1 ? `x${hud.maxCombo}` : '1'}
            </div>
            <div className="mt-0.5 text-xs text-amber-100/65">Best Streak</div>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
          <button
            type="button"
            onClick={onRestart}
            className="flex-1 whitespace-nowrap rounded-2xl bg-amber-400 px-6 py-3.5 text-sm font-bold text-[#1c130d] shadow-md transition-all hover:bg-amber-300 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-amber-200"
          >
            Play Again
          </button>
          <button
            type="button"
            onClick={onReturnToTitle}
            className="whitespace-nowrap rounded-2xl bg-white/10 px-6 py-3.5 text-sm font-semibold text-amber-50 transition-colors hover:bg-white/18 focus-visible:outline-2 focus-visible:outline-amber-200"
          >
            Menu
          </button>
        </div>
      </div>
    </div>
  );
}
