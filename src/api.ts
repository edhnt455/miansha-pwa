import type { PickPage, Player, Pool, RoomView } from '../shared/api'

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

const tokenKey = 'miansha-web-token'
export const getToken = () => localStorage.getItem(tokenKey) || ''
export const setToken = (token: string) => localStorage.setItem(tokenKey, token)
export const clearToken = () => localStorage.removeItem(tokenKey)

// randomUUID is unavailable in some older browsers and in non-secure HTTP contexts.
function requestId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const value = Math.floor(Math.random() * 16)
    const nibble = char === 'x' ? value : (value & 0x3) | 0x8
    return nibble.toString(16)
  })
}

async function request<T>(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json')
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(`/api/${path}`, { ...init, headers })
  const body = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok) {
    if (response.status === 401) clearToken()
    throw new ApiError(body.error || `请求失败（${response.status}）`, response.status)
  }
  return body as T
}

export type HomeResponse = {
  player: Player
  rooms: Array<{ id: string; pool: string; host: string; size: number; capacity: number; circle?: boolean; customPick: boolean; pairRule?: string }>
  pools: Pool[]
  soloPool?: Pool
  recent: string
  supportsCircle?: boolean
}

export function login(code: string) {
  return request<{ token: string }>('session/web', { method: 'POST', body: JSON.stringify({ code }) })
}
export const home = () => request<HomeResponse>('me/home')
export const profile = () => request<{ player: Player; history: unknown[] }>('me/profile')
export const saveProfile = (data: { name: string; avatar: number; mute: boolean; volume: number }) =>
  request<Player>('me', { method: 'PUT', body: JSON.stringify(data) })
export const createRoom = (value: Record<string, unknown>, pool: number) =>
  request<{ room: RoomView }>('rooms', { method: 'POST', body: JSON.stringify({ action: 'create', request: requestId(), value: { ...value, pool } }) })
export const joinRoom = (id: string) =>
  request<{ room: RoomView }>(`rooms/${encodeURIComponent(id)}/join`, { method: 'POST', body: JSON.stringify({ request: requestId() }) })
export const room = (id: string) => request<RoomView>(`rooms/${encodeURIComponent(id)}`)
export const heroes = (query = '') => request<{ rows: Array<{ id: number; name: string; faction: string; pack: string; thumb: string }>; total: number }>(`heroes?q=${encodeURIComponent(query)}`)

export function roomAction(
  id: string,
  body: { version: number; game: string; round: number; action: string; value?: unknown },
) {
  return request<{ room: RoomView | null }>(`rooms/${encodeURIComponent(id)}/actions`, {
    method: 'POST',
    body: JSON.stringify({ request: requestId(), ...body }),
  })
}

export function roomHeroes(id: string, game: string, q: string, page: number) {
  const params = new URLSearchParams({ game, q, page: String(page) })
  return request<PickPage>(`rooms/${encodeURIComponent(id)}/heroes?${params}`)
}

export const roomActive = (id: string) =>
  request<{ ok: boolean }>(`rooms/${encodeURIComponent(id)}/active`, { method: 'POST', body: '{}' })
