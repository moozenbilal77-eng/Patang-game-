/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { EndOverlay } from './components/EndOverlay';
import { HudBar } from './components/HudBar';
import { TitleOverlay } from './components/TitleOverlay';
import { PatangEngine } from './game/engine';
import skyBackdropUrl from './assets/images/patang_sky_backdrop_1798311301030.jpg';
import type { Difficulty, HudSnapshot } from './game/types';

const SKY_BACKDROP_PATH = skyBackdropUrl;

const INITIAL_HUD: HudSnapshot = {
  state: 'TITLE_MENU',
  score: 0,
  bestScore: 0,
  isNewBest: false,
  lives: 3,
  maxLives: 3,
  cuts: 0,
  caught: 0,
  combo: 0,
  comboTimerRatio: 0,
  maxCombo: 0,
  level: 1,
  dashEnergy: 100,
  dashing: false,
  hasShield: false,
  activePowerUps: [],
  difficulty: 'classic',
  muted: false,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<PatangEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [stats, setStats] = useState({ totalCuts: 0, bestCombo: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new PatangEngine(canvas, (snapshot) => {
      setHud(snapshot);
      if (snapshot.state === 'GAME_OVER' || snapshot.state === 'TITLE_MENU') {
        const activeEngine = engineRef.current;
        if (activeEngine) {
          const prog = activeEngine.getProgress();
          setStats({ totalCuts: prog.totalCuts, bestCombo: prog.bestCombo });
        }
      }
    });
    engineRef.current = engine;
    const prog = engine.getProgress();
    setStats({ totalCuts: prog.totalCuts, bestCombo: prog.bestCombo });

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        engine.togglePause();
      } else if (e.code === 'KeyM') {
        engine.toggleMute();
      } else if (e.code === 'Enter') {
        if (hud.state === 'TITLE_MENU' || hud.state === 'GAME_OVER') {
          engine.startGame();
        } else if (hud.state === 'PAUSED') {
          engine.resumeGame();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hud.state]);

  const handleSelectDifficulty = (difficulty: Difficulty) => {
    engineRef.current?.setDifficulty(difficulty);
  };

  const handleStart = () => {
    engineRef.current?.startGame();
  };

  const handleTogglePause = () => {
    engineRef.current?.togglePause();
  };

  const handleResume = () => {
    engineRef.current?.resumeGame();
  };

  const handleReturnToTitle = () => {
    engineRef.current?.returnToTitle();
  };

  const handleToggleMute = () => {
    engineRef.current?.toggleMute();
  };

  return (
    <main className="relative h-dvh w-screen overflow-hidden sky-fallback">
      {/* Full-bleed illustrated golden-hour rooftop sky backdrop (scaled slightly to crop paper border) */}
      {!backdropFailed && (
        <img
          src={SKY_BACKDROP_PATH}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={() => setBackdropFailed(true)}
          className="pointer-events-none absolute inset-0 h-full w-full scale-[1.06] object-cover object-bottom"
        />
      )}

      {/* Subtle warm atmospheric scrim for high kite & string contrast */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#173357]/32 via-transparent to-[#2c1a0e]/28"
      />

      {/* Full-viewport 60fps interactive game canvas */}
      <canvas
        ref={canvasRef}
        className={`relative z-10 block h-full w-full ${
          hud.state === 'PLAYING' ? 'cursor-crosshair' : 'cursor-default'
        }`}
      />

      {/* Active HUD */}
      {(hud.state === 'PLAYING' || hud.state === 'PAUSED') && (
        <HudBar
          hud={hud}
          onTogglePause={handleTogglePause}
          onToggleMute={handleToggleMute}
        />
      )}

      {/* Subtle bottom-left string tension meter + bottom-right hold-to-pull button */}
      {hud.state === 'PLAYING' && (
        <>
          <div className="pointer-events-none fixed bottom-4 left-4 z-20 flex items-center gap-3 rounded-xl bg-[#1c130d]/60 px-3.5 py-2 backdrop-blur-md sm:bottom-5 sm:left-6">
            <span className="text-xs font-medium text-amber-100/85">Tension</span>
            <div className="h-2 w-24 overflow-hidden rounded-full bg-amber-950/75 sm:w-28">
              <div
                className={`h-full origin-left transition-transform duration-75 ${
                  hud.dashing ? 'bg-amber-200' : 'bg-amber-400'
                }`}
                style={{ transform: `scaleX(${Math.max(0.02, hud.dashEnergy / 100)})` }}
              />
            </div>
          </div>

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              engineRef.current?.setDashHeld(true);
            }}
            onPointerUp={() => engineRef.current?.setDashHeld(false)}
            onPointerLeave={() => engineRef.current?.setDashHeld(false)}
            onPointerCancel={() => engineRef.current?.setDashHeld(false)}
            className={`fixed bottom-4 right-4 z-20 select-none whitespace-nowrap rounded-2xl px-6 py-3 text-sm font-bold shadow-lg transition-transform duration-100 active:scale-95 focus-visible:outline-2 focus-visible:outline-amber-200 sm:bottom-5 sm:right-6 ${
              hud.dashing
                ? 'bg-amber-200 text-[#1c130d]'
                : 'bg-amber-400/95 text-[#1c130d] hover:bg-amber-300'
            }`}
          >
            Pull &amp; Slice
          </button>
        </>
      )}

      {/* Title Screen */}
      {hud.state === 'TITLE_MENU' && (
        <TitleOverlay
          difficulty={hud.difficulty}
          bestScore={hud.bestScore}
          totalCuts={stats.totalCuts}
          bestCombo={stats.bestCombo}
          muted={hud.muted}
          onSelectDifficulty={handleSelectDifficulty}
          onStart={handleStart}
          onToggleMute={handleToggleMute}
        />
      )}

      {/* Pause & Game Over overlays */}
      {(hud.state === 'PAUSED' || hud.state === 'GAME_OVER') && (
        <EndOverlay
          hud={hud}
          onResume={handleResume}
          onRestart={handleStart}
          onReturnToTitle={handleReturnToTitle}
        />
      )}
    </main>
  );
}
