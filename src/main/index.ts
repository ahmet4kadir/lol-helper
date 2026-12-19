import { app, BrowserWindow, globalShortcut, ipcMain, Menu, Tray } from 'electron'
import { readFileSync, writeFileSync } from 'fs'
import { networkInterfaces } from 'os'
import { join } from 'path'
import { LcuConnector } from './lcu/connector'
import { parseChampSelect, type RawChampSelectSession } from './lcu/champSelect'
import { sendChampSelectMessage } from './lcu/chat'
import { LiveClient } from './live/liveClient'
import { loadStaticData } from './data/ddragon'
import { loadMeta } from './stats/provider'
import { fetchBuild } from './stats/lolalyticsBuild'
import { fetchCounters } from './stats/lolalyticsCounters'
import { champSelectAction } from './lcu/champSelectActions'
import { AfkPilot } from './lcu/afkPilot'
import { autoAccept } from './lcu/autoAccept'
import { RemoteCommands } from './remote/commands'
import { REMOTE_PORT, RemoteServer, lanAddress } from './remote/server'
import { parseGameSession, type RawGameSession } from './lcu/gameSession'
import { getMatch, getProfile, resolvePuuid } from './lcu/players'
import { mockMatch } from './mock'
import { loadChampionDetail } from './data/ddragon'
import type { LiveSnapshot, LobbyMember, PlayerProfile } from '@shared/types'
import { sanitizeAfkConfig, type AfkConfig } from '@shared/afk'
import { KeyHook } from './input/keyHook'
import { createControlWindow, createOverlayWindow, setOverlayEditMode, setOverlayIgnoreMouse } from './windows'
import { trayIcon } from './trayIcon'
import { setCacheDir } from './cacheDir'
import { startUpdater } from './updater'
import { mockChampSelect, mockLive, mockProfile } from './mock'
import { IPC, initialAppState, type AppState } from '@shared/types'

const MOCK = process.env.LOLHELPER_MOCK === '1'

let state: AppState = { ...initialAppState, mock: MOCK }
let controlWin: BrowserWindow | null = null
let overlayWin: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false
let updater: ReturnType<typeof startUpdater> | null = null

function broadcast(): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(IPC.state, state)
  }
}

function patch(p: Partial<AppState>): void {
  const prevPhase = state.phase
  const prevCs = state.champSelect
  state = { ...state, ...p }
  broadcast()
  if (p.phase && p.phase !== prevPhase) onPhaseChange(p.phase)
  if ('champSelect' in p && p.champSelect !== prevCs) {
    onChampSelectChange()
    afkPilot.tick()
  }
}

const IN_GAME = new Set(['GameStart', 'InProgress', 'Reconnect'])

/**
 * Control window: shown for champ select, hidden once the game starts.
 * Overlay: only exists on screen while a game is running.
 */
function onPhaseChange(phase: string): void {
  if (phase === 'ChampSelect') void refreshData()
  if (phase === 'ReadyCheck') acceptMatch()
  // From here on the player has to be there, so AFK mode never carries over to the next game.
  if (IN_GAME.has(phase)) setAfkEnabled(false)
  if (IN_GAME.has(phase)) void loadGameSession()
  else if (state.loading.length) patch({ loading: [] })
  if (controlWin && !controlWin.isDestroyed()) {
    if (phase === 'ChampSelect') {
      controlWin.show()
      controlWin.focus()
    } else if (IN_GAME.has(phase)) {
      controlWin.hide()
    }
  }
  updateOverlayVisibility()
}

function updateOverlayVisibility(): void {
  keys.inGame = MOCK || IN_GAME.has(state.phase) || state.liveConnected
  if (!overlayWin || overlayWin.isDestroyed()) return
  const show = MOCK || IN_GAME.has(state.phase) || state.liveConnected
  if (show && !overlayWin.isVisible()) overlayWin.showInactive()
  else if (!show && overlayWin.isVisible()) overlayWin.hide()
}

// ---------- Build lookup for the local player's champion ----------
const buildCache = new Map<string, import('@shared/types').ChampBuild>()
const BUILD_TTL = 6 * 60 * 60 * 1000

/** Cached build, unless it is old enough to be from a previous patch. */
function cachedBuild(key: string): import('@shared/types').ChampBuild | undefined {
  const b = buildCache.get(key)
  return b && Date.now() - b.fetchedAt < BUILD_TTL ? b : undefined
}

let buildInflight = ''

function onChampSelectChange(): void {
  const cs = state.champSelect
  if (!cs) {
    // Keep the build through loading and the game itself; drop it once we are back in the client.
    if (state.build && !IN_GAME.has(state.phase) && !state.liveConnected) patch({ build: null, buildError: null })
    return
  }
  loadChampSelectProfiles()
  const me = cs.myTeam.find((p) => p.isSelf)
  const championId = me?.championId || me?.pickIntentId || 0
  const champ = state.champions[championId]
  if (!champ) return
  // Lane: assigned position, else the champion's most played lane from meta, else curated.
  const lane = me?.assignedPosition || metaDefaultLane(championId) || champ.roles[0] || 'middle'
  const key = `${championId}:${lane}`
  if (state.build && state.build.championId === championId && state.build.lane === lane) return
  const cached = cachedBuild(key)
  if (cached) {
    patch({ build: cached, buildError: null })
    return
  }
  if (buildInflight === key) return
  buildInflight = key
  fetchBuild(champ, lane)
    .then((b) => {
      buildCache.set(key, b)
      if (buildInflight === key) patch({ build: b, buildError: null })
    })
    .catch((e) => {
      if (buildInflight === key) patch({ build: null, buildError: (e as Error).message })
    })
    .finally(() => {
      if (buildInflight === key) buildInflight = ''
    })
}

// ---------- Player profiles ----------
function storeProfile(p: PlayerProfile): void {
  patch({ profiles: { ...state.profiles, [p.puuid]: p } })
}

function loadProfile(puuid: string): void {
  if (!puuid || MOCK) return
  const have = state.profiles[puuid]
  if (have && Date.now() - have.fetchedAt < 10 * 60 * 1000) return
  getProfile(lcu, puuid)
    .then(storeProfile)
    .catch((e) => console.warn('profile failed', puuid, (e as Error).message))
}

/** Allies' puuids are in the champ select session even when names are hidden. */
function loadChampSelectProfiles(): void {
  for (const p of state.champSelect?.myTeam ?? []) loadProfile(p.puuid)
}

/**
 * Who is in the game, from the client's own session. It is filled in shortly
 * after the phase changes, so retry until both teams are there.
 */
async function loadGameSession(): Promise<void> {
  if (MOCK) return
  for (let i = 0; i < 10 && IN_GAME.has(state.phase); i++) {
    try {
      const loading = parseGameSession(await lcu.request<RawGameSession>('GET', '/lol-gameflow/v1/session'))
      if (!IN_GAME.has(state.phase)) return
      if (loading.length > state.loading.length) {
        patch({ loading })
        for (const p of loading) loadProfile(p.puuid)
      }
      if (loading.length >= 10) return
    } catch (e) {
      console.warn('game session failed', (e as Error).message)
    }
    await new Promise((r) => setTimeout(r, 2000))
  }
}

const liveLookups = new Set<string>()
let liveGameKey = ''

/** In game: make sure we hold the meta build for the champion we are actually playing. */
function ensureLiveBuild(snap: LiveSnapshot): void {
  const meId = snap.activePlayer?.riotId
  const me = snap.players.find((p) => p.riotId === meId)
  if (!me) return
  const champ = Object.values(state.champions).find((c) => c.key === me.rawChampionName.replace('game_character_displayname_', ''))
  if (!champ) return
  const lane = ({ TOP: 'top', JUNGLE: 'jungle', MIDDLE: 'middle', BOTTOM: 'bottom', UTILITY: 'utility' } as Record<string, string>)[me.position] || metaDefaultLane(champ.id) || champ.roles[0] || 'middle'
  const key = `${champ.id}:${lane}`
  if (state.build && state.build.championId === champ.id) return
  const cached = cachedBuild(key)
  if (cached) {
    patch({ build: cached, buildError: null })
    return
  }
  if (buildInflight === key) return
  buildInflight = key
  fetchBuild(champ, lane)
    .then((b) => {
      buildCache.set(key, b)
      patch({ build: b, buildError: null })
    })
    .catch((e) => patch({ buildError: (e as Error).message }))
    .finally(() => {
      if (buildInflight === key) buildInflight = ''
    })
}

/** Once a game is visible, resolve every Riot ID to a puuid and load profiles + champion details. */
function onLiveSnapshot(snap: LiveSnapshot): void {
  ensureLiveBuild(snap)
  const key = snap.players.map((p) => p.riotId).join('|')
  if (key !== liveGameKey) {
    liveGameKey = key
    liveLookups.clear()
    patch({ livePuuids: {} })
  }
  for (const p of snap.players) {
    const champ = Object.values(state.champions).find((c) => c.key === p.rawChampionName.replace('game_character_displayname_', ''))
    if (champ && !state.champDetails[champ.id] && state.ddragonVersion) {
      loadChampionDetail(state.ddragonVersion, champ)
        .then((d) => patch({ champDetails: { ...state.champDetails, [d.id]: d } }))
        .catch(() => {})
    }
    if (!p.riotId || liveLookups.has(p.riotId) || MOCK || !lcu.connected) continue
    liveLookups.add(p.riotId)
    resolvePuuid(lcu, p.riotId)
      .then((puuid) => {
        patch({ livePuuids: { ...state.livePuuids, [p.riotId]: puuid } })
        loadProfile(puuid)
      })
      .catch((e) => console.warn('puuid lookup failed', p.riotId, (e as Error).message))
  }
}

function metaDefaultLane(championId: number): string {
  if (!state.meta) return ''
  let best = { lane: '', pct: 0 }
  for (const [lane, rows] of Object.entries(state.meta.byLane)) {
    const r = rows.find((x) => x.championId === championId)
    if (r && (r.lanePct ?? 0) > best.pct) best = { lane, pct: r.lanePct ?? 0 }
  }
  return best.lane
}

// ---------- LCU (client) ----------
const lcu = new LcuConnector()

async function refreshFromLcu(): Promise<void> {
  try {
    const phase = await lcu.request<string>('GET', '/lol-gameflow/v1/gameflow-phase')
    patch({ phase })
    if (phase === 'ChampSelect') {
      const raw = await lcu.request<RawChampSelectSession>('GET', '/lol-champ-select/v1/session')
      patch({ champSelect: parseChampSelect(raw) })
    } else {
      patch({ champSelect: null })
    }
  } catch {
    /* endpoint may 404 outside of champ select */
  }
}

lcu.subscribe('/lol-gameflow/v1/gameflow-phase')
lcu.subscribe('/lol-champ-select/v1/session')
lcu.subscribe('/lol-lobby/v2/lobby')

interface RawLobby {
  members?: { puuid?: string; summonerId?: number; gameName?: string; tagLine?: string; summonerName?: string; isLeader?: boolean; firstPositionPreference?: string; secondPositionPreference?: string }[]
}

function parseLobby(raw: RawLobby | null): LobbyMember[] {
  return (raw?.members ?? []).map((m) => ({
    puuid: m.puuid ?? '',
    riotId: m.gameName ? `${m.gameName}#${m.tagLine ?? ''}` : (m.summonerName ?? ''),
    isLeader: !!m.isLeader,
    pos1: (m.firstPositionPreference ?? '').toLowerCase(),
    pos2: (m.secondPositionPreference ?? '').toLowerCase()
  }))
}

async function refreshLobby(): Promise<void> {
  try {
    const raw = await lcu.request<RawLobby>('GET', '/lol-lobby/v2/lobby')
    const lobby = parseLobby(raw)
    patch({ lobby })
    for (const m of lobby) loadProfile(m.puuid)
  } catch {
    patch({ lobby: [] })
  }
}

/** The logged-in player's own profile. Refreshed after every game so the home screen stays current. */
async function refreshMe(force = false): Promise<void> {
  try {
    const me = await lcu.request<{ puuid: string }>('GET', '/lol-summoner/v1/current-summoner')
    if (!me?.puuid) return
    patch({ mePuuid: me.puuid })
    const p = await getProfile(lcu, me.puuid, force)
    storeProfile(p)
  } catch (e) {
    console.warn('me profile failed', (e as Error).message)
  }
}

lcu.on('connected', () => {
  patch({ lcuConnected: true })
  void refreshFromLcu()
  void refreshMe()
  void refreshLobby()
})
lcu.on('disconnected', () => patch({ lcuConnected: false, phase: 'None', champSelect: null }))
lcu.on('event', (ev: { uri: string; eventType: string; data: unknown }) => {
  if (ev.uri === '/lol-gameflow/v1/gameflow-phase') {
    patch({ phase: String(ev.data) })
    if (ev.data !== 'ChampSelect') patch({ champSelect: null })
    // Fresh match history once the post-game screen shows.
    if (ev.data === 'EndOfGame' || ev.data === 'PreEndOfGame') setTimeout(() => void refreshMe(true), 8000)
    if (ev.data === 'Lobby' || ev.data === 'None') void refreshLobby()
  } else if (ev.uri === '/lol-lobby/v2/lobby') {
    if (ev.eventType === 'Delete') patch({ lobby: [] })
    else {
      const lobby = parseLobby(ev.data as RawLobby)
      patch({ lobby })
      for (const m of lobby) loadProfile(m.puuid)
    }
  } else if (ev.uri === '/lol-champ-select/v1/session') {
    if (ev.eventType === 'Delete') patch({ champSelect: null })
    else patch({ champSelect: parseChampSelect(ev.data as RawChampSelectSession) })
  }
})

// ---------- AFK mode ----------
const afkPilot = new AfkPilot({
  lcu,
  getState: () => state,
  fetchCounters,
  fetchBuild: async (champ, lane) => {
    const key = `${champ.id}:${lane}`
    const build = cachedBuild(key) ?? (await fetchBuild(champ, lane))
    buildCache.set(key, build)
    return build
  },
  defaultLane: metaDefaultLane,
  log: afkLog
})

function afkLog(text: string): void {
  patch({ afk: { ...state.afk, log: [...state.afk.log, { at: Date.now(), text }].slice(-50) } })
}

function setAfkEnabled(enabled: boolean): void {
  if (enabled === state.afk.enabled) return
  patch({ afk: { ...state.afk, enabled } })
  afkLog(enabled ? 'AFK mode on' : 'AFK mode off')
  afkPilot.tick()
}

// ---------- Auto accept ----------
let readyCheck = 0

function acceptMatch(): void {
  const id = ++readyCheck
  // A dodged queue brings a new ready check, which must not be answered by the old one's timer.
  const wanted = (): boolean => id === readyCheck && state.autoAccept && state.phase === 'ReadyCheck'
  if (!wanted()) return
  autoAccept({ lcu, wanted })
    .then((accepted) => accepted && afkLog('Accepted the match'))
    .catch((e) => afkLog(`Could not accept the match: ${(e as Error).message}`))
}

// ---------- Phone control ----------
const remote = new RemoteServer(
  new RemoteCommands({
    lcu,
    getState: () => state,
    applyLoadout: (id) => afkPilot.loadout(id),
    onManualAction: () => setAfkEnabled(false)
  }),
  () => state.champions
)

async function setRemote(on: boolean): Promise<void> {
  if (!on) {
    await remote.stop()
    patch({ remote: { on: false, url: '', error: '' } })
    return
  }
  try {
    const host = lanAddress(networkInterfaces())
    if (!host) throw new Error('No home network found. Connect this computer to your router first.')
    patch({ remote: { on: true, url: await remote.start(host), error: '' } })
  } catch (e) {
    const inUse = (e as NodeJS.ErrnoException).code === 'EADDRINUSE'
    patch({ remote: { on: false, url: '', error: inUse ? `Port ${REMOTE_PORT} is used by another program.` : (e as Error).message } })
  }
}

// ---------- Live Client (in-game) ----------
const live = new LiveClient()
live.on('connected', () => {
  patch({ liveConnected: true })
  updateOverlayVisibility()
})
live.on('disconnected', () => {
  patch({ liveConnected: false, live: null })
  updateOverlayVisibility()
})
live.on('snapshot', (snap: LiveSnapshot) => {
  patch({ live: snap })
  onLiveSnapshot(snap)
})

// ---------- Keyboard (Tab held) ----------
const keys = new KeyHook()
keys.on('tab', (held: boolean) => patch({ tabHeld: held }))
keys.on('tabclick', (pt: { x: number; y: number }) => {
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send(IPC.tabClick, pt)
})
keys.on('chat', (text: string) => {
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send(IPC.chatCommand, text)
})

// ---------- Meta stats ----------
async function refreshMeta(force = false): Promise<void> {
  try {
    const meta = await loadMeta(force)
    patch({ meta, metaError: null })
  } catch (e) {
    patch({ metaError: (e as Error).message })
  }
}

/**
 * The app can sit in the tray for days, so game data and meta stats are
 * re-checked on every champ select. Both loaders return their disk cache
 * while it is fresh, so this only hits the network after it expires.
 */
async function refreshData(): Promise<void> {
  try {
    const { champions, items, runes, version } = await loadStaticData()
    if (version !== state.ddragonVersion) patch({ champions, items, runes, ddragonVersion: version, champDetails: {} })
  } catch (e) {
    console.error('Data Dragon load failed', e)
  }
  await refreshMeta()
  onChampSelectChange()
}

// ---------- Mock ----------
function startMock(): void {
  const t0 = Date.now()
  const me = mockProfile('You#TR1', 'c')
  storeProfile(me)
  patch({ lcuConnected: true, mePuuid: me.puuid, lobby: [
    { puuid: 'c', riotId: 'You#TR1', isLeader: true, pos1: 'middle', pos2: 'top' },
    { puuid: 'b', riotId: 'Ally1#TR1', isLeader: false, pos1: 'jungle', pos2: 'fill' }
  ] })
  storeProfile(mockProfile('Ally1#TR1', 'b'))
  // Start on the home screen for 20s, then champ select, so both can be developed.
  setTimeout(() => patch({ phase: 'ChampSelect', champSelect: mockChampSelect }), 20000)
  for (const p of mockChampSelect.myTeam) storeProfile(mockProfile(`Ally${p.cellId}#TR1`, p.puuid))
  setInterval(() => {
    const t = Math.floor((Date.now() - t0) / 1000)
    const snap = mockLive(t)
    patch({ liveConnected: true, live: snap })
    onLiveSnapshot(snap)
    if (Object.keys(state.livePuuids).length === 0) {
      const livePuuids: Record<string, string> = {}
      for (const p of snap.players) {
        const prof = mockProfile(p.riotId)
        livePuuids[p.riotId] = prof.puuid
        storeProfile(prof)
      }
      patch({ livePuuids })
    }
  }, 1000)
}

// ---------- IPC ----------
ipcMain.handle(IPC.getState, () => state)
ipcMain.on(IPC.setOverlayEditMode, (_e, edit: boolean) => applyEditMode(edit))
// The renderer asks to capture the mouse only while the cursor is over a widget
// (any widget in edit mode, interactive ones such as timers in locked mode).
ipcMain.on(IPC.setOverlayIgnoreMouse, (_e, ignore: boolean) => {
  if (overlayWin && !overlayWin.isDestroyed()) setOverlayIgnoreMouse(overlayWin, ignore)
})
ipcMain.on(IPC.openControl, () => showControl())
ipcMain.handle(IPC.sendChampSelectChat, async (_e, body: string) => {
  if (MOCK) return { ok: true }
  try {
    await sendChampSelectMessage(lcu, body)
    return { ok: true }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
})
ipcMain.on(IPC.setAfkEnabled, (_e, on: boolean) => setAfkEnabled(on === true))
ipcMain.on(IPC.setAfkConfig, (_e, raw: unknown) => {
  const config = sanitizeAfkConfig(raw)
  patch({ afk: { ...state.afk, config } })
  saveSettings({ afk: config })
})
ipcMain.on(IPC.setAutoAccept, (_e, on: boolean) => {
  patch({ autoAccept: on === true })
  saveSettings({ autoAccept: on === true })
  acceptMatch() // switched on while a match is waiting
})
ipcMain.on(IPC.setRemote, (_e, on: boolean) => void setRemote(on === true))
ipcMain.on(IPC.refreshMeta, () => void refreshMeta(true))
ipcMain.on(IPC.installUpdate, () => void installUpdate())

/**
 * Tear down everything that touches the system before the installer takes
 * over: the global keyboard hook (a dying process holding a low-level hook
 * stalls Windows input), global shortcuts and the always-on-top overlay.
 */
async function installUpdate(): Promise<void> {
  quitting = true
  try {
    keys.stop()
    globalShortcut.unregisterAll()
    lcu.stop()
    live.stop()
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.destroy()
    tray?.destroy()
  } catch {
    /* best effort */
  }
  // Give the hook thread a moment to unwind before the process is replaced.
  await new Promise((r) => setTimeout(r, 300))
  updater?.installNow()
}
ipcMain.on(IPC.checkUpdate, () => updater?.check())
ipcMain.handle(IPC.getMatch, async (_e, gameId: number) => {
  if (MOCK) return { ok: true, match: mockMatch(gameId) }
  try {
    return { ok: true, match: await getMatch(lcu, gameId) }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
})
ipcMain.handle(IPC.lookupPlayer, async (_e, riotId: string) => {
  if (MOCK) {
    const p = mockProfile(riotId)
    storeProfile(p)
    return { ok: true, puuid: p.puuid }
  }
  try {
    const puuid = await resolvePuuid(lcu, riotId)
    const p = await getProfile(lcu, puuid, true)
    storeProfile(p)
    return { ok: true, puuid }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
})
ipcMain.handle(IPC.champSelectAction, async (_e, championId: number, lock: boolean) => {
  if (MOCK) return { ok: true, type: 'pick' }
  try {
    const r = await champSelectAction(lcu, championId, lock)
    return { ok: true, type: r.type }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
})

function applyEditMode(edit: boolean): void {
  if (overlayWin && !overlayWin.isDestroyed()) setOverlayEditMode(overlayWin, edit)
  patch({ overlayEditMode: edit })
  saveSettings({ overlayEditMode: edit })
}

// ---------- tiny persisted settings ----------
interface Settings {
  overlayEditMode?: boolean
  /** Only the preferences; whether AFK mode is on is never remembered. */
  afk?: AfkConfig
  autoAccept?: boolean
}
function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}
function loadSettings(): Settings {
  try {
    return JSON.parse(readFileSync(settingsPath(), 'utf8')) as Settings
  } catch {
    return {}
  }
}
function saveSettings(p: Partial<Settings>): void {
  try {
    writeFileSync(settingsPath(), JSON.stringify({ ...loadSettings(), ...p }))
  } catch {
    /* best effort */
  }
}

function showControl(): void {
  if (controlWin && !controlWin.isDestroyed()) {
    controlWin.show()
    controlWin.focus()
  } else {
    controlWin = createControlWindow()
    wireControl(controlWin)
  }
}

/** Closing the control window hides it; the app keeps running in the tray. */
function wireControl(win: BrowserWindow): void {
  win.on('close', (e) => {
    if (quitting) return
    e.preventDefault()
    win.hide()
  })
}

function createTray(): void {
  tray = new Tray(trayIcon())
  tray.setToolTip('Scuttle')
  const menu = Menu.buildFromTemplate([
    { label: 'Open', click: showControl },
    { label: 'Toggle overlay edit mode', click: () => applyEditMode(!state.overlayEditMode) },
    { label: 'Refresh meta stats', click: () => void refreshMeta(true) },
    { label: 'Check for updates', click: () => updater?.check() },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        quitting = true
        app.quit()
      }
    }
  ])
  tray.setContextMenu(menu)
  tray.on('click', showControl)
}

// ---------- App ----------
app.whenReady().then(async () => {
  setCacheDir(app.getPath('userData'))
  controlWin = createControlWindow()
  wireControl(controlWin)
  overlayWin = createOverlayWindow()
  overlayWin.hide() // shown by updateOverlayVisibility() once a game is running
  // Locked (click-through) by default; Ctrl+Shift+L or the main window unlocks for layout.
  applyEditMode(loadSettings().overlayEditMode ?? false)
  patch({ afk: { ...state.afk, config: sanitizeAfkConfig(loadSettings().afk) }, autoAccept: loadSettings().autoAccept === true })
  createTray()

  // Ctrl+Shift+L toggles overlay edit/locked mode from inside the game.
  globalShortcut.register('CommandOrControl+Shift+L', () => applyEditMode(!state.overlayEditMode))

  keys.start()
  patch({ keyHookAvailable: keys.available, keyHookError: keys.error })
  updater = startUpdater((update) => patch({ update }))

  try {
    const { champions, items, runes, version } = await loadStaticData()
    patch({ champions, items, runes, ddragonVersion: version })
  } catch (e) {
    console.error('Data Dragon load failed', e)
  }
  await refreshMeta()
  onChampSelectChange()
  updateOverlayVisibility()

  if (MOCK) startMock()
  else {
    lcu.start()
    live.start()
  }
})

app.on('before-quit', () => {
  quitting = true
  void remote.stop()
  keys.stop()
  globalShortcut.unregisterAll()
  lcu.stop()
  live.stop()
})

// Keep running in the tray even when every window is hidden/closed.
app.on('window-all-closed', () => {
  /* no-op */
})
