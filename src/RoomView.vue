<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { Hero, Pool, RoomView, Seat, Settings, Skill } from '../shared/api'
import {
  chosenHeroIds,
  circleResults,
  isLandlordGame,
  randomTools,
  startingStats,
} from '../shared/api'
import { armorVisibility } from './armor'
import { canAdjustMax, jadeMeter, jadeTarget } from './health'
import { ApiError, roomAction, roomActive, roomHeroes } from './api'
import {
  circleGuide,
  factionClass,
  fields,
  flags,
  generalItems,
  generalSkills,
  inputPlaceholder,
  inspectGenerals,
  itemToggleLabel,
  modeLabels,
  modes,
  pairOptions,
  rollModes,
  rollPanel,
  stages,
} from './room-model'
import './room.css'

const props = defineProps<{
  room: RoomView
  connected: boolean
  playerId: number
  pools: Pool[]
  mute: boolean
  volume: number
  error: string
}>()
const emit = defineEmits<{
  back: []
  update: [room: RoomView | null]
  reconnect: []
}>()

const goals: Record<string, string> = {
  主公: '与忠臣一起消灭所有反贼和内奸',
  忠臣: '保护主公，消灭所有反贼和内奸',
  反贼: '击败主公，避免内奸独活',
  内奸: '先清除其他玩家，最后击败主公并独活',
}
type Dialog =
  | { kind: 'confirm'; title: string; body: string; ok: string; cancel: boolean }
  | { kind: 'input'; title: string; placeholder: string; value: string }
  | { kind: 'choices'; title: string; options: { label: string; detail: string }[] }
type Gesture = {
  kind: 'art' | 'jade'
  deputy: boolean
  startX: number
  startY: number
  x: number
  y: number
  moved: boolean
  consumed: boolean
  pointerId: number
  timer: number
  bounds?: { left: number; width: number }
}

const busy = ref(false)
const editing = ref(false)
const settling = ref(false)
const poolOpen = ref(false)
const keyword = ref('')
const lastQuery = ref('')
const searchPage = ref(1)
const searching = ref(false)
const searchError = ref('')
const results = ref<Awaited<ReturnType<typeof roomHeroes>> | null>(null)
const picks = ref<Hero[]>([])
const deputy = ref(false)
const detail = ref<Hero | null>(null)
const candidate = ref(false)
const otherId = ref<number | null>(null)
const lordSkillsOpen = ref(false)
const artError = ref(false)
const thumbError = ref(false)
const artPreview = ref('')
const hpPreview = ref<number | null>(null)
const hpEffects = ref<{ id: number; from: number; to: number; delta: number; revived: boolean }[]>([])
const toastText = ref('')
const dialog = ref<Dialog | null>(null)
const panel = ref<ReturnType<typeof rollPanel>>(null)
const rollMin = ref('1')
const rollMax = ref('6')
const rollCount = ref(1)
const rollRepeat = ref(false)
const rollPrivate = ref(false)
const inputText = ref('')
const tileStops = new Set<() => void>()
let searchSeq = 0
let alive = true
let pending: ((value: unknown) => void) | null = null
let toastTimer = 0
let effectTimer = 0
let heartbeat = 0
let gesture: Gesture | null = null
let lastTap = 0
let lastDeputy = false
let audio: HTMLAudioElement | undefined

const self = computed(() => props.room.seats.find((s) => s.id === props.playerId) ?? null)
const host = computed(() => props.room.host === self.value?.id)
const landlord = computed(() => isLandlordGame(props.room.settings))
const solo = computed(() => props.room.settings.pool === 0)
const capacity = computed(() => props.room.settings.identity || (props.room.settings.duel ? 2 : 3))
const modeIndex = computed(() => modes.indexOf(props.room.settings.mode))
const pairIndex = computed(() => (props.room.settings.pairRule === 'average' ? 2 : props.room.settings.pairRule ? 1 : 0))
const numberFields = computed(() =>
  landlord.value ? fields : fields.filter((field) => field.key === 'initial' || field.key === 'swaps'),
)
const flagFields = computed(() => (landlord.value ? flags : flags.filter((flag) => flag.key === 'customPick')))
const circle = computed(() => (self.value ? circleGuide(props.room, self.value) : null))
const outcomes = computed(() => {
  const settings = props.room.settings
  if (settings.circle) return [...circleResults.map((item) => item.result), '作废']
  if (settings.identity) return ['主忠胜', '反贼胜', '内奸胜', '作废']
  if (settings.duel) return ['1号胜', '2号胜', '作废']
  return ['地主胜', '农民胜', '作废']
})
const canRecordWin = computed(() => props.room.stage === 'play' && props.room.seats.every((seat) => seat.card))
const tools = computed(() => (props.room.stage === 'play' ? randomTools(props.room.seats) : null))
const armor = computed(() => armorVisibility(props.room.seats))
const showMax = computed(() => (self.value ? canAdjustMax(props.room.seats, self.value.id) : false))
const activeGeneral = computed(() => {
  const card = self.value?.card
  if (!card) return undefined
  return deputy.value ? card.deputy : card
})
const skills = computed(() => generalSkills(activeGeneral.value))
const activeItems = computed(() => generalItems(activeGeneral.value))
const portraits = computed(() => {
  const card = self.value?.card
  return card?.deputy ? [card.hero, card.deputy.hero] : []
})
const other = computed(() => props.room.seats.find((seat) => seat.id === otherId.value) ?? null)
const inspected = computed(() => inspectGenerals(other.value))
const preview = computed(() => {
  if (!self.value || picks.value.length !== 2) return null
  return startingStats(
    props.room.settings,
    props.room.lord === self.value.id,
    self.value.identity,
    picks.value[0],
    picks.value[1],
  )
})
const takenIds = computed(() =>
  props.room.settings.customPick && props.room.stage === 'play' && !self.value?.card
    ? chosenHeroIds(props.room.seats).join(',')
    : '',
)
const taken = computed(() => {
  const map: Record<number, boolean> = {}
  for (const id of takenIds.value.split(',')) if (id) map[Number(id)] = true
  return map
})
const shownHeroes = computed(() => (poolOpen.value ? (results.value?.rows ?? []) : props.room.candidates))
const sessionKey = computed(() => {
  const card = self.value?.card
  return [props.room.id, props.room.stage, props.room.round, props.room.game, card ? 1 : 0].join('|')
})
const hpState = computed(() => {
  const card = self.value?.card
  if (!card) return ''
  return [props.room.stage, card.hp, card.max, card.dead ? 1 : 0].join(':')
})
const toolsKey = computed(() => (tools.value ? JSON.stringify(tools.value.groups) : ''))
const hpValue = computed(() => hpPreview.value ?? self.value?.card?.hp ?? 0)
const meter = computed(() => {
  const card = self.value?.card
  return card ? jadeMeter(hpValue.value, card.max) : null
})
const displayedRoll = computed(() => (rollPrivate.value ? props.room.privateRoll : props.room.publicRoll))

watch(sessionKey, () => {
  searchSeq++
  poolOpen.value = false
  keyword.value = ''
  lastQuery.value = ''
  results.value = null
  searchError.value = ''
  searching.value = false
  picks.value = []
  deputy.value = false
  detail.value = null
  candidate.value = false
  otherId.value = null
  settling.value = false
  editing.value = false
  lordSkillsOpen.value = false
  artError.value = false
  thumbError.value = false
  panel.value = null
  artPreview.value = ''
  cancelHp()
  hpEffects.value = []
})
watch(takenIds, (next, prev) => {
  if (next === prev) return
  const map = taken.value
  const before = picks.value.length
  picks.value = picks.value.filter((hero) => !map[hero.id])
  let lost = picks.value.length !== before
  if (candidate.value && detail.value && map[detail.value.id]) {
    detail.value = null
    candidate.value = false
    lost = true
  }
  if (lost) toast('武将已被其他玩家选走，请重新选择')
})
watch(toolsKey, (next, prev) => {
  if (!panel.value || next === prev) return
  if (!next || !prev) {
    panel.value = null
    return
  }
  const before = (JSON.parse(prev) as unknown[])[panel.value.index]
  const after = (JSON.parse(next) as unknown[])[panel.value.index]
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    panel.value = null
    toast('候选已变化，请重新打开随机工具')
  }
})
watch(hpState, (next, prev) => {
  const card = self.value?.card
  if (!next || !card) {
    hpEffects.value = []
    if (prev) cancelHp()
    return
  }
  if (!prev) return
  const [stage, hp, max, dead] = next.split(':')
  const [, prevHp, prevMax, prevDead] = prev.split(':')
  const reset = stage !== 'play' || dead === '1'
  if (reset || !props.connected) hpEffects.value = []
  else if (hp !== prevHp) {
    const from = Number(prevHp)
    const to = Number(hp)
    const delta = to - from
    hpEffects.value = [{ id: props.room.version, from, to, delta, revived: from <= 0 && to > 0 }]
    window.clearTimeout(effectTimer)
    effectTimer = window.setTimeout(() => {
      hpEffects.value = []
    }, 850)
    navigator.vibrate?.(delta < 0 ? 35 : 12)
  }
  if (reset || hp !== prevHp || max !== prevMax || dead !== prevDead) cancelHp()
})
watch(
  () => props.connected,
  (online) => {
    if (!online) cancelHp()
  },
)
watch(other, (seat) => {
  if (otherId.value && !seat?.card) otherId.value = null
})

function toast(text: string) {
  toastText.value = text
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toastText.value = ''
  }, 2400)
}
function finish(value: unknown) {
  const done = pending
  pending = null
  dialog.value = null
  done?.(value)
}
function openDialog<T>(state: Dialog) {
  if (pending) pending(null)
  dialog.value = state
  return new Promise<T>((resolve) => {
    pending = (value) => resolve(value as T)
  })
}
const askConfirm = (title: string, body: string, ok = '确认', cancel = true) =>
  openDialog<boolean>({ kind: 'confirm', title, body, ok, cancel })
function askInput(title: string, placeholder: string) {
  inputText.value = ''
  return openDialog<string | null>({ kind: 'input', title, placeholder, value: '' })
}
const askChoice = (title: string, options: { label: string; detail: string }[]) =>
  openDialog<number | null>({ kind: 'choices', title, options })

function play(src: string) {
  if (!src || props.mute) return
  audio?.pause()
  audio = new Audio(src)
  audio.volume = Math.min(1, Math.max(0, props.volume || 1))
  void audio.play().catch(() => toast('语音暂不可用'))
}
function playVoice(clips: string[]) {
  if (clips.length) play(clips[Math.floor(Math.random() * clips.length)])
}

async function submit(source: RoomView, action: string, value: unknown) {
  const post = (version: number, next: unknown) =>
    roomAction(source.id, { version, game: source.game, round: source.round, action, value: next })
  try {
    return await post(source.version, value)
  } catch (err) {
    const edit = value as { field?: string; target?: number } | undefined
    if (
      action !== 'adjust' ||
      edit?.field !== 'setHp' ||
      edit.target === undefined ||
      !(err instanceof ApiError) ||
      err.status !== 400 ||
      err.message !== '无效状态'
    )
      throw err
    const hp = self.value?.card?.hp
    if (hp === undefined) throw err
    const steps = Math.abs(edit.target - hp)
    const delta = Math.sign(edit.target - hp)
    if (delta !== 1 && delta !== -1) throw err
    let version = source.version
    let last: { room: RoomView | null } | null = null
    for (let i = 0; i < steps; i++) {
      if (!alive || !props.connected) throw Error('同步中断，请核对体力')
      if (props.room.version !== version || self.value?.card?.hp !== hp + delta * i)
        throw Error('房间已更新，请核对体力')
      last = await post(version, { field: 'hp', delta })
      if (!last.room || i === steps - 1) break
      emit('update', last.room)
      await nextTick()
      version += 1
    }
    if (!last) throw err
    return last
  }
}
async function send(action: string, value?: unknown) {
  if (busy.value || !props.connected || !alive) return
  const source = props.room
  busy.value = true
  try {
    const result = await submit(source, action, value)
    if (!alive) return
    emit('update', result.room)
    const card = result.room?.seats.find((seat) => seat.id === props.playerId)?.card
    if (action === 'choose') play(card?.hero.arrival || '')
    if (action === 'adjust' && (value as { field?: string } | undefined)?.field === 'dead' && card?.dead)
      play(card.hero.death || '')
  } catch (err) {
    toast(err instanceof Error ? err.message : '请求失败，请重试')
    if (alive) emit('reconnect')
  } finally {
    busy.value = false
  }
}
function sendSettings(diff: Partial<Settings>) {
  return send('settings', { ...props.room.settings, ...diff })
}
async function runAction(action: string, value?: unknown) {
  const prompts: Record<string, string> = {
    swap: '整批换掉这组候选？',
    redeal: '确认无人抢地主，三人重新发将？',
    lock: !landlord.value ? '结束所有人换将，进入选将？' : '确认地主并结束所有人的换将？',
    choose: '确认选择该武将？',
    settle: '确认本局结果为「' + String(value) + '」？',
    leave: host.value ? '退出将解散房间，未结束的对局不计战绩' : '确认退出房间？',
  }
  const version = props.room.version
  if (prompts[action] && !(await askConfirm('请确认', prompts[action]))) return
  if (!alive) return
  if (version !== props.room.version) return toast('房间有更新，请重新操作')
  await send(action, value)
}
function pairMode(index: number) {
  const settings = props.room.settings
  const pairRule = index === 1 ? 'subtract' : index === 2 ? 'average' : undefined
  return sendSettings({
    pairRule,
    initial: !!settings.pairRule === !!pairRule ? settings.initial : pairRule ? 8 : settings.identity ? 4 : 5,
  })
}
function fieldMin(key: (typeof fields)[number]['key'], min: number) {
  return key === 'initial' && props.room.settings.pairRule ? 2 : min
}
function changeNumber(key: (typeof fields)[number]['key'], delta: number) {
  return sendSettings({ [key]: Number(props.room.settings[key]) + delta })
}
function changeFlag(key: (typeof flags)[number]['key']) {
  return sendSettings({ [key]: !props.room.settings[key] })
}

async function loadPool(page: number) {
  if (!poolOpen.value) return
  let nextPage = page
  const q = keyword.value.trim()
  if (q !== lastQuery.value) nextPage = 1
  const seq = ++searchSeq
  searching.value = true
  searchError.value = ''
  searchPage.value = nextPage
  lastQuery.value = q
  results.value = null
  try {
    const pageResult = await roomHeroes(props.room.id, props.room.game, q, nextPage)
    if (seq === searchSeq) results.value = pageResult
  } catch (err) {
    if (seq === searchSeq) searchError.value = err instanceof Error ? err.message : '请求失败，请重试'
  } finally {
    if (seq === searchSeq) searching.value = false
  }
}
function togglePool() {
  if (!props.room.settings.customPick || props.room.stage !== 'play' || self.value?.card) return
  poolOpen.value = !poolOpen.value
  if (poolOpen.value && !results.value) return loadPool(1)
}
function openDetail(hero: Hero, fromCandidate: boolean) {
  detail.value = hero
  candidate.value = fromCandidate
  settling.value = false
}
function pickHero(hero: Hero) {
  if (taken.value[hero.id]) return toast('武将已被其他玩家选走')
  if (!props.room.settings.pairRule || props.room.stage !== 'play') return openDetail(hero, true)
  if (!hero.hp) return toast('体力待核对')
  if (picks.value.some((item) => item.id === hero.id)) {
    picks.value = picks.value.filter((item) => item.id !== hero.id)
    return
  }
  if (picks.value.length === 2) return toast('请先点选已选武将取消')
  picks.value = [...picks.value, hero]
}
function bindTile(hero: Hero, event: PointerEvent) {
  if (!event.isPrimary) return
  const startX = event.clientX
  const startY = event.clientY
  let moved = false
  const timer = window.setTimeout(() => {
    moved = true
    openDetail(hero, true)
  }, 520)
  const move = (ev: PointerEvent) => {
    if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 10) {
      moved = true
      window.clearTimeout(timer)
    }
  }
  const stop = () => {
    window.clearTimeout(timer)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    tileStops.delete(stop)
  }
  const up = () => {
    stop()
    if (!moved) pickHero(hero)
  }
  tileStops.add(stop)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
}
function removePick(id?: number) {
  if (id) picks.value = picks.value.filter((hero) => hero.id !== id)
}
function swapOrder() {
  picks.value = [...picks.value].reverse()
}
function clearSearch() {
  keyword.value = ''
  return loadPool(1)
}
async function confirmPair() {
  const chosen = [...picks.value]
  const before = props.room
  if (!preview.value || chosen.length !== 2) return
  if (!(await askConfirm('确认双武将', '主将 ' + chosen[0].name + ' · 副将 ' + chosen[1].name + '，确认后无法更换。')))
    return
  if (!alive) return
  if (before.game !== props.room.game || before.round !== props.room.round) return toast('对局已变化')
  if (chosen.some((hero) => taken.value[hero.id])) return toast('武将已被其他玩家选走')
  await send('choose', chosen.map((hero) => hero.id))
}
function seatStatus(seat: Seat) {
  const parts: string[] = []
  if (seat.identity && (seat.identity === '主公' || seat.card?.dead || props.room.stage === 'ended')) parts.push(seat.identity)
  if (props.room.lord) parts.push(seat.id === props.room.lord ? '地主' : '农民')
  if (seat.card) parts.push(seat.card.dead ? '阵亡' : seat.card.hp + '/' + seat.card.max)
  else if (props.room.stage === 'draft' || props.room.stage === 'play') parts.push('选将中')
  if (!seat.online) parts.push('离线')
  return parts.join(' · ')
}
function inspect(id: number) {
  const seat = props.room.seats.find((item) => item.id === id)
  if (seat?.card && seat.id !== props.playerId) {
    otherId.value = id
    detail.value = null
    settling.value = false
  }
}
async function revealIdentity() {
  const role = self.value?.identity
  if (!role) return
  await askConfirm('你的身份 · ' + role, goals[role] || role, '收起', false)
}

function cancelHp() {
  lastTap = 0
  gesture = null
  if (hpPreview.value !== null) hpPreview.value = null
}
function setHp(target: number) {
  const card = self.value?.card
  if (!card || target === card.hp) return
  if (!props.connected || busy.value) return toast('正在同步，请稍后再试')
  if (!Number.isInteger(target) || target < -999 || target > card.max || target > 999)
    return toast(target > card.max && card.hp === card.max ? '体力已满' : '体力值超出范围')
  if (Math.abs(target - card.hp) === 1) return send('adjust', { field: 'hp', delta: target - card.hp })
  return send('adjust', { field: 'setHp', target })
}
async function correctHp() {
  cancelHp()
  const card = self.value?.card
  const before = props.room
  if (!card) return
  const raw = await askInput('修正体力', '当前 ' + card.hp + '，输入整数，可为负数')
  if (raw === null || !alive) return
  const now = self.value?.card
  if (!now || before.game !== props.room.game || card.hp !== now.hp || card.max !== now.max)
    return toast('对局已更新，请重新确认')
  const value = raw.trim().replace(/^−/, '-')
  if (!/^-?\d+$/.test(value)) return toast('请输入整数')
  setHp(Number(value))
}
function previewArt(useDeputy: boolean) {
  const card = self.value?.card
  const hero = useDeputy ? card?.deputy?.hero : card?.hero
  if (!hero?.image || card?.flipped) return
  artPreview.value = hero.image
}
function artFailed() {
  const hero = self.value?.card?.hero
  if (!thumbError.value && hero?.thumb && hero.image && hero.thumb !== hero.image) thumbError.value = true
  else artError.value = true
}
function pointerDown(event: PointerEvent, kind: 'art' | 'jade', useDeputy = false) {
  if (!event.isPrimary || !self.value?.card) return
  const el = event.currentTarget as HTMLElement
  el.setPointerCapture?.(event.pointerId)
  const next: Gesture = {
    kind,
    deputy: useDeputy,
    startX: event.clientX,
    startY: event.clientY,
    x: event.clientX,
    y: event.clientY,
    moved: false,
    consumed: false,
    pointerId: event.pointerId,
    timer: 0,
  }
  gesture = next
  if (kind === 'jade') {
    const rect = el.getBoundingClientRect()
    next.bounds = { left: rect.left, width: rect.width }
    previewJade(next, false)
    return
  }
  next.timer = window.setTimeout(() => {
    if (gesture !== next || next.moved) return
    next.consumed = true
    previewArt(useDeputy)
  }, 550)
}
function pointerMove(event: PointerEvent) {
  const current = gesture
  if (!current || event.pointerId !== current.pointerId) return
  current.x = event.clientX
  current.y = event.clientY
  if (Math.hypot(current.x - current.startX, current.y - current.startY) > 10) {
    current.moved = true
    window.clearTimeout(current.timer)
  }
  if (current.kind === 'jade') previewJade(current, false)
}
function pointerUp(event: PointerEvent) {
  const current = gesture
  if (!current || event.pointerId !== current.pointerId) return
  gesture = null
  window.clearTimeout(current.timer)
  current.x = event.clientX
  current.y = event.clientY
  if (current.kind === 'jade') return previewJade(current, true)
  if (current.consumed) return
  const dx = Math.abs(current.x - current.startX)
  const dy = current.y - current.startY
  if (current.moved || Math.hypot(dx, dy) > 10) {
    lastTap = 0
    const card = self.value?.card
    if (card && Math.abs(dy) >= 36 && Math.abs(dy) > dx * 1.4) setHp(card.hp + (dy < 0 ? 1 : -1))
    return
  }
  if (self.value?.card?.deputy) deputy.value = current.deputy
  const now = Date.now()
  if (now - lastTap < 350 && current.deputy === lastDeputy) {
    lastTap = 0
    void send('adjust', { field: 'flipped' })
  } else {
    lastTap = now
    lastDeputy = current.deputy
  }
}
function previewJade(current: Gesture, ended: boolean) {
  const card = self.value?.card
  if (!card || Math.abs(current.y - current.startY) > 34) return cancelHp()
  const target = jadeTarget(
    {
      kind: 'jade',
      startX: current.startX,
      startY: current.startY,
      x: current.x,
      y: current.y,
      moved: current.moved,
      ended,
      bounds: current.bounds,
    },
    card.max,
  )
  if (target === null) return
  if (ended) {
    cancelHp()
    setHp(target)
  } else if (target !== hpPreview.value) hpPreview.value = target
}
async function adjust(field: string, delta?: 1 | -1) {
  if (field === 'dead') {
    const card = self.value?.card
    const ok = await askConfirm(
      '修正状态',
      card?.dead ? '确认复活？' : props.room.settings.identity ? '确认阵亡并向全桌公开身份？' : '确认阵亡？不会自动结算胜负。',
    )
    if (!ok || !alive) return
  }
  await send('adjust', { field, deputy: deputy.value, ...(delta ? { delta } : {}) })
}

async function resolveSkill(skill: Skill & { disabled?: boolean }) {
  if (!skill.control || busy.value || !props.connected) return
  const before = props.room
  const choices = skill.control.choices
  let choice = 0
  if (choices.length > 1) {
    const index = await askChoice(
      skill.name,
      choices.map((option) => ({ label: option.label, detail: option.detail })),
    )
    if (index === null || !alive) return
    choice = index
  }
  const option = choices[choice]
  if (!option) return
  let input = ''
  if (option.input) {
    const value = await askInput(skill.name + ' · ' + option.input, inputPlaceholder(option.input))
    if (value === null || !alive) return
    input = value
  }
  const mode = skill.status ? (choice ? 'reset' : 'undo') : 'use'
  const detailText = [option.detail, input ? option.input + ' ' + input : '', mode === 'use' ? '请核对发动条件，实体牌和其他角色的效果线下处理。' : '']
    .filter(Boolean)
    .join('\n')
  if (!(await askConfirm(skill.name + ' · ' + option.label, detailText))) return
  if (!alive) return
  if (before.game !== props.room.game || before.version !== props.room.version) return toast('对局已更新，请重新确认')
  await send('resolveSkill', { key: skill.key, deputy: deputy.value, choice, mode, input })
}
async function awaken(id: number) {
  const before = props.room
  const card = self.value?.card
  const general = deputy.value ? card?.deputy : card
  const item = general?.items.find((entry) => entry.id === id)
  if (!card || !item?.awakening) return
  const { choices, applied } = item.awakening
  let amount = choices[0]
  if (!applied && choices.length > 1) {
    const index = await askChoice(
      item.name,
      choices.map((n) => ({ label: n ? '体力上限 ' + (n > 0 ? '+' : '') + n : '上限不变', detail: '' })),
    )
    if (index === null || !alive) return
    amount = choices[index]
  }
  const max = card.max + (applied ? -applied.delta : amount)
  if (max < 1 || max > 999) return toast('体力上限已达边界')
  const hp = Math.min(max, card.hp + (applied?.clipped ?? 0))
  const title = (applied ? '撤销觉醒' : '确认觉醒') + ' · ' + item.name
  const ok = await askConfirm(title, '体力 ' + card.hp + '/' + card.max + ' → ' + hp + '/' + max + '。回复体力、护甲等其他效果请另行结算。')
  if (!ok || !alive) return
  if (before.game !== props.room.game || before.version !== props.room.version) return toast('对局已更新，请重新确认')
  await send('item', { id, op: applied ? 'undoAwaken' : 'awaken', amount })
}
async function useItem(id: number, op: string) {
  if (op === 'search') {
    const value = await askInput('查找临时技能', '输入完整技能名称')
    if (value?.trim()) await send('item', { id, op: 'draw', query: value.trim() })
    return
  }
  await send('item', { id, op })
}

function openRoll() {
  if (!tools.value) return
  const index = tools.value.initial >= 0 ? tools.value.initial : 0
  panel.value = rollPanel(tools.value, index)
  detail.value = null
  settling.value = false
}
function rollMode(mode: string) {
  if (!tools.value) return
  const index = tools.value.groups.findIndex((group) => group.mode === mode)
  if (index >= 0) {
    panel.value = rollPanel(tools.value, index)
    rollCount.value = 1
  }
}
function rollGroup(index: number) {
  const choice = panel.value?.choices[index]
  if (choice && tools.value) {
    panel.value = rollPanel(tools.value, choice.index)
    rollCount.value = 1
  }
}
function toggleOption(index: number) {
  if (!panel.value) return
  panel.value = {
    ...panel.value,
    options: panel.value.options.map((option, i) => (i === index ? { ...option, selected: !option.selected } : option)),
  }
}
async function drawRoll() {
  if (!tools.value || !panel.value) return
  const numeric = panel.value.mode === '数字'
  const min = numeric ? Number(rollMin.value) : 0
  const max = numeric ? Number(rollMax.value) : 0
  if (numeric && (!/^\d{1,3}$/.test(rollMin.value) || !/^\d{1,3}$/.test(rollMax.value) || min > max))
    return toast('请填写从小到大的整数范围（0～999）')
  const selected = panel.value.options.flatMap((option, index) => (option.selected ? [index] : []))
  const size = numeric ? max - min + 1 : selected.length
  if (!size) return toast('请至少选择一项')
  if (!rollRepeat.value && rollCount.value > size) return toast('候选不足，请减少数量或允许重复')
  const before = props.room.version
  await send('roll', {
    group: panel.value.index,
    selected,
    min,
    max,
    count: rollCount.value,
    repeat: rollRepeat.value,
    private: rollPrivate.value,
  })
  await nextTick()
  const result = rollPrivate.value ? props.room.privateRoll : props.room.publicRoll
  if (panel.value && result && result.version > before) document.getElementById('roll-result')?.scrollIntoView({ block: 'nearest' })
}
function closeSheet() {
  detail.value = null
  candidate.value = false
  otherId.value = null
  settling.value = false
  panel.value = null
  artPreview.value = ''
}

onMounted(() => {
  heartbeat = window.setInterval(() => {
    if (props.connected) void roomActive(props.room.id).catch(() => emit('reconnect'))
  }, 90000)
})
onUnmounted(() => {
  alive = false
  finish(null)
  window.clearInterval(heartbeat)
  window.clearTimeout(toastTimer)
  window.clearTimeout(effectTimer)
  window.clearTimeout(gesture?.timer)
  tileStops.forEach((stop) => stop())
  audio?.pause()
})
</script>

<template>
  <div class="room">
    <header class="topbar">
      <button class="ghost" type="button" @click="emit('back')">返回大厅</button>
      <div>
        <div class="eyebrow">{{ room.poolName }}</div>
        <div class="muted">{{ self?.card && room.stage === 'play' ? '我的武将牌' : stages[room.stage] }}</div>
      </div>
    </header>
    <p v-if="!connected" class="error">{{ error || '连接已中断，正在恢复…' }} <button class="mini" type="button" @click="emit('reconnect')">重新连接</button></p>
    <p v-else-if="error" class="error">{{ error }}</p>

    <section v-if="!self" class="card">
      <p>你已不在这个房间。</p>
      <button class="primary" type="button" @click="emit('back')">返回大厅</button>
    </section>

    <template v-else>
      <div v-if="room.settings.identity && self.identity && room.stage !== 'ended'" class="row">
        <strong class="gold grow">身份局 · {{ room.settings.identity }} 人</strong>
        <button class="mini" type="button" @click="revealIdentity">查看我的身份</button>
      </div>
      <div v-if="circle && room.stage !== 'ended'" class="row circle-guide">
        <span>你是 {{ circle.seat }} 号</span>
        <span class="accent">杀上家 {{ circle.upper }} 号</span>
        <span class="gold">保下家 {{ circle.lower }} 号</span>
      </div>
      <p v-if="room.settings.pairRule" class="gold">双武将 · {{ room.settings.pairRule === 'average' ? '相加除以二向下取整' : '相加减三' }}</p>

      <section class="card">
        <div class="section-title">座位 · {{ room.seats.length }} / {{ capacity }}</div>
        <div class="seat-grid">
          <button
            v-for="(seat, index) in room.seats"
            :key="seat.id"
            type="button"
            class="seat-card"
            :class="{ mine: seat.id === playerId, online: seat.online }"
            @click="inspect(seat.id)"
          >
            <span class="avatar" :class="factionClass(seat.card?.hero.faction || '')">
              <img v-if="seat.thumb" :src="seat.thumb" alt="" />
              <span v-else>{{ seat.name.slice(0, 1) || '空' }}</span>
              <small v-if="seat.id === room.host">房主</small>
            </span>
            <span class="seat-copy">
              <strong>{{ room.settings.duel || room.settings.identity || room.settings.circle ? index + 1 + '号 ' : '' }}{{ seat.name }}</strong>
              <span v-if="seat.card?.deputy">{{ seat.card.hero.name }} / {{ seat.card.deputy.hero.name }}</span>
              <span class="muted">{{ seatStatus(seat) }}</span>
            </span>
          </button>
        </div>
      </section>

      <button v-if="tools" type="button" class="roll-bar" @click="openRoll">
        <span>
          <strong>随机工具</strong>
          <span v-if="room.publicRoll">{{ room.publicRoll.by }} · {{ room.publicRoll.title }} <b class="accent">{{ room.publicRoll.result }}</b></span>
          <span v-else class="muted">{{ tools.sources }}</span>
        </span>
        <span class="gold">打开</span>
      </button>

      <section v-if="room.stage === 'waiting' || room.stage === 'ended'" class="card">
        <h2 v-if="room.result" class="accent">{{ room.result }}</h2>
        <div class="section-title">
          <span>房间设置 · {{ room.seats.length }}/{{ capacity }}</span>
          <button v-if="host && !solo" class="mini" type="button" @click="editing = !editing">{{ editing ? '收起' : '调整' }}</button>
        </div>
        <p>{{ room.poolName }} · {{ room.settings.circle ? '杀上保下' : room.settings.identity ? '身份局' : room.settings.duel ? '双人单挑' : solo ? '单人测试' : modeLabels[modeIndex] }}</p>
        <p class="muted">每人 {{ room.settings.initial }} 名　换将 {{ room.settings.swaps }} 次 <template v-if="landlord">　地主补 {{ room.settings.bonus }} 名</template></p>
        <p v-if="room.settings.customPick" class="gold">自定义选将已开启 · 全员可从本局将池选将</p>
        <p v-if="landlord" class="muted">地主体力 +{{ room.settings.hpBonus }} / 上限 +{{ room.settings.maxBonus }}　{{ room.settings.feiyang ? '飞扬' : '' }} {{ room.settings.bahu ? '跋扈' : '' }} {{ room.settings.reward ? '阵亡提醒' : '' }}</p>
        <p v-if="room.settings.identity" class="muted">开局随机分配身份，主公公开{{ room.settings.identity >= 5 ? '并加 1 点体力和上限' : '' }}。其余玩家阵亡后亮明身份。</p>
        <p v-if="room.settings.circle" class="muted">按入房顺序 1 → 2 → 3 → 1。谁先阵亡，谁的下家获胜。由房主登记结果。</p>
        <div v-if="host && editing" class="stack">
          <label>武将玩法
            <select :value="pairIndex" :disabled="busy || !connected" @change="pairMode(Number(($event.target as HTMLSelectElement).value))">
              <option v-for="(label, index) in pairOptions" :key="label" :value="index">{{ label }}</option>
            </select>
          </label>
          <label>将池
            <select :value="room.settings.pool" :disabled="busy || !connected" @change="sendSettings({ pool: Number(($event.target as HTMLSelectElement).value) })">
              <option v-for="pool in pools" :key="pool.id" :value="pool.id">{{ pool.name }}</option>
            </select>
          </label>
          <label v-if="landlord">地主
            <select :value="room.settings.mode" :disabled="busy || !connected" @change="sendSettings({ mode: ($event.target as HTMLSelectElement).value as Settings['mode'] })">
              <option v-for="(label, index) in modeLabels" :key="label" :value="modes[index]">{{ label }}</option>
            </select>
          </label>
          <div v-for="field in numberFields" :key="field.key" class="row">
            <span class="grow">{{ field.label }}</span>
            <button class="mini" type="button" :disabled="busy || !connected || room.settings[field.key] <= fieldMin(field.key, field.min)" @click="changeNumber(field.key, -1)">−</button>
            <strong>{{ room.settings[field.key] }}</strong>
            <button class="mini" type="button" :disabled="busy || !connected || room.settings[field.key] >= field.max" @click="changeNumber(field.key, 1)">＋</button>
          </div>
          <div v-for="flag in flagFields" :key="flag.key" class="row">
            <span class="grow">{{ flag.label }}<small v-if="flag.key === 'customPick'" class="muted block">结束换将后可搜索本局将池，同一版本先确认先得。</small></span>
            <button class="mini" type="button" :class="{ active: room.settings[flag.key] }" :disabled="busy || !connected" @click="changeFlag(flag.key)">{{ room.settings[flag.key] ? '已开启' : '已关闭' }}</button>
          </div>
        </div>
        <label v-if="host && landlord && modeIndex === 2">指定地主
          <select :value="room.settings.designated" :disabled="busy || !connected" @change="sendSettings({ designated: Number(($event.target as HTMLSelectElement).value) })">
            <option v-for="seat in room.seats" :key="seat.id" :value="seat.id">{{ seat.name }}</option>
          </select>
        </label>
        <p v-for="seat in room.seats" v-show="landlord && modeIndex === 2 && room.settings.designated === seat.id" :key="seat.id" class="gold">已指定 {{ seat.name }}</p>
        <p>池内 {{ room.size }} 名，最低 {{ room.needed }} 名 <strong v-if="room.size < room.needed" class="accent">还缺 {{ room.needed - room.size }} 名</strong></p>
        <button v-if="host" class="primary full" type="button" :disabled="room.seats.length !== capacity || room.size < room.needed || !connected || busy" @click="runAction('start')">{{ room.result ? '再来一局' : '开始游戏' }}</button>
        <p v-else class="muted">等待房主开局</p>
      </section>

      <section v-if="room.stage === 'draft' || (room.stage === 'play' && !self.card)" class="card">
        <div class="section-title">
          <span>{{ poolOpen ? '自定义选将' : '我的候选 · ' + room.candidates.length + ' 名' }}</span>
          <button v-if="room.settings.customPick && room.stage === 'play'" class="mini" :class="{ primary: !poolOpen }" type="button" @click="togglePool">{{ poolOpen ? '返回我的候选' : '自定义选将' }}</button>
          <button v-if="room.stage === 'draft'" class="mini" type="button" :disabled="!room.remaining || !connected || busy" @click="runAction('swap')">整批换将 · {{ room.remaining }}</button>
        </div>
        <p class="muted">{{ room.stage === 'draft' ? '第 ' + room.round + ' 轮 · 点击查看技能，结束换将后确认' : room.settings.pairRule ? '先选主将，再选副将。再次点击取消，长按查看技能。' : '点击武将查看技能并确认' }}</p>
        <div v-if="room.settings.pairRule && room.stage === 'play'" class="pair-choice">
          <div class="row">
            <button class="mini grow" type="button" :disabled="!picks[0]" @click="removePick(picks[0]?.id)">主将 · {{ picks[0] ? picks[0].name + '（' + picks[0].faction + '） ×' : '待选' }}</button>
            <button class="mini" type="button" :disabled="!preview || busy" @click="swapOrder">交换</button>
            <button class="mini grow" type="button" :disabled="!picks[1]" @click="removePick(picks[1]?.id)">副将 · {{ picks[1] ? picks[1].name + ' ×' : '待选' }}</button>
          </div>
          <button class="primary full" type="button" :disabled="!preview || busy || !connected" @click="confirmPair">{{ preview ? '确认双将 · 体力 ' + preview.hp + '/' + preview.max + (preview.armor ? ' · 护甲 ' + preview.armor : '') : '已选 ' + picks.length + ' / 2' }}</button>
        </div>
        <form v-if="poolOpen" class="row" @submit.prevent="loadPool(1)">
          <input v-model="keyword" class="inline-input" maxlength="64" placeholder="武将名、技能名、势力、包或 ID" />
          <button class="primary mini" type="submit">搜索</button>
          <button v-if="keyword" class="mini" type="button" @click="clearSearch">清空</button>
        </form>
        <p v-if="poolOpen && searching" class="muted">正在查询本局将池…</p>
        <div v-else-if="poolOpen && searchError" class="row"><span class="error grow">{{ searchError }}</span><button class="mini" type="button" @click="loadPool(searchPage)">重试</button></div>
        <p v-else-if="poolOpen && results && !results.total" class="muted">没有匹配且体力已核对的武将</p>
        <div v-else-if="poolOpen && results" class="row">
          <span class="muted grow">共 {{ results.total }} 名 · {{ searchPage }} / {{ results.pages }} 页</span>
          <button class="mini" type="button" :disabled="searchPage <= 1" @click="loadPool(searchPage - 1)">上一页</button>
          <button class="mini" type="button" :disabled="searchPage >= results.pages" @click="loadPool(searchPage + 1)">下一页</button>
        </div>
        <div class="hero-grid">
          <article
            v-for="hero in shownHeroes"
            :key="hero.id"
            class="hero-tile"
            :class="{ picked: picks[0]?.id === hero.id || picks[1]?.id === hero.id, taken: taken[hero.id] }"
            @pointerdown="bindTile(hero, $event)"
            @contextmenu.prevent
          >
            <div class="portrait tile-art" :class="factionClass(hero.faction)">
              <img v-if="hero.thumb || hero.image" :src="hero.thumb || hero.image" :alt="hero.name" />
              <span v-else>{{ hero.name }}</span>
              <b v-if="taken[hero.id]">已选走</b>
              <b v-else-if="picks[0]?.id === hero.id">主</b>
              <b v-else-if="picks[1]?.id === hero.id">副</b>
            </div>
            <strong>{{ hero.name }} · {{ hero.faction }}</strong>
            <small class="muted">{{ hero.pack }}</small>
            <small class="muted">{{ hero.external }}</small>
          </article>
        </div>
        <div v-if="room.stage === 'draft' && host" class="stack">
          <template v-if="landlord && modeIndex === 0">
            <h3>谁抢到地主？</h3>
            <div class="row">
              <button v-for="seat in room.seats" :key="seat.id" class="mini" type="button" :disabled="busy || !connected" @click="runAction('lock', seat.id)">{{ seat.name }}</button>
            </div>
            <button class="full" type="button" :disabled="busy || !connected" @click="runAction('redeal')">无人抢地主，重新发将</button>
          </template>
          <button v-else class="primary full" type="button" :disabled="busy || !connected" @click="runAction('lock')">{{ landlord ? '结束换将，地主补将' : '结束换将，开始选将' }}</button>
        </div>
        <p v-else-if="room.stage === 'draft'" class="muted">等待房主确认{{ landlord && modeIndex === 0 ? '地主' : '结束换将' }}</p>
      </section>

      <section v-if="self.card && room.stage === 'play'" class="play">
        <div class="hero-panel" :class="{ dying: self.card.hp <= 0 && !self.card.dead, struck: hpEffects[0]?.delta < 0 }">
          <div v-if="self.card.deputy" class="pair-board">
            <div v-for="(hero, index) in portraits" :key="hero.id" class="pair-card" :class="{ picked: deputy === (index === 1) }">
              <div
                class="portrait"
                :class="[factionClass(hero.faction), { chain: self.card.chained, dying: self.card.hp <= 0 && !self.card.dead }]"
                @pointerdown="pointerDown($event, 'art', index === 1)"
                @pointermove="pointerMove"
                @pointerup="pointerUp"
                @pointercancel="cancelHp"
                @contextmenu.prevent
              >
                <img v-if="!self.card.flipped && (hero.thumb || hero.image)" :src="hero.thumb || hero.image" :alt="hero.name" />
                <span v-else>{{ self.card.flipped ? '已翻面' : hero.name }}</span>
                <i v-if="self.card.chained">已横置</i>
                <em v-if="self.card.hp <= 0 && !self.card.dead">濒死</em>
                <span v-for="fx in hpEffects" :key="fx.id" class="hp-float" :class="fx.delta < 0 ? 'damage' : 'healing'">{{ fx.delta > 0 ? '+' : '' }}{{ fx.delta }}</span>
              </div>
              <button type="button" class="mini" @click="deputy = index === 1">{{ index ? '副将' : '主将' }} · {{ hero.name }}</button>
              <small class="muted">{{ hero.pack }}</small>
            </div>
          </div>
          <div v-else class="single-art">
            <div
              class="portrait large"
              :class="[factionClass(self.card.hero.faction), { chain: self.card.chained, dying: self.card.hp <= 0 && !self.card.dead }]"
              :aria-label="(self.card.chained ? '已横置，' : '') + '上滑回血，下滑扣血，双击翻面，长按查看完整立绘'"
              @pointerdown="pointerDown($event, 'art', false)"
              @pointermove="pointerMove"
              @pointerup="pointerUp"
              @pointercancel="cancelHp"
              @contextmenu.prevent
            >
              <img
                v-if="!self.card.flipped && (self.card.hero.thumb || self.card.hero.image) && !artError"
                :src="(!thumbError && self.card.hero.thumb) || self.card.hero.image"
                :alt="self.card.hero.name"
                @error="artFailed"
              />
              <span v-else>{{ self.card.flipped ? '已翻面' : self.card.hero.name }}</span>
              <i v-if="self.card.chained">已横置</i>
              <em v-if="self.card.hp <= 0 && !self.card.dead">濒死</em>
              <span v-for="fx in hpEffects" :key="fx.id" class="hp-float" :class="fx.delta < 0 ? 'damage' : 'healing'">{{ fx.delta > 0 ? '+' : '' }}{{ fx.delta }}</span>
            </div>
            <p class="muted">{{ !self.card.flipped && self.card.hero.image && !artError ? '双击翻面 · 长按看大图' : '双击翻面' }}</p>
          </div>
          <div class="stats">
            <div class="row">
              <strong v-if="self.card.deputy" class="gold">势力 · {{ self.card.hero.faction }}</strong>
              <strong v-else>{{ self.card.hero.name }}</strong>
              <span v-if="landlord" class="role">{{ playerId === room.lord ? '地主' : '农民' }}</span>
            </div>
            <p v-if="!self.card.deputy" class="muted">{{ self.card.hero.faction }} · {{ self.card.hero.pack }}</p>
            <div v-if="meter" class="hp-panel" :class="[meter.tone, { previewing: hpPreview !== null }]">
              <div class="row">
                <span>{{ hpPreview !== null ? '预览' : '体力' }}</span>
                <strong class="grow">{{ hpValue }}<small> / {{ meter.max }}</small></strong>
                <button class="mini" type="button" aria-label="输入体力值，可为负数" @click="correctHp">修正</button>
              </div>
              <div
                class="hp-track"
                :aria-label="'体力 ' + hpValue + '，上限 ' + meter.max + '。点选或横拖调整'"
                @pointerdown="pointerDown($event, 'jade')"
                @pointermove="pointerMove"
                @pointerup="pointerUp"
                @pointercancel="cancelHp"
              >
                <div v-if="meter.compact" class="hp-rail">
                  <i :style="{ width: (hpValue > 0 ? (hpValue * 100) / meter.max : 0) + '%' }" />
                  <img :src="hpValue > 0 ? '/assets/jade.svg' : '/assets/jade-empty.svg'" alt="" :style="{ left: 'clamp(15px, ' + (hpValue > 0 ? (hpValue * 100) / meter.max : 0) + '%, calc(100% - 15px))' }" />
                </div>
                <div v-else class="hp-slots">
                  <span v-for="slot in meter.slots" :key="slot.id" class="hp-slot">
                    <img :src="slot.id < hpValue ? '/assets/jade.svg' : '/assets/jade-empty.svg'" alt="" />
                    <b v-for="fx in hpEffects" v-show="hpPreview === null && slot.id >= fx.to && slot.id < fx.from" :key="'break' + fx.id" class="jade-break" />
                    <b v-for="fx in hpEffects" v-show="hpPreview === null && slot.id >= fx.from && slot.id < fx.to" :key="'glow' + fx.id" class="jade-glow" />
                  </span>
                </div>
              </div>
            </div>
            <div v-if="showMax" class="row meter-row">
              <span>上限</span>
              <button class="mini" type="button" aria-label="减少上限" @click="adjust('max', -1)">−</button>
              <strong>{{ self.card.max }}</strong>
              <button class="mini" type="button" aria-label="增加上限" @click="adjust('max', 1)">＋</button>
            </div>
            <div v-if="armor[playerId]" class="row meter-row">
              <span>护甲</span>
              <button class="mini" type="button" aria-label="减少护甲" @click="adjust('armor', -1)">−</button>
              <strong>{{ self.card.armor }}</strong>
              <button class="mini" type="button" aria-label="增加护甲" @click="adjust('armor', 1)">＋</button>
            </div>
            <div class="row">
              <button v-if="self.card.deputy" class="mini" type="button" @click="adjust('flipped')">{{ self.card.flipped ? '翻回' : '翻面' }}</button>
              <button class="mini" type="button" :class="{ active: self.card.chained }" @click="adjust('chained')">{{ self.card.chained ? '解除横置' : '横置' }}</button>
              <button class="mini" type="button" :class="{ active: self.card.dead }" @click="adjust('dead')">{{ self.card.dead ? '复活' : '阵亡' }}</button>
            </div>
            <p class="muted">{{ hpPreview !== null ? '松手设置为 ' + hpPreview + ' 点体力 · 上下移开取消' : '立绘 ↑ 回血 ↓ 扣血　·　点按或横拖' + (self.card.max > 6 ? '体力条' : '勾玉') }}</p>
          </div>
        </div>
        <p v-if="self.card.dead || self.card.hp <= 0 || room.notice" class="accent">{{ self.card.dead ? '已阵亡' : self.card.hp <= 0 ? '濒死 · 还需回复 ' + (1 - self.card.hp) + ' 点体力' : '' }} {{ room.notice }}</p>

        <div v-if="landlord && playerId === room.lord && (room.settings.feiyang || room.settings.bahu)" class="card tight">
          <button class="row plain" type="button" @click="lordSkillsOpen = !lordSkillsOpen">
            <span class="muted">地主技</span>
            <strong class="gold grow">{{ room.settings.feiyang ? '飞扬' : '' }}{{ room.settings.feiyang && room.settings.bahu ? ' · ' : '' }}{{ room.settings.bahu ? '跋扈' : '' }}</strong>
            <span class="muted">{{ lordSkillsOpen ? '收起' : '展开' }}</span>
          </button>
          <p v-if="lordSkillsOpen && room.settings.feiyang"><b class="gold">飞扬　</b>判定阶段开始时，可弃两张手牌，弃置判定区内一张牌。</p>
          <p v-if="lordSkillsOpen && room.settings.bahu"><b class="gold">跋扈　</b>准备阶段摸一张牌，出牌阶段使用杀的次数上限加一。</p>
        </div>
        <h3 v-if="self.card.deputy">{{ deputy ? '副将 · ' + self.card.deputy?.hero.name : '主将 · ' + self.card.hero.name }}</h3>
        <p v-if="self.card.deputy" class="muted">点击武将牌切换技能和标记，长按查看立绘</p>
        <article v-for="skill in skills" :key="skill.key" class="skill">
          <div class="row">
            <button class="plain gold grow" :class="{ dim: skill.disabled }" type="button" @click="playVoice(skill.voices)">{{ skill.name }}</button>
            <button v-if="skill.control" class="mini" type="button" :disabled="busy || !connected" @click="resolveSkill(skill)">{{ skill.control.label }}</button>
            <span v-else-if="skill.status" class="muted">{{ skill.status }}</span>
            <button v-if="skill.voices.length" class="mini" type="button" @click="playVoice(skill.voices)">语音</button>
          </div>
          <p v-if="skill.gained" class="muted">来自「{{ skill.gained }}」</p>
          <p class="description" :class="{ inactive: skill.disabled }">{{ skill.description }}</p>
        </article>
        <article v-for="item in activeItems" :key="item.id" class="card tight">
          <div class="row">
            <strong class="gold grow">{{ item.name }}</strong>
            <button class="mini" type="button" @click="useItem(item.id, 'visibility')">{{ item.visible ? '已公开 · 隐藏' : '已隐藏 · 公开' }}</button>
          </div>
          <p class="muted">{{ item.note }}</p>
          <div v-if="item.kind === '标记'" class="row">
            <button class="mini" type="button" @click="useItem(item.id, 'minus')">−</button>
            <strong>{{ item.value }}</strong>
            <button class="mini" type="button" @click="useItem(item.id, 'plus')">＋</button>
          </div>
          <template v-else-if="item.kind === '额外武将' || item.kind === '临时技能'">
            <div class="row">
              <button class="mini" type="button" @click="useItem(item.id, 'draw')">随机抽取</button>
              <button v-if="item.kind === '临时技能'" class="mini" type="button" @click="useItem(item.id, 'search')">指定技能</button>
              <button class="mini" type="button" @click="useItem(item.id, 'clear')">解除</button>
            </div>
            <p v-if="item.skill">{{ item.skill.name }}　{{ item.skill.description }}</p>
            <button v-for="hero in item.cards" :key="hero.id" class="mini" type="button" @click="openDetail(hero, false)">{{ hero.name }} · {{ hero.pack }}</button>
          </template>
          <button v-else-if="item.awakening" class="full" type="button" :disabled="busy || !connected" @click="awaken(item.id)">{{ item.value ? '已觉醒 · 撤销' : item.awakening.choices.length > 1 ? '觉醒 · 选择上限变化' : '觉醒 · 上限 ' + (item.awakening.choices[0] > 0 ? '+' : '') + item.awakening.choices[0] }}</button>
          <button v-else class="full" type="button" @click="useItem(item.id, 'toggle')">{{ itemToggleLabel(item.kind, item.value) }}</button>
        </article>
      </section>

      <div class="row footer-actions">
        <button v-if="host && (room.stage === 'draft' || room.stage === 'play')" type="button" @click="settling = true; detail = null; otherId = null; panel = null">结算本局</button>
        <button v-if="host || room.stage === 'waiting' || room.stage === 'ended'" type="button" @click="runAction('leave', true)">{{ host ? '解散房间' : '退出房间' }}</button>
      </div>
    </template>

    <div v-if="panel && tools" class="overlay" @click.self="panel = null">
      <div class="sheet">
        <div class="row"><h2 class="grow">随机工具</h2><button class="mini" type="button" @click="panel = null">关闭</button></div>
        <p class="muted">本局 · {{ tools.sources }}</p>
        <div class="row">
          <button v-for="mode in rollModes" :key="mode" class="mini" :class="{ active: panel.mode === mode }" type="button" @click="rollMode(mode)">{{ mode }}</button>
        </div>
        <label v-if="panel.choices.length > 1">{{ panel.mode === '技能' ? '选择武将' : '抽取内容' }}
          <select :value="panel.choice" @change="rollGroup(Number(($event.target as HTMLSelectElement).value))">
            <option v-for="(choice, index) in panel.choices" :key="choice.index" :value="index">{{ choice.title }}</option>
          </select>
        </label>
        <div v-if="panel.mode === '数字'" class="row">
          <input v-model="rollMin" class="inline-input" inputmode="numeric" maxlength="3" aria-label="最小值" placeholder="0～999" />
          <span>至</span>
          <input v-model="rollMax" class="inline-input" inputmode="numeric" maxlength="3" aria-label="最大值" placeholder="0～999" />
        </div>
        <template v-else>
          <p class="muted">{{ panel.mode === '装备栏' ? '请按实桌勾选可抽的装备栏' : panel.title === '彩翼' ? '仅勾选相反状态已移除的选项' : '只抽取勾选项，点击可排除或恢复' }}</p>
          <div v-if="panel.options.length" class="row">
            <button v-for="(option, index) in panel.options" :key="option.id" class="mini" :class="{ active: option.selected }" type="button" @click="toggleOption(index)">{{ option.selected ? '✓ ' : '' }}{{ option.label }}</button>
          </div>
          <p v-else class="error">暂无可抽取的角色</p>
        </template>
        <div class="row">
          <span class="grow">抽取数量</span>
          <button class="mini" type="button" :disabled="rollCount <= 1" @click="rollCount--">−</button>
          <strong>{{ rollCount }}</strong>
          <button class="mini" type="button" :disabled="rollCount >= 20" @click="rollCount++">＋</button>
        </div>
        <div v-if="rollCount > 1" class="row">
          <span class="grow">允许重复</span>
          <button class="mini" :class="{ active: rollRepeat }" type="button" @click="rollRepeat = !rollRepeat">{{ rollRepeat ? '允许' : '不重复' }}</button>
        </div>
        <div class="row">
          <span class="grow">仅自己可见</span>
          <button class="mini" :class="{ active: rollPrivate }" type="button" @click="rollPrivate = !rollPrivate">{{ rollPrivate ? '仅自己' : '全桌公开' }}</button>
        </div>
        <div id="roll-result" class="roll-result">
          <p class="muted">{{ rollPrivate ? '仅自己可见' : '全桌公开' }} · {{ displayedRoll ? '上次抽取 #' + displayedRoll.version : '尚未抽取' }}</p>
          <template v-if="displayedRoll">
            <p>{{ displayedRoll.by }} · {{ displayedRoll.title }}</p>
            <p class="accent">{{ displayedRoll.result }}</p>
            <p class="muted">范围　{{ displayedRoll.scope }}</p>
          </template>
          <p v-else class="muted">候选等概率抽取，效果请线下结算</p>
        </div>
        <button class="primary full" type="button" :disabled="busy || !connected || (panel.mode !== '数字' && !panel.options.length)" @click="drawRoll">{{ busy ? '正在抽取…' : rollPrivate ? '仅自己抽取' : '全桌公开抽取' }}</button>
      </div>
    </div>

    <div v-if="detail || other || settling" class="overlay" @click.self="closeSheet">
      <div class="sheet">
        <div class="row">
          <h2 class="grow">{{ settling ? '登记结果' : other ? other.name + ' · 只读' : detail?.name }}</h2>
          <button class="mini" type="button" @click="closeSheet">关闭</button>
        </div>
        <div class="sheet-body">
          <template v-if="settling">
            <p v-if="!canRecordWin" class="muted">全员确认武将后才能登记胜负。现在只能作废本局。</p>
            <p v-else-if="circle" class="muted">按线下结果选择最先阵亡的座位，其下家获胜。</p>
            <button
              v-for="(item, index) in outcomes"
              :key="item"
              class="full"
              :class="{ primary: !!(circle && circle.suggested === item) }"
              type="button"
              :disabled="!connected || busy || (!canRecordWin && item !== '作废')"
              @click="runAction('settle', item)"
            >{{ room.settings.duel && index < 2 ? room.seats[index]?.name + ' · ' : '' }}{{ item }}</button>
          </template>
          <template v-else-if="other?.card">
            <p class="row">{{ other.card.hero.faction }} · 体力 {{ other.card.hp }}/{{ other.card.max }} <template v-if="armor[other.id]">　护甲 {{ other.card.armor }}</template></p>
            <p class="accent">{{ other.card.dead ? '已阵亡' : '' }} {{ other.card.flipped ? '已翻面' : '' }} {{ other.card.chained ? '已横置' : '' }}</p>
            <div v-for="(general, index) in inspected" :key="general.id">
              <h3 class="gold">{{ other.card.deputy ? (index ? '副将 · ' : '主将 · ') : '' }}{{ general.hero.name }} · {{ general.hero.pack }}</h3>
              <p v-for="skill in general.skills" :key="skill.key"><b :class="{ dim: skill.disabled }">{{ skill.name }}　</b><span v-if="skill.gained" class="muted">来自「{{ skill.gained }}」　</span><span v-if="skill.status || skill.disabled" class="muted">{{ skill.status || '已失效' }}　</span>{{ skill.description }}</p>
              <p v-for="item in general.items" :key="item.id">{{ item.name }}　{{ item.value }} {{ item.note }}<span v-for="hero in item.cards" :key="hero.id">　{{ hero.name }} · {{ hero.pack }}</span><span v-if="item.skill">　{{ item.skill.name }}　{{ item.skill.description }}</span></p>
            </div>
          </template>
          <template v-else-if="detail">
            <p class="muted">{{ detail.pack }} / {{ detail.external }}　{{ detail.faction }}　体力 {{ detail.hp ? detail.hp.current + '/' + detail.hp.max : '待核对' }}</p>
            <img v-if="detail.image" class="detail-art" :src="detail.image" :alt="detail.name" />
            <p v-for="skill in detail.skills" :key="skill.key"><button class="plain gold" type="button" @click="playVoice(skill.voices)">{{ skill.name }}</button>　{{ skill.description }}</p>
          </template>
        </div>
        <button
          v-if="candidate && detail && !room.settings.pairRule && room.stage === 'play'"
          class="primary full"
          type="button"
          :disabled="!detail.hp || taken[detail.id] || busy || !connected"
          @click="runAction('choose', detail.id)"
        >{{ taken[detail.id] ? '已被选走' : '确认选择 ' + detail.name }}</button>
      </div>
    </div>

    <div v-if="artPreview" class="overlay art-preview" @click="artPreview = ''">
      <img :src="artPreview" alt="武将立绘" />
    </div>

    <div v-if="dialog" class="overlay dialog" @click.self="dialog.kind === 'confirm' && !dialog.cancel ? finish(true) : finish(dialog.kind === 'confirm' ? false : null)">
      <div class="sheet">
        <h2>{{ dialog.title }}</h2>
        <template v-if="dialog.kind === 'confirm'">
          <p class="pre">{{ dialog.body }}</p>
          <div class="row">
            <button v-if="dialog.cancel" type="button" @click="finish(false)">取消</button>
            <button class="primary" type="button" @click="finish(true)">{{ dialog.ok }}</button>
          </div>
        </template>
        <form v-else-if="dialog.kind === 'input'" @submit.prevent="finish(inputText)">
          <input v-model="inputText" :placeholder="dialog.placeholder" />
          <div class="row">
            <button type="button" @click="finish(null)">取消</button>
            <button class="primary" type="submit">确定</button>
          </div>
        </form>
        <div v-else class="stack">
          <button v-for="(option, index) in dialog.options" :key="option.label + index" type="button" @click="finish(index)">
            <strong>{{ option.label }}</strong>
            <small v-if="option.detail" class="muted block">{{ option.detail }}</small>
          </button>
          <button type="button" @click="finish(null)">取消</button>
        </div>
      </div>
    </div>
    <p v-if="toastText" class="toast">{{ toastText }}</p>
  </div>
</template>
