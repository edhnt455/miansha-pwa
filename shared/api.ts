export type HealthResponse = {
  status: 'ok' | 'unavailable'
  schemaVersion: number
}

export type SkillControl = {
  label: string
  choices: { label: string; detail: string; input?: string }[]
}
export type SkillEvent = {
  key: string
  status: string
  keep?: boolean
  added: string[]
  lost: string[]
  edits: Record<string, string>
  items: number[]
  hp: number
  max: number
  armor: number
  faction?: string
  savedHp?: number
  reset?: string
}
export type Skill = {
  origin?: string
  gained?: string
  status?: string
  inactive?: boolean
  control?: SkillControl
  key: string
  name: string
  description: string
  voices: string[]
}
export type Hero = {
  id: number
  external: string
  name: string
  pack: string
  faction: string
  bio: string
  raw: string
  hp: { current: number; max: number } | null
  armor: number
  image: string
  thumb: string
  death: string
  arrival: string
  skills: Skill[]
}
export type PairRule = 'subtract' | 'average'
export type Settings = {
  customPick: boolean
  pairRule?: PairRule
  duel?: boolean
  circle?: boolean
  identity?: number
  pool: number
  mode: 'oral' | 'random' | 'fixed' | 'rotate'
  designated: number
  initial: number
  bonus: number
  swaps: number
  hpBonus: number
  maxBonus: number
  feiyang: boolean
  bahu: boolean
  reward: boolean
}

export function isLandlordGame(s: Settings) {
  return !s.duel && !s.identity && !s.circle
}

// 杀上保下按入座顺序循环，座号从 1 开始。首位阵亡者的下家获胜。
export function circleNeighbors(seat: number) {
  return { upper: seat === 1 ? 3 : seat - 1, lower: seat === 3 ? 1 : seat + 1 }
}
export const circleResults = [1, 2, 3].map((seat) => {
  const winner = circleNeighbors(seat).lower
  return { result: seat + '号阵亡，' + winner + '号胜', winner }
})

export type Template = {
  id: number
  kind: '标记' | '限定' | '觉醒' | '转换' | '额外武将' | '临时技能' | '装备'
  name: string
  note: string
  visible: boolean
  min: number
  max: number
  initial: number
  source: 'all' | 'current' | 'pool'
  pool: number
  count: number
}
export type Item = Template & {
  value: number
  cards: Hero[]
  skill?: Skill
  awakening?: {
    key: string
    choices: number[]
    applied?: { delta: number; clipped: number }
  }
}
export type General = {
  hero: Hero
  events?: SkillEvent[]
  disabled: string[]
  items: Item[]
}
export type Card = General & {
  deputy?: General
  hp: number
  max: number
  armor: number
  dead: boolean
  flipped: boolean
  chained: boolean
}
export type Identity = '主公' | '忠臣' | '反贼' | '内奸'
export type Seat = {
  identity?: Identity
  id: number
  name: string
  avatar: number
  card?: Card
  online?: boolean
  thumb?: string
}
export type RoomView = {
  publicRoll?: RollResult
  privateRoll?: RollResult
  id: string
  version: number
  host: number
  settings: Settings
  seats: Seat[]
  stage: 'waiting' | 'draft' | 'play' | 'ended'
  game: string
  round: number
  lord: number
  result: string
  candidates: Hero[]
  remaining: number
  poolName: string
  size: number
  needed: number
  notice: string
}
export type Player = {
  id: number
  name: string
  avatar: number | null
  prefs: { mute?: boolean; volume?: number; settings?: Settings }
  room: string | null
}
export type Pool = { id: number; name: string; size: number }
export type PickPage = { rows: Hero[]; total: number; pages: number }

export type RollResult = {
  version: number
  by: string
  title: string
  scope: string
  result: string
}

export type RollGroup = { mode: string; title: string; options: string[] }

// 只认已核对的武将版本与技能。技能没有来源 ID 时，图鉴使用 name:技能名。
const randomSkills: Record<string, [string, string]> = {
  ol_jsrg_lvbu: ['name:戒酒', '技能'],
  dc_caoshuang: ['sid:dcjianzhuan', '渐专'],
  bianxi: ['sid:dunxi', '角色'],
  zhangren: ['sid:chuanxin', '技能'],
  ol_hujinding: ['sid:olqingyuan', '角色'],
  mb_muludawang: ['sid:mbshoufa', '兽法'],
  mb_chengui: ['sid:mbguimou', '诡谋'],
  sihuan_lvbu: ['name:无常', '无常'],
  lijue: ['sid:xinfu_langxi', '狼袭'],
  ol_xurong: ['sid:xinfu_xionghuo', '凶镬'],
  xurong: ['sid:xinfu_xionghuo', '凶镬'],
  ol_caoying: ['name:伏间', '角色'],
  caoying: ['sid:xinfu_fujian', '角色'],
  ol_zhangliao: ['name:止啼', '装备栏'],
  app_liuling: ['name:酕醄', '角色'],
  sb_caopi: ['name:行殇', '装备栏'],
  caohua: ['sid:caiyi', '彩翼'],
}
const effects: Record<string, string[]> = {
  渐专: ['令角色弃牌', '摸牌', '重铸', '自己弃牌'],
  兽法: ['豹 · 受伤', '鹰 · 获得牌', '熊 · 弃装备', '兔 · 摸牌'],
  诡谋: ['使用牌最少', '弃置牌最少', '获得牌最少'],
  无常: ['失去体力', '获得其牌', '其随机弃牌'],
  狼袭: ['0 点伤害', '1 点伤害', '2 点伤害'],
  凶镬: ['火焰伤害', '失去体力', '获得其两张牌'],
  彩翼: ['第 1 项', '第 2 项', '第 3 项', '第 4 项'],
}

export function randomTools(seats: Seat[]) {
  if (seats.some((s) => !s.card)) return null
  const sources: string[] = []
  const presets = new Set<string>()
  const skills: RollGroup[] = []
  const players: string[] = []
  seats.forEach(({ card, name }, index) => {
    if (!card) return
    const seat = index + 1 + '号'
    if (!card.dead) players.push(seat + ' ' + name)
    for (const general of card.deputy ? [card, card.deputy] : [card]) {
      const hero = general.hero
      const active = hero.skills.filter((s) => !s.inactive && !general.disabled?.includes(s.key))
      for (const match of active) {
        const rule = randomSkills[match.origin || hero.external]
        if (!rule || rule[0] !== match.key) continue
        sources.push(hero.name + '「' + match.name + '」')
        presets.add(rule[1])
      }
      if (active.length)
        skills.push({
          mode: '技能',
          title: seat + ' ' + hero.name + (card.deputy ? (hero === card.hero ? ' · 主将' : ' · 副将') : ''),
          options: active.map((s) => s.name),
        })
    }
  })
  if (!sources.length) return null
  const groups: RollGroup[] = [
    ...Array.from(presets)
      .filter((p) => effects[p])
      .map((title) => ({ mode: '选项', title, options: effects[title] })),
    { mode: '角色', title: '角色', options: players },
    { mode: '装备栏', title: '装备栏', options: ['武器', '防具', '进攻坐骑', '防御坐骑', '宝物'] },
    { mode: '数字', title: '数字', options: [] },
    { mode: '选项', title: '选项编号', options: ['1', '2', '3', '4', '5', '6'] },
    ...skills,
  ]
  const first = Array.from(presets)[0]
  const initial = groups.findIndex((g) => g.title === first || g.mode === first)
  return { groups, sources: sources.join('、'), initial }
}

export function chosenHeroIds(seats: Seat[]) {
  return seats.flatMap(({ card }) =>
    !card ? [] : card.deputy ? [card.hero.id, card.deputy.hero.id] : [card.hero.id],
  )
}

export function startingStats(
  settings: Settings,
  lord: boolean,
  identity: Identity | undefined,
  main: Hero,
  deputy?: Hero,
) {
  if (!main.hp || (settings.pairRule && !deputy?.hp)) return null
  const combine = (a: number, b: number) =>
    Math.max(1, settings.pairRule === 'average' ? Math.floor((a + b) / 2) : a + b - 3)
  const hp = deputy?.hp ? combine(main.hp.current, deputy.hp.current) : main.hp.current
  const limit = deputy?.hp ? combine(main.hp.max, deputy.hp.max) : main.hp.max
  const extra = identity === '主公' && (settings.identity ?? 0) >= 5 ? 1 : 0
  const max = limit + (lord ? settings.maxBonus : extra)
  return {
    hp: Math.min(max, hp + (lord ? settings.hpBonus : extra)),
    max,
    armor: main.armor + (deputy?.armor ?? 0),
  }
}
