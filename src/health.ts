import type { Seat, Skill } from '../shared/api'

// 受益者可能在上文或选项中，尤其是革制、示恭和行殇。
const sharedSkills = new Set([
  'sid:oldqianxi',
  'sid:olzaowang',
  'sid:yongdi',
  'sid:yingba',
  'sid:zhongjie',
  'sid:mbsidai',
  'sid:twsidai',
  'sid:twgezhi',
  'sid:twshigong',
  'name:拥嫡',
  'name:缠怨',
  'name:慑惧',
  'name:炬湮',
  'name:兆乱',
  'name:行殇',
])

export function maxHpScope(skill: Skill) {
  if (!/体力值?上限/.test(skill.description)) return 'none'
  const text = skill.description
    .replace(/\s/g, '')
    .replace(/体力值上限/g, '体力上限')
    .replace(/当你(?:增加|减少|失去)\d+点体力上限[前后时]/g, '')
  // 摸牌至上限、回复至上限、以体力上限计算 X 均不改变上限。
  const change =
    /(?:加|减少?|失去)(?:[0-9１２３一二三四五六七八九十两⑨Xx]+点|等量的?|等同于“灵”数的)体力上限|体力上限数?(?:调整[至为]|减少?至|增加至|[+＋-]\d)|调整体力上限至/
  if (!change.test(text)) return 'none'
  if (
    sharedSkills.has(skill.key) ||
    /(?:角色|其|队友|目标|对方|双方)(?:各|可以|均)?(?:增加?|加|减少?|失去).{0,4}体力上限/.test(text)
  )
    return 'all'
  return 'self'
}

export function canAdjustMax(seats: Seat[], uid: number) {
  return seats.some(({ id, card }) => {
    if (!card) return false
    const applies = (s: Skill) => {
      const scope = maxHpScope(s)
      return scope === 'all' || (scope === 'self' && id === uid)
    }
    return (card.deputy ? [card, card.deputy] : [card]).some(
      (g) =>
        g.hero.skills.some((s) => !s.inactive && !g.disabled?.includes(s.key) && applies(s)) ||
        g.items.some((i) => i.skill && (id === uid || i.visible) && applies(i.skill)),
    )
  })
}

export function jadeMeter(hp: number, max: number) {
  // 高上限采用单枚勾玉 + 精确数值，避免长列表挤占牌面。
  const compact = max > 6
  return {
    tone: hp <= 1 ? 'critical' : hp === 2 ? 'low' : 'healthy',
    compact,
    slots: Array.from({ length: compact ? 1 : max }, (_, i) => ({ id: i, filled: hp > i })),
    hp,
    max,
  }
}

export type HpTouch = {
  kind: 'art' | 'jade'
  startX: number
  startY: number
  x: number
  y: number
  moved: boolean
  ended: boolean
  bounds?: { left: number; width: number }
}

export function jadeTarget(touch: HpTouch, max: number) {
  if (!touch.bounds || !touch.bounds.width) return null
  const { left, width } = touch.bounds
  const x = (touch.x - left) / width
  // 每枚勾玉对应 1 到上限。拖出左边缘可调到 0，负数由立绘或修正入口处理。
  return Math.max(0, Math.min(max, max > 6 ? Math.round(x * max) : Math.floor(x * max) + 1))
}
