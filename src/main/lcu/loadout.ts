import type { ChampBuild, RuneInfo } from '@shared/types'
import type { LcuConnector } from './connector'

type Lcu = Pick<LcuConnector, 'request'>

const FLASH = 4
const PAGE_NAME = 'LoL Helper AFK'

/** Sets both summoner spells, leaving Flash on the key it is on now. */
export async function applySpells(lcu: Lcu, ids: number[], current: { spell1Id: number; spell2Id: number }): Promise<void> {
  if (ids.length !== 2) throw new Error('no summoner spell data for this champion')
  let [a, b] = ids
  if ((current.spell2Id === FLASH && a === FLASH) || (current.spell1Id === FLASH && b === FLASH)) [a, b] = [b, a]
  await lcu.request('PATCH', '/lol-champ-select/v1/session/my-selection', { spell1Id: a, spell2Id: b })
}

interface RunePage {
  id: number
  name: string
  isValid?: boolean
}

/**
 * Writes the build's runes to a page of our own and selects it. The player's
 * pages are never changed or deleted: without our page or a free slot it fails.
 */
export async function applyRunes(lcu: Lcu, build: ChampBuild['runes'], runes: Record<number, RuneInfo>): Promise<void> {
  const { primary, secondary, shards } = build
  const primaryStyleId = runes[primary[0]]?.style
  const subStyleId = runes[secondary[0]]?.style
  if (primary.length !== 4 || secondary.length !== 2 || shards.length !== 3 || !primaryStyleId || !subStyleId)
    throw new Error('no complete rune data for this champion')
  const body = { name: PAGE_NAME, primaryStyleId, subStyleId, selectedPerkIds: [...primary, ...secondary, ...shards], current: true }

  const own = (await lcu.request<RunePage[]>('GET', '/lol-perks/v1/pages')).find((p) => p.name === PAGE_NAME)
  let page: RunePage | undefined
  if (own) page = await lcu.request<RunePage>('PUT', `/lol-perks/v1/pages/${own.id}`, { ...body, id: own.id })
  else {
    const inv = await lcu.request<{ canAddCustomPage?: boolean }>('GET', '/lol-perks/v1/inventory')
    if (inv?.canAddCustomPage === false) throw new Error('no free rune page; delete one in the client')
    page = await lcu.request<RunePage>('POST', '/lol-perks/v1/pages', body)
  }
  if (page?.isValid === false) throw new Error('the client rejected the rune page')
  const id = page?.id ?? own?.id
  if (id) await lcu.request('PUT', '/lol-perks/v1/currentpage', id)
}
