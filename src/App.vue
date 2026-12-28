<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import type { RoomView } from '../shared/api'
import { clearToken, createRoom, getToken, heroes as fetchHeroes, home, joinRoom, login, room, saveProfile, setToken, type HomeResponse } from './api'
import RoomScreen from './RoomView.vue'

const loading = ref(false)
const error = ref('')
const code = ref('')
const view = ref<'home' | 'room'>('home')
const data = ref<HomeResponse | null>(null)
const currentRoom = ref<RoomView | null>(null)
const roomId = ref('')
const selectedMode = ref<'three' | 'duel' | 'circle' | 'identity'>('three')
const selectedPool = ref(0)
const playerName = ref('')
const playerAvatar = ref(1)
const avatarOptions = ref<Array<{ id: number; name: string; thumb: string }>>([])
const connected = ref(false)
let socket: WebSocket | undefined
let timer: number | undefined

const loggedIn = ref(Boolean(getToken()))
const message = (e: unknown) => (e instanceof Error ? e.message : '请求失败，请重试')
const currentAvatar = () => avatarOptions.value.find((avatar) => avatar.id === playerAvatar.value) || avatarOptions.value[0]
function randomizeAvatar() {
  const choices = avatarOptions.value.filter((avatar) => avatar.id !== playerAvatar.value)
  if (choices.length) playerAvatar.value = choices[Math.floor(Math.random() * choices.length)].id
}

async function loadHome(restore = false) {
  loading.value = true
  error.value = ''
  try {
    data.value = await home()
    if (!avatarOptions.value.length) {
      const result = await fetchHeroes()
      avatarOptions.value = result.rows.filter((hero) => hero.thumb).map((hero) => ({ id: hero.id, name: hero.name, thumb: hero.thumb }))
    }
    if (restore && data.value.player.room) await openRoom(data.value.player.room)
    playerName.value = data.value.player.name
    playerAvatar.value = Number(data.value.player.avatar || 1)
    const saved = data.value.player.prefs.settings?.pool
    const found = data.value.pools.findIndex((pool) => pool.id === saved)
    selectedPool.value = found >= 0 ? found : 0
  } catch (e) {
    error.value = message(e)
  } finally {
    loading.value = false
  }
}
async function submitLogin() {
  if (!code.value.trim()) return (error.value = '请输入网页登录码')
  loading.value = true
  error.value = ''
  try {
    const result = await login(code.value.trim())
    setToken(result.token)
    await loadHome(true)
    loggedIn.value = true
  } catch (e) {
    error.value = message(e)
  } finally {
    loading.value = false
  }
}
async function updateProfile() {
  if (!data.value || !playerName.value.trim()) return
  loading.value = true
  try {
    data.value.player = await saveProfile({ name: playerName.value.trim(), avatar: Number(playerAvatar.value || 1), mute: Boolean(data.value.player.prefs.mute), volume: Number(data.value.player.prefs.volume ?? 1) })
  } catch (e) {
    error.value = message(e)
  } finally {
    loading.value = false
  }
}
async function openRoom(id: string) {
  loading.value = true
  error.value = ''
  try {
    currentRoom.value = await room(id)
    roomId.value = id
    view.value = 'room'
    connectRoom()
  } catch (e) {
    error.value = message(e)
  } finally {
    loading.value = false
  }
}
async function create() {
  if (!data.value?.pools[selectedPool.value]) return (error.value = '暂无可用将池')
  loading.value = true
  error.value = ''
  try {
    const mode = selectedMode.value
    const value = mode === 'duel' ? { duel: true } : mode === 'circle' ? { circle: true } : mode === 'identity' ? { identity: 4, initial: 4, swaps: 0 } : {}
    const result = await createRoom(value, data.value.pools[selectedPool.value].id)
    await openRoom(result.room.id)
  } catch (e) {
    error.value = message(e)
  } finally {
    loading.value = false
  }
}
function closeSocket() {
  const current = socket
  socket = undefined
  current?.close()
}
function connectRoom() {
  closeSocket()
  if (timer) clearTimeout(timer)
  if (!roomId.value || view.value !== 'room') return
  connected.value = false
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const current = new WebSocket(`${protocol}//${location.host}/ws`, ['bearer', getToken()])
  socket = current
  current.onmessage = (event) => {
    if (socket !== current || view.value !== 'room') return
    connected.value = true
    error.value = ''
    const next = JSON.parse(String(event.data)) as RoomView | null
    if (!next) {
      backHome()
      return
    }
    currentRoom.value = next
  }
  current.onclose = () => {
    if (socket !== current) return
    connected.value = false
    if (view.value === 'room') timer = window.setTimeout(refreshRoom, 3000)
  }
}
async function refreshRoom() {
  const id = roomId.value
  if (view.value !== 'room' || !id) return
  try {
    const next = await room(id)
    if (view.value !== 'room' || roomId.value !== id) return
    currentRoom.value = next
    error.value = ''
  } catch (e) {
    const text = message(e)
    if (/房间不可用|不存在/.test(text)) return backHome()
    error.value = text
  }
  if (view.value === 'room') connectRoom()
}
function applyRoom(next: RoomView | null) {
  if (!next || next.id !== roomId.value) return backHome()
  currentRoom.value = next
}
function backHome() {
  view.value = 'home'
  currentRoom.value = null
  connected.value = false
  if (timer) clearTimeout(timer)
  closeSocket()
  loadHome()
}
function logout() {
  view.value = 'home'
  currentRoom.value = null
  connected.value = false
  if (timer) clearTimeout(timer)
  closeSocket()
  clearToken()
  loggedIn.value = false
  data.value = null
}
onMounted(() => { if (loggedIn.value) loadHome(true) })
onUnmounted(() => { socket?.close(); if (timer) clearTimeout(timer) })
</script>

<template>
  <main class="shell" :class="{ wide: view === 'room' && !!currentRoom }">
    <section v-if="!loggedIn || !data || !getToken()" class="login card">
      <div class="eyebrow">面杀助手 / PWA</div>
      <h1>手机选将，实体牌出牌结算</h1>
      <p class="muted">浏览器版与微信小程序共用同一套房间和战绩。</p>
      <form @submit.prevent="submitLogin">
        <label>网页登录码<input v-model="code" autocomplete="one-time-code" placeholder="请输入管理员提供的登录码" /></label>
        <button class="primary" :disabled="loading">{{ loading ? '登录中…' : '进入面杀助手' }}</button>
      </form>
      <p v-if="error" class="error">{{ error }}</p>
    </section>

    <template v-else-if="view === 'home'">
      <header class="topbar"><div><div class="eyebrow">面杀助手</div><h1>游戏大厅</h1></div><button class="ghost" @click="logout">退出</button></header>
      <section class="card profile-row">
        <div><strong>{{ data.player.name || '未设置昵称' }}</strong><span class="muted">　PWA 玩家</span></div>
        <div class="profile-editor">
          <input v-model="playerName" placeholder="设置昵称" aria-label="用户名" />
          <button class="avatar-picker" type="button" :title="`当前头像：${currentAvatar()?.name || '武将'}，点击随机更换`" @click="randomizeAvatar"><img v-if="currentAvatar()?.thumb" :src="currentAvatar().thumb" :alt="currentAvatar().name" /><span v-else>武</span><small>{{ currentAvatar()?.name || '随机武将' }}</small></button>
          <button type="button" @click="randomizeAvatar">换一个</button>
          <button type="button" @click="updateProfile">保存</button>
        </div>
      </section>
      <p v-if="error" class="error">{{ error }}</p>
      <section class="card">
        <div class="section-title">开一桌</div>
        <div class="mode-grid">
          <button v-for="mode in [['three','斗地主'],['circle','杀上保下'],['duel','单挑'],['identity','身份局']]" :key="mode[0]" :class="{ active: selectedMode === mode[0] }" @click="selectedMode = mode[0] as 'three' | 'circle' | 'duel' | 'identity'">{{ mode[1] }}</button>
        </div>
        <select v-model="selectedPool"><option v-for="(pool, index) in data.pools" :key="pool.id" :value="index">{{ pool.name }} · {{ pool.size }} 名</option></select>
        <button class="primary full" :disabled="loading || !data.pools.length" @click="create">创建房间</button>
      </section>
      <section class="card">
        <div class="section-title">等待中的房间 · {{ data.rooms.length }}</div>
        <button v-for="item in data.rooms" :key="item.id" class="room-row" @click="joinRoom(item.id).then((result) => openRoom(result.room.id)).catch((e) => error = message(e))">
          <span><strong>{{ item.host }} 的房间</strong><small>{{ item.pool }} · {{ item.size }} / {{ item.capacity || 3 }} 人</small></span><span class="join">{{ item.size >= (item.capacity || 3) ? '已满' : '加入' }}</span>
        </button>
        <div v-if="!data.rooms.length" class="empty">暂无房间，开一桌等朋友加入吧</div>
      </section>
    </template>

    <RoomScreen
      v-else-if="view === 'room' && currentRoom && data"
      :room="currentRoom"
      :connected="connected"
      :player-id="data.player.id"
      :pools="data.pools"
      :mute="Boolean(data.player.prefs.mute)"
      :volume="Number(data.player.prefs.volume ?? 1)"
      :error="error"
      @back="backHome"
      @update="applyRoom"
      @reconnect="refreshRoom"
    />
  </main>
</template>
