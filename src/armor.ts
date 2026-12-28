import type { Seat, Skill } from '../shared/api'

// 按技能版本区分同名技能。结姻等技能的受益者要跨句判断。
const sharedArmorSkills = new Set([
  'sid:mbzhenfu', // 牵招 · 镇抚
  'sid:sbanguo', // 界朱治 · 安国
  'sid:sbjieyin', // 谋孙尚香 · 结姻
  'sid:sbxiayuan', // 谋于禁 · 狭援
  'sid:sbjieyue', // 谋于禁 · 节钺
  'sid:mbzuoyou', // 李昭焦伯 · 佐佑
])

function grantsArmorToOthers(skill: Skill) {
  if (sharedArmorSkills.has(skill.key)) return true
  // 新导入的技能只匹配授予护甲的短句，避免把“交给其他角色一张牌，…你获得护甲”算作全场。
  const text = skill.description
    .replace(/\s/g, '')
    .replace(/(?:[0-9Xx一二三四五六七八九十两]+|等量)点?护甲/g, '护甲')
  return (
    /(?:角色|队友|其他人|目标|其|对方)(?:可以|各|均|分别)?(?:获得|增加|加上)护甲/.test(text) ||
    /(?:给|为)[^，。；：]{0,12}(?:角色|队友|目标|其他人)(?:增加|加)?护甲/.test(text)
  )
}

export function armorVisibility(seats: Seat[]) {
  const visible: Record<number, boolean> = {}
  let shared = false
  for (const { id, card } of seats) {
    if (!card) continue
    visible[id] = card.armor > 0
    for (const general of card.deputy ? [card, card.deputy] : [card]) {
      if (general.hero.armor > 0) visible[id] = true
      for (const skill of general.hero.skills) {
        if (skill.inactive || general.disabled?.includes(skill.key) || !skill.description.includes('护甲'))
          continue
        visible[id] = true
        if (grantsArmorToOthers(skill)) shared = true
      }
      for (const item of general.items) {
        if (!item.skill?.description.includes('护甲')) continue
        visible[id] = true
        if (item.visible && grantsArmorToOthers(item.skill)) shared = true
      }
    }
  }
  if (shared) {
    for (const { id, card } of seats) if (card) visible[id] = true
  }
  return visible
}
