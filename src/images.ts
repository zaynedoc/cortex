import { createId } from './types'
import type { AssetRecord } from './types'

type PreviewResult = { proxy?: Blob; thumbnail?: Blob; width: number; height: number }
const worker = new Worker(new URL('./image-worker.ts', import.meta.url), { type: 'module' })
const pending = new Map<string, { resolve: (value: PreviewResult) => void; reject: (reason: Error) => void }>()
worker.onmessage = (event: MessageEvent<{ id: string; result?: PreviewResult; error?: string }>) => {
  const job = pending.get(event.data.id)
  if (!job) return
  pending.delete(event.data.id)
  if (event.data.error || !event.data.result) job.reject(new Error(event.data.error ?? 'Image processing failed.'))
  else job.resolve(event.data.result)
}

export const createPendingAsset = (file: File): AssetRecord => {
  if (!file.type.startsWith('image/')) throw new Error('Cortex accepts image files only.')
  return { id: createId(), original: file, width: 0, height: 0, mime: file.type, name: file.name || 'Pasted image', createdAt: new Date().toISOString() }
}

export function optimizeAsset(file: File) {
  const id = createId()
  return new Promise<PreviewResult>((resolve, reject) => { pending.set(id, { resolve, reject }); worker.postMessage({ id, file }) })
}
