import type { Difficulty, StoredProgress } from './types';

const STORAGE_KEY = 'patang_festival_progress_v1';

const DEFAULT_PROGRESS: StoredProgress = {
  bestScores: {
    easy: 0,
    classic: 0,
    pro: 0,
  },
  totalCuts: 0,
  bestCombo: 0,
  muted: false,
  lastDifficulty: 'classic',
};

export function loadProgress(): StoredProgress {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROGRESS, bestScores: { ...DEFAULT_PROGRESS.bestScores } };
    const parsed = JSON.parse(raw) as Partial<StoredProgress>;
    return {
      bestScores: {
        easy: Number(parsed.bestScores?.easy ?? 0) || 0,
        classic: Number(parsed.bestScores?.classic ?? 0) || 0,
        pro: Number(parsed.bestScores?.pro ?? 0) || 0,
      },
      totalCuts: Number(parsed.totalCuts ?? 0) || 0,
      bestCombo: Number(parsed.bestCombo ?? 0) || 0,
      muted: Boolean(parsed.muted),
      lastDifficulty:
        parsed.lastDifficulty === 'easy' ||
        parsed.lastDifficulty === 'classic' ||
        parsed.lastDifficulty === 'pro'
          ? parsed.lastDifficulty
          : 'classic',
    };
  } catch {
    return { ...DEFAULT_PROGRESS, bestScores: { ...DEFAULT_PROGRESS.bestScores } };
  }
}

export function saveProgress(progress: StoredProgress): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function recordGameResult(
  progress: StoredProgress,
  difficulty: Difficulty,
  score: number,
  cuts: number,
  maxCombo: number
): { progress: StoredProgress; isNewBest: boolean } {
  const prevBest = progress.bestScores[difficulty] ?? 0;
  const isNewBest = score > prevBest && score > 0;
  const next: StoredProgress = {
    ...progress,
    bestScores: {
      ...progress.bestScores,
      [difficulty]: Math.max(prevBest, score),
    },
    totalCuts: progress.totalCuts + cuts,
    bestCombo: Math.max(progress.bestCombo, maxCombo),
    lastDifficulty: difficulty,
  };
  saveProgress(next);
  return { progress: next, isNewBest };
}
