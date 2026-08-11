export const BOARD_VERSION = 1 as const

export type Theme = 'light' | 'dark'
export type Tool = 'select' | 'text' | 'link' | 'pan'
export type Anchor = 'top' | 'right' | 'bottom' | 'left'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface ImageNode extends Rect {
  id: string
  type: 'image'
  assetId: string
  zIndex: number
  title: string
  crop: { x: number; y: number; width: number; height: number }
  visible: boolean
  locked: boolean
  pending?: boolean
}

export interface TextNode extends Rect {
  id: string
  type: 'text'
  text: string
  color: string
  fontSize: number
  zIndex: number
  visible: boolean
  locked: boolean
}

export type BoardNode = ImageNode | TextNode

export interface Edge {
  id: string
  from: string
  to: string
  fromAnchor: Anchor
  toAnchor: Anchor
  color: string
}

export interface Viewport {
  x: number
  y: number
  zoom: number
}

export interface BoardDocument {
  version: typeof BOARD_VERSION
  id: string
  title: string
  createdAt: string
  updatedAt: string
  nodes: BoardNode[]
  edges: Edge[]
  viewport: Viewport
}

export interface AssetRecord {
  id: string
  original: Blob
  proxy?: Blob
  thumbnail?: Blob
  width: number
  height: number
  mime: string
  name: string
  createdAt: string
}

export interface StoredBoard extends BoardDocument {
  assetIds: string[]
}

export interface CortexArchive {
  version: typeof BOARD_VERSION
  board: BoardDocument
  assets: Array<Pick<AssetRecord, 'id' | 'width' | 'height' | 'mime' | 'name' | 'createdAt'>>
}

export const createId = () => crypto.randomUUID()

export const makeBoard = (title = 'Untitled'): BoardDocument => ({
  version: BOARD_VERSION,
  id: createId(),
  title,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  nodes: [],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 }
})

export const normalizeBoard = (board: BoardDocument): BoardDocument => ({
  ...board,
  nodes: board.nodes.map((node) => node.type === 'image'
    ? { ...node, crop: node.crop ?? { x: 0, y: 0, width: 1, height: 1 }, visible: node.visible ?? true, locked: node.locked ?? false }
    : { ...node, visible: node.visible ?? true, locked: node.locked ?? false })
})
