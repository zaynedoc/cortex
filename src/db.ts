import { openDB } from 'idb'
import type { AssetRecord, StoredBoard, Theme } from './types'

interface CortexDB {
  boards: { key: string; value: StoredBoard }
  assets: { key: string; value: AssetRecord }
  settings: { key: string; value: Theme }
}

const dbPromise = openDB<CortexDB>('cortex', 1, {
  upgrade(db) {
    db.createObjectStore('boards', { keyPath: 'id' })
    db.createObjectStore('assets', { keyPath: 'id' })
    db.createObjectStore('settings')
  }
})

export const db = {
  async boards() { return (await dbPromise).getAll('boards') },
  async board(id: string) { return (await dbPromise).get('boards', id) },
  async saveBoard(board: StoredBoard) { return (await dbPromise).put('boards', board) },
  async removeBoard(id: string) { return (await dbPromise).delete('boards', id) },
  async asset(id: string) { return (await dbPromise).get('assets', id) },
  async saveAsset(asset: AssetRecord) { return (await dbPromise).put('assets', asset) },
  async removeAsset(id: string) { return (await dbPromise).delete('assets', id) },
  async theme() { return (await dbPromise).get('settings', 'theme') },
  async saveTheme(theme: Theme) { return (await dbPromise).put('settings', theme, 'theme') }
}

export async function requestPersistentStorage() {
  if (!navigator.storage?.persist) return false
  return navigator.storage.persist()
}
