import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { BOARD_VERSION } from './types'
import type { AssetRecord, BoardDocument, CortexArchive } from './types'

export async function exportArchive(board: BoardDocument, assets: AssetRecord[]) {
  const manifest: CortexArchive = {
    version: BOARD_VERSION,
    board,
    assets: assets.map(({ original: _original, proxy: _proxy, thumbnail: _thumbnail, ...asset }) => asset)
  }
  const files: Record<string, Uint8Array> = {
    'manifest.json': strToU8(JSON.stringify(manifest, null, 2))
  }
  for (const asset of assets) files[`assets/${asset.id}`] = new Uint8Array(await asset.original.arrayBuffer())
  return new Blob([zipSync(files, { level: 6 })], { type: 'application/zip' })
}

export async function importArchive(file: File): Promise<{ board: BoardDocument; assets: AssetRecord[] }> {
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()))
  const manifestBytes = files['manifest.json']
  if (!manifestBytes) throw new Error('This archive has no Cortex manifest.')
  const manifest = JSON.parse(strFromU8(manifestBytes)) as CortexArchive
  if (manifest.version !== BOARD_VERSION || !manifest.board?.nodes || !manifest.board?.edges) throw new Error('This Cortex archive uses an unsupported version.')
  const assets = manifest.assets.map((meta) => {
    const bytes = files[`assets/${meta.id}`]
    if (!bytes) throw new Error(`Asset ${meta.name} is missing.`)
    return { ...meta, original: new Blob([bytes], { type: meta.mime }) }
  })
  return { board: manifest.board, assets }
}

export const download = (blob: Blob, name: string) => {
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(blob)
  anchor.download = name
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000)
}

export const asPng = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('PNG export failed.')), 'image/png')
})
