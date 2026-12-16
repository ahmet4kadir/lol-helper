import { useEffect, useRef, useState } from 'react'
import type { CampKills } from '@shared/jungle'

/** Camps marked dead by the user, shared by the camp timers and the route widget. Cleared when a new game starts. */
export function useCamps(gameTime: number): { kills: CampKills; mark: (id: string) => void; clear: (id: string) => void } {
  const [kills, setKills] = useState<CampKills>({})
  const last = useRef(gameTime)
  useEffect(() => {
    if (gameTime < last.current - 5) setKills({})
    last.current = gameTime
  }, [gameTime])
  return {
    kills,
    mark: (id) => setKills((k) => ({ ...k, [id]: gameTime })),
    clear: (id) =>
      setKills((k) => {
        const n = { ...k }
        delete n[id]
        return n
      })
  }
}
