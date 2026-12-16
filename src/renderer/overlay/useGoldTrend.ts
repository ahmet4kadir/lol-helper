import { useEffect, useRef, useState } from 'react'
import type { ItemInfo, LiveSnapshot } from '@shared/types'
import { teamGoldDiff } from './lanes'

export const TREND_SEC = 180

export interface GoldSample {
  t: number
  diff: number
}

/** Add a sample and drop those older than needed; a clock that jumps back means a new game. */
export function addSample(samples: GoldSample[], s: GoldSample): GoldSample[] {
  const last = samples[samples.length - 1]
  if (last && s.t < last.t - 5) return [s]
  const all = [...samples, s]
  // Keep one sample at or before the window start as the reference.
  let from = 0
  while (from + 1 < all.length && all[from + 1].t <= s.t - TREND_SEC) from++
  return all.slice(from)
}

/** Change over the window, or null until a full window has been seen. */
export function trendOf(samples: GoldSample[]): number | null {
  if (samples.length < 2) return null
  const last = samples[samples.length - 1]
  return samples[0].t <= last.t - TREND_SEC ? last.diff - samples[0].diff : null
}

/** How the team gold difference moved. Runs all game, also while the gold widget is hidden. */
export function useGoldTrend(live: LiveSnapshot | null, items: Record<number, ItemInfo>): number | null {
  const samples = useRef<GoldSample[]>([])
  const [trend, setTrend] = useState<number | null>(null)
  const t = live?.gameTime
  useEffect(() => {
    if (!live || t === undefined) return
    samples.current = addSample(samples.current, { t, diff: teamGoldDiff(live, items) })
    setTrend(trendOf(samples.current))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t])
  return trend
}
