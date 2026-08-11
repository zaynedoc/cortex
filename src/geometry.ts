import type { Anchor, BoardNode, Edge, Rect, Viewport } from './types'

export interface Point { x: number; y: number }

export const containsPoint = (rect: Rect, point: Point) =>
  point.x >= rect.x && point.y >= rect.y && point.x <= rect.x + rect.width && point.y <= rect.y + rect.height

export const anchorPoint = (node: BoardNode, anchor: Anchor): Point => {
  if (anchor === 'top') return { x: node.x + node.width / 2, y: node.y }
  if (anchor === 'right') return { x: node.x + node.width, y: node.y + node.height / 2 }
  if (anchor === 'bottom') return { x: node.x + node.width / 2, y: node.y + node.height }
  return { x: node.x, y: node.y + node.height / 2 }
}

export const nearestAnchor = (node: BoardNode, point: Point): Anchor => {
  const anchors: Anchor[] = ['top', 'right', 'bottom', 'left']
  return anchors.reduce((closest, anchor) => {
    const a = anchorPoint(node, anchor)
    const b = anchorPoint(node, closest)
    return Math.hypot(a.x - point.x, a.y - point.y) < Math.hypot(b.x - point.x, b.y - point.y) ? anchor : closest
  }, 'top' as Anchor)
}

export const edgePoints = (edge: Edge, nodes: BoardNode[]) => {
  const from = nodes.find((node) => node.id === edge.from)
  const to = nodes.find((node) => node.id === edge.to)
  return from && to ? { from: anchorPoint(from, edge.fromAnchor), to: anchorPoint(to, edge.toAnchor) } : null
}

export const screenToWorld = (point: Point, viewport: Viewport): Point => ({
  x: (point.x - viewport.x) / viewport.zoom,
  y: (point.y - viewport.y) / viewport.zoom
})

export const worldToScreen = (point: Point, viewport: Viewport): Point => ({
  x: point.x * viewport.zoom + viewport.x,
  y: point.y * viewport.zoom + viewport.y
})

export const clampZoom = (zoom: number) => Math.min(3, Math.max(0.15, zoom))

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
export const handlesFor = (rect: Rect): Record<Handle, Point> => ({ nw: { x: rect.x, y: rect.y }, n: { x: rect.x + rect.width / 2, y: rect.y }, ne: { x: rect.x + rect.width, y: rect.y }, e: { x: rect.x + rect.width, y: rect.y + rect.height / 2 }, se: { x: rect.x + rect.width, y: rect.y + rect.height }, s: { x: rect.x + rect.width / 2, y: rect.y + rect.height }, sw: { x: rect.x, y: rect.y + rect.height }, w: { x: rect.x, y: rect.y + rect.height / 2 } })
export const hitHandle = (rect: Rect, point: Point, zoom: number): Handle | null => Object.entries(handlesFor(rect)).find(([, value]) => Math.hypot(value.x - point.x, value.y - point.y) <= 10 / zoom)?.[0] as Handle | undefined ?? null
export const resizeFromHandle = (rect: Rect, handle: Handle, dx: number, dy: number, min = 48): Rect => {
  let { x, y, width, height } = rect
  if (handle.includes('w')) { x += dx; width -= dx }
  if (handle.includes('e')) width += dx
  if (handle.includes('n')) { y += dy; height -= dy }
  if (handle.includes('s')) height += dy
  if (width < min) { if (handle.includes('w')) x -= min - width; width = min }
  if (height < min) { if (handle.includes('n')) y -= min - height; height = min }
  return { x, y, width, height }
}
export const resizeWithAspect = (rect: Rect, handle: Handle, dx: number, dy: number, min = 48): Rect => {
  const ratio = rect.width / rect.height
  const horizontal = handle.includes('w') || handle.includes('e')
  const vertical = handle.includes('n') || handle.includes('s')
  const widthDelta = handle.includes('w') ? -dx : dx
  const heightDelta = handle.includes('n') ? -dy : dy
  const minimumWidth = Math.max(min, min * ratio)
  let width: number
  if (horizontal && !vertical) width = rect.width + widthDelta
  else if (!horizontal && vertical) width = (rect.height + heightDelta) * ratio
  else width = Math.abs(widthDelta / rect.width) >= Math.abs(heightDelta / rect.height) ? rect.width + widthDelta : (rect.height + heightDelta) * ratio
  width = Math.max(minimumWidth, width)
  const height = width / ratio
  const x = handle.includes('w') ? rect.x + rect.width - width : vertical && !horizontal ? rect.x + (rect.width - width) / 2 : rect.x
  const y = handle.includes('n') ? rect.y + rect.height - height : horizontal && !vertical ? rect.y + (rect.height - height) / 2 : rect.y
  return { x, y, width, height }
}
export const cropFromHandle = (rect: Rect, crop: { x: number; y: number; width: number; height: number }, handle: Handle, dx: number, dy: number) => {
  const next = resizeFromHandle(rect, handle, dx, dy, 24)
  const left = (next.x - rect.x) / rect.width
  const right = (next.x + next.width - (rect.x + rect.width)) / rect.width
  const top = (next.y - rect.y) / rect.height
  const bottom = (next.y + next.height - (rect.y + rect.height)) / rect.height
  const x = Math.max(0, crop.x + crop.width * left)
  const y = Math.max(0, crop.y + crop.height * top)
  const width = Math.min(1 - x, Math.max(.03, crop.width * (1 + right - left)))
  const height = Math.min(1 - y, Math.max(.03, crop.height * (1 + bottom - top)))
  return { ...next, crop: { x, y, width, height } }
}
