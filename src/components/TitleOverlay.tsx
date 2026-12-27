import { Volume2, VolumeX } from 'lucide-react';
import { useState } from 'react';
import titleArtUrl from '../assets/images/patang_title_art_1798311303036.jpg';
import type { Difficulty } from '../game/types';

const TITLE_ART_PATH = titleArtUrl;

interface TitleOverlayProps {
  difficulty: Difficulty;
  bestScore: number;
  totalCuts: number;
  bestCombo: number;
  muted: boolean;
  onSelectDifficulty: (difficulty: Difficulty) => void;
  onStart: () => void;
  onToggleMute: () => void;
}

const DIFFICULTIES: { id: Difficulty; label: string }[] = [
  { id: 'easy', label: 'Easy' },
  { id: 'classic', label: 'Classic' },
  { id: 'pro', label: 'Pro' },
];

export function TitleOverlay({
  difficulty,
  bestScore,
  totalCuts,
  bestCombo,
  muted,
  onSelectDifficulty,
  onStart,
  onToggleMute,
}: TitleOverlayProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 sm:p-6">
      <div className="relative w-full max-w-md animate-settle-in rounded-3xl bg-[#1c130d]/78 p-7 text-center shadow-2xl backdrop-blur-lg sm:p-9">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute sound' : 'Mute sound'}
          className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-xl text-amber-100/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-300"
        >
          {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>

        {/* Handcrafted circular emblem art with resilient fallback */}
        <div className="mx-auto mb-5 h-32 w-32 animate-float-gentle overflow-hidden rounded-full bg-gradient-to-br from-amber-500 via-rose-600 to-indigo-900 shadow-lg ring-2 ring-amber-300/75 sm:h-36 sm:w-36">
          {!imgFailed ? (
            <img
              src={TITLE_ART_PATH}
              alt="Patang diamond kite and wooden spool emblem"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full scale-[1.03] object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              <svg viewBox="0 0 64 64" className="h-16 w-16 text-amber-200" fill="currentColor" aria-hidden="true">
                <path d="M32 6L54 30L32 56L10 30L32 6Z" />
              </svg>
            </div>
          )}
        </div>

        <h1 className="font-display text-5xl font-bold tracking-tight text-amber-50 sm:text-6xl">
          Patang
        </h1>
        <p className="mx-auto mt-2.5 max-w-xs text-sm leading-relaxed text-amber-100/85">
          Glide through the sunset breeze, pull tight to slice rival strings, and catch falling kites for bonus streaks.
        </p>

        {/* Interactive segmented difficulty selector */}
        <div className="mx-auto mt-6 inline-flex items-center gap-1 rounded-xl bg-black/35 p-1" role="group" aria-label="Difficulty">
          {DIFFICULTIES.map((item) => {
            const active = difficulty === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectDifficulty(item.id)}
                className={`whitespace-nowrap shrink-0 rounded-lg px-4 py-2 text-xs font-semibold transition-all duration-150 focus-visible:outline-2 focus-visible:outline-amber-300 ${
                  active
                    ? 'bg-amber-400 text-[#1c130d] shadow-sm'
                    : 'text-amber-100/80 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="mt-6">
          <button
            type="button"
            onClick={onStart}
            className="w-full whitespace-nowrap rounded-2xl bg-amber-400 px-8 py-3.5 text-base font-bold text-[#1c130d] shadow-lg transition-all duration-150 hover:bg-amber-300 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
          >
            Start Game
          </button>
        </div>

        {/* Quiet unboxed controls & record metadata */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-amber-100/70 tabular-nums">
          <span>Move: Mouse, Touch, or Arrows</span>
          <span aria-hidden="true">·</span>
          <span>Pull &amp; Slice: Click or Space</span>
        </div>

        {(bestScore > 0 || totalCuts > 0) && (
          <div className="mt-3 flex items-center justify-center gap-2 text-xs font-medium text-amber-200/85 tabular-nums">
            <span>Best {bestScore.toLocaleString()}</span>
            <span aria-hidden="true">·</span>
            <span>Total Cuts {totalCuts}</span>
            {bestCombo > 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span>Top Streak x{bestCombo}</span>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
