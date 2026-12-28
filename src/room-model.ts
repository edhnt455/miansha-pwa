import type { General, Hero, RoomView, Seat, Skill } from '../shared/api'
import { circleNeighbors, circleResults, randomTools } from '../shared/api'

export const stages = { waiting: '等待入座', draft: '看将与换将', play: '选择武将', ended: '本局结束' }
export const modes = ['oral', 'random', 'fixed', 'rotate'] as const
export const modeLabels = ['口头抢地主', '随机地主', '房主指定', '轮流地主']
export const pairOptions = ['单武将', '双武将 · 相加减三', '双武将 · 相加除以二向下取整']
export const rollModes = ['角色', '装备栏', '技能', '选项', '数字']
export const fields = [
  { key: 'initial', label: '初始候选', min: 1, max: 20 },
  { key: 'bonus', label: '地主补将', min: 0, max: 10 },
  { key: 'swaps', label: '整批换将', min: 0, max: 10 },
  { key: 'hpBonus', label: '地主体力加成', min: 0, max: 20 },
  { key: 'maxBonus', label: '地主上限加成', min: 0, max: 20 },
] as const
export const flags = [
  { key: 'customPick', label: '自定义选将' },
  { key: 'feiyang', label: '飞扬' },
  { key: 'bahu', label: '跋扈' },
  { key: 'reward', label: '农民阵亡提醒' },
] as const

const factions: Record<string, string> = { 魏: 'wei', 蜀: 'shu', 吴: 'wu', 群: 'qun', 神: 'shen' }
export const factionClass = (name: string) => (factions[name] ? 'f' + factions[name] : '')

export type ShownSkill = Skill & { disabled: boolean }

export function generalSkills(g?: General): ShownSkill[] {
  return g?.hero.skills.map((s) => ({ ...s, disabled: !!s.inactive || g.disabled.includes(s.key) })) ?? []
}

export function generalItems(g?: General) {
  if (!g) return []
  return g.items.filter((item) => {
    if (item.kind !== '觉醒' && item.kind !== '限定') return true
    return !g.hero.skills.some(
      (s) =>
        s.name === item.name &&
        (s.control || s.status || /^(?:(?:主公|宗族|持恒|锁定)技[，,])*(觉醒|限定)技/.test(s.description)),
    )
  })
}

export function inspectGenerals(seat?: Seat | null) {
  const card = seat?.card
  if (!card) return []
  return (card.deputy ? [card, card.deputy] : [card]).map((g) => ({
    id: g.hero.id,
    hero: g.hero,
    items: generalItems(g),
    skills: generalSkills(g),
  }))
}

export function circleGuide(r: RoomView, self: Seat) {
  if (!r.settings.circle || r.seats.length !== 3) return null
  const seat = r.seats.indexOf(self) + 1
  const dead = r.seats.filter((s) => s.card?.dead)
  return {
    seat,
    ...circleNeighbors(seat),
    suggested: dead.length === 1 ? circleResults[r.seats.indexOf(dead[0])].result : '',
  }
}

export function rollPanel(tools: NonNullable<ReturnType<typeof randomTools>>, index: number) {
  const group = tools.groups[index]
  if (!group) return null
  const choices = tools.groups.flatMap((g, i) => (g.mode === group.mode ? [{ title: g.title, index: i }] : []))
  return {
    index,
    choices,
    choice: choices.findIndex((c) => c.index === index),
    mode: group.mode,
    title: group.title,
    options: group.options.map((label, id) => ({ label, id, selected: true })),
  }
}

export function inputPlaceholder(kind: string) {
  if (kind === '武将与梅影') return '蜀将名或ID、梅影数，如 刘备、4'
  if (kind === '选技') return '技能名，可用顿号分隔'
  if (kind === '弃技') return '失去的技能名，用顿号分隔'
  return '输入' + kind + '（整数）'
}

export function itemToggleLabel(kind: string, value: number) {
  const state =
    kind === '转换'
      ? value
        ? '阴'
        : '阳'
      : kind === '觉醒'
        ? value
          ? '已觉醒'
          : '未觉醒'
        : kind === '装备'
          ? value
            ? '已装备'
            : '未装备'
          : value
            ? '已用'
            : '未用'
  return state + ' · 切换'
}
