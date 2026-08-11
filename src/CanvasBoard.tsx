import { useEffect, useMemo, useRef, useState } from 'react'
import { extend } from '@pixi/react'
import { Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js'
import { anchorPoint, containsPoint, cropFromHandle, edgePoints, handlesFor, hitHandle, nearestAnchor, resizeFromHandle, resizeWithAspect, screenToWorld, worldToScreen } from './geometry'
import { db } from './db'
import { createId } from './types'
import { makeTextNode, useCortex } from './store'
import type { Handle, Point } from './geometry'
import type { ImageNode } from './types'

extend({ Container, Graphics, Sprite, Text })

interface Props { onImages: (files: File[], point: Point) => void }
type Drag = { kind: 'move' | 'resize' | 'crop' | 'pan'; id?: string; handle?: Handle; preserveAspect?: boolean; start: Point; origin?: { x: number; y: number; width: number; height: number; viewportX: number; viewportY: number; crop?: ImageNode['crop'] } }

const colors = { light: { ink: 0x19243a, muted: 0x72809a, line: 0x4f7dff, selection: 0x2f6bff }, dark: { ink: 0xeaf0ff, muted: 0x9eabc3, line: 0x84a7ff, selection: 0x93b4ff } }

export function CanvasBoard({ onImages }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const appRef = useRef<Application | null>(null)
  const textureCache = useRef(new Map<string, Texture>())
  const urls = useRef<string[]>([])
  const drag = useRef<Drag | null>(null)
  const linkStart = useRef<string | null>(null)
  const spaceDown = useRef(false)
  const ignoreTextBlur = useRef(false)
  const newTextId = useRef<string | null>(null)
  const [assetTick, setAssetTick] = useState(0)
  const [draft, setDraft] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const state = useCortex()
  const { board, selected, tool, theme, editingTextId } = state
  const palette = colors[theme]

  const nodes = useMemo(() => [...board.nodes].sort((a, b) => a.zIndex - b.zIndex), [board.nodes])

  useEffect(() => {
    const host = root.current
    if (!host) return
    let destroyed = false
    let initialized = false
    const app = new Application()
    void app.init({ resizeTo: host, antialias: true, backgroundAlpha: 0, autoDensity: true, resolution: Math.min(window.devicePixelRatio, 2) }).then(() => {
      initialized = true
      if (destroyed) { app.destroy(true); return }
      host.appendChild(app.canvas)
      appRef.current = app
      app.canvas.classList.add('pixi-canvas')
      setAssetTick((value) => value + 1)
    }).catch((error: unknown) => {
      if (!destroyed) console.error('Cortex could not start its canvas.', error)
    })
    return () => {
      destroyed = true
      if (appRef.current === app) appRef.current = null
      textureCache.current.forEach((texture) => texture.destroy(true))
      urls.current.forEach((url) => URL.revokeObjectURL(url))
      if (initialized) app.destroy(true)
    }
  }, [])

  useEffect(() => {
    let live = true
    const load = async () => {
      const images = nodes.filter((node): node is ImageNode => node.type === 'image')
      const bounds = root.current?.getBoundingClientRect()
      const left = -board.viewport.x / board.viewport.zoom - 240
      const top = -board.viewport.y / board.viewport.zoom - 240
      const right = left + (bounds?.width ?? 0) / board.viewport.zoom + 480
      const bottom = top + (bounds?.height ?? 0) / board.viewport.zoom + 480
      const visible = images.filter((node) => node.x < right && node.x + node.width > left && node.y < bottom && node.y + node.height > top)
      const textureKey = (node: ImageNode) => `${node.assetId}:${node.pending ? 'source' : board.viewport.zoom > 1.75 ? 'original' : 'proxy'}`
      const visibleAssets = new Set(visible.map(textureKey))
      await Promise.all(visible.map(async (node) => {
        const key = textureKey(node)
        if (textureCache.current.has(key)) return
        const asset = await db.asset(node.assetId)
        if (!asset || !live) return
        while (textureCache.current.size >= 48) {
          const stale = [...textureCache.current.keys()].find((assetId) => !visibleAssets.has(assetId)) ?? textureCache.current.keys().next().value as string
          const oldTexture = textureCache.current.get(stale)
          oldTexture?.destroy(true)
          textureCache.current.delete(stale)
        }
        const bitmap = await createImageBitmap(node.pending || board.viewport.zoom > 1.75 ? asset.original : (asset.proxy ?? asset.original))
        if (!live) { bitmap.close(); return }
        const texture = Texture.from(bitmap)
        textureCache.current.set(key, texture)
      }))
      if (live) setAssetTick((value) => value + 1)
    }
    void load()
    return () => { live = false }
  }, [nodes, board.viewport])

  useEffect(() => {
    const app = appRef.current
    if (!app) return
    app.stage.removeChildren().forEach((child) => child.destroy({ children: true }))
    const scene = new Container()
    scene.x = board.viewport.x
    scene.y = board.viewport.y
    scene.scale.set(board.viewport.zoom)
    app.stage.addChild(scene)

    for (const edge of board.edges) {
      const points = edgePoints(edge, nodes)
      if (!points) continue
      const line = new Graphics().moveTo(points.from.x, points.from.y).lineTo(points.to.x, points.to.y).stroke({ width: 2 / board.viewport.zoom, color: Number(edge.color.replace('#', '0x')) || palette.line, alpha: 0.88 })
      scene.addChild(line)
      const angle = Math.atan2(points.to.y - points.from.y, points.to.x - points.from.x)
      const head = new Graphics().poly([0, 0, -9, -5, -9, 5]).fill({ color: Number(edge.color.replace('#', '0x')) || palette.line })
      head.position.set(points.to.x, points.to.y)
      head.rotation = angle
      head.scale.set(1 / board.viewport.zoom)
      scene.addChild(head)
    }

    const canvasBounds = root.current?.getBoundingClientRect()
    const left = -board.viewport.x / board.viewport.zoom - 160
    const top = -board.viewport.y / board.viewport.zoom - 160
    const right = left + (canvasBounds?.width ?? 0) / board.viewport.zoom + 320
    const bottom = top + (canvasBounds?.height ?? 0) / board.viewport.zoom + 320
    for (const node of nodes) {
      if (!node.visible || node.x > right || node.x + node.width < left || node.y > bottom || node.y + node.height < top) continue
      if (node.type === 'image') {
        const texture = textureCache.current.get(`${node.assetId}:${node.pending ? 'source' : board.viewport.zoom > 1.75 ? 'original' : 'proxy'}`)
        if (texture) {
          const crop = node.crop
          const image = new Container()
          const sprite = new Sprite(texture)
          sprite.width = node.width / crop.width
          sprite.height = node.height / crop.height
          sprite.position.set(node.x - crop.x * sprite.width, node.y - crop.y * sprite.height)
          const mask = new Graphics().rect(node.x, node.y, node.width, node.height).fill({ color: 0xffffff })
          sprite.mask = mask
          image.addChild(sprite, mask)
          scene.addChild(image)
        } else {
          scene.addChild(new Graphics().rect(node.x, node.y, node.width, node.height).fill({ color: theme === 'light' ? 0xe4e9f2 : 0x273149 }))
        }
        scene.addChild(new Graphics().rect(node.x, node.y, node.width, node.height).stroke({ width: 1 / board.viewport.zoom, color: theme === 'light' ? 0xc6d0e1 : 0x46536b }))
      } else {
        const label = new Text({ text: node.text, style: { fill: palette.ink, fontFamily: 'Inter, sans-serif', fontSize: node.fontSize, wordWrap: true, wordWrapWidth: node.width, breakWords: true } })
        label.position.set(node.x, node.y)
        scene.addChild(label)
      }
      if (selected.includes(node.id) && editingTextId !== node.id) {
        const selection = new Graphics().rect(node.x - 4, node.y - 4, node.width + 8, node.height + 8).stroke({ width: 2 / board.viewport.zoom, color: palette.selection })
        scene.addChild(selection)
        for (const { x, y } of Object.values(handlesFor(node))) scene.addChild(new Graphics().rect(x - 4 / board.viewport.zoom, y - 4 / board.viewport.zoom, 8 / board.viewport.zoom, 8 / board.viewport.zoom).fill({ color: palette.selection }))
      }
    }
  }, [assetTick, board.edges, board.viewport, editingTextId, nodes, palette.line, palette.selection, palette.ink, selected, theme])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (target.closest('textarea, input')) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? state.redo() : state.undo(); return }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'y') { event.preventDefault(); state.redo(); return }
      if (event.key === 'Enter' && selected.length === 1) { const node = board.nodes.find((item) => item.id === selected[0]); if (node?.type === 'text') { newTextId.current = null; state.setEditingTextId(node.id) } }
      if (event.code === 'Space') spaceDown.current = true
      if (event.key === 'Delete' || event.key === 'Backspace') { state.removeSelected(); return }
      if (event.key.toLowerCase() === 'v') state.setTool('select')
      if (event.key.toLowerCase() === 't') state.setTool('text')
      if (event.key.toLowerCase() === 'l') state.setTool('link')
    }
    const keyup = (event: KeyboardEvent) => { if (event.code === 'Space') spaceDown.current = false }
    window.addEventListener('keydown', handler); window.addEventListener('keyup', keyup)
    return () => { window.removeEventListener('keydown', handler); window.removeEventListener('keyup', keyup) }
  }, [state])

  useEffect(() => {
    if (!editingTextId) return
    const node = board.nodes.find((item) => item.id === editingTextId)
    if (node?.type === 'text') { setDraft(node.text); requestAnimationFrame(() => textareaRef.current?.focus()) }
  }, [editingTextId, board.nodes])

  const local = (event: React.PointerEvent | React.WheelEvent | React.DragEvent): Point => {
    const rect = root.current!.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }
  const hit = (point: Point) => [...nodes].reverse().find((node) => node.visible && containsPoint(node, point))

  const pointerDown = (event: React.PointerEvent) => {
    const screen = local(event)
    const world = screenToWorld(screen, board.viewport)
    const node = hit(world)
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    if (event.button === 1 || tool === 'pan' || spaceDown.current || event.shiftKey && !node) {
      state.beginTransaction()
      drag.current = { kind: 'pan', start: screen, origin: { x: 0, y: 0, width: 0, height: 0, viewportX: board.viewport.x, viewportY: board.viewport.y } }
      return
    }
    if (tool === 'text') {
      const created = makeTextNode(world.x, world.y)
      state.addNode(created)
      state.setSelected([created.id])
      newTextId.current = created.id
      state.setEditingTextId(created.id)
      state.setTool('select')
      return
    }
    if (tool === 'link') {
      linkStart.current = node?.id ?? null
      return
    }
    const selectedNode = selected.length === 1 ? nodes.find((item) => item.id === selected[0]) : undefined
    const handle = selectedNode && editingTextId !== selectedNode.id ? hitHandle(selectedNode, world, board.viewport.zoom) : null
    if (handle && selectedNode && !selectedNode.locked) { state.beginTransaction(); drag.current = { kind: selectedNode.type === 'image' && event.shiftKey ? 'crop' : 'resize', preserveAspect: selectedNode.type === 'image', id: selectedNode.id, handle, start: world, origin: { x: selectedNode.x, y: selectedNode.y, width: selectedNode.width, height: selectedNode.height, viewportX: 0, viewportY: 0, crop: selectedNode.type === 'image' ? selectedNode.crop : undefined } }; return }
    if (!node) { state.setSelected([]); return }
    if (event.detail === 2 && node.type === 'text') { newTextId.current = null; state.setEditingTextId(node.id); return }
    state.setSelected(event.shiftKey ? [...new Set([...selected, node.id])] : [node.id])
    if (node.locked) return
    state.beginTransaction()
    drag.current = { kind: 'move', id: node.id, start: world, origin: { x: node.x, y: node.y, width: node.width, height: node.height, viewportX: 0, viewportY: 0, crop: node.type === 'image' ? node.crop : undefined } }
  }

  const pointerMove = (event: React.PointerEvent) => {
    const active = drag.current
    if (!active?.origin) return
    const screen = local(event)
    if (active.kind === 'pan') {
      state.setViewport({ ...board.viewport, x: active.origin.viewportX + screen.x - active.start.x, y: active.origin.viewportY + screen.y - active.start.y })
      return
    }
    const point = screenToWorld(screen, board.viewport)
    if (active.kind === 'move' && active.id) state.updateNodeTransient(active.id, { x: active.origin.x + point.x - active.start.x, y: active.origin.y + point.y - active.start.y })
    if (active.kind === 'resize' && active.id && active.handle) state.updateNodeTransient(active.id, active.preserveAspect && !event.ctrlKey && !event.metaKey ? resizeWithAspect(active.origin, active.handle, point.x - active.start.x, point.y - active.start.y, 48) : resizeFromHandle(active.origin, active.handle, point.x - active.start.x, point.y - active.start.y, 48))
    if (active.kind === 'crop' && active.id && active.handle && active.origin.crop) state.updateNodeTransient(active.id, cropFromHandle(active.origin, active.origin.crop, active.handle, point.x - active.start.x, point.y - active.start.y))
  }

  const pointerUp = (event: React.PointerEvent) => {
    const world = screenToWorld(local(event), board.viewport)
    if (tool === 'link' && linkStart.current) {
      const end = hit(world)
      const start = nodes.find((node) => node.id === linkStart.current)
      if (end && start && end.id !== start.id) state.addEdge({ id: createId(), from: start.id, to: end.id, fromAnchor: nearestAnchor(start, world), toAnchor: nearestAnchor(end, anchorPoint(start, nearestAnchor(start, world))), color: '#4f7dff' })
    }
    linkStart.current = null
    state.commitTransaction()
    drag.current = null
  }

  const wheel = (event: React.WheelEvent) => {
    event.preventDefault()
    const screen = local(event)
    const before = screenToWorld(screen, board.viewport)
    const zoom = Math.min(3, Math.max(.15, board.viewport.zoom * Math.exp(-event.deltaY * .0015)))
    state.setViewport({ zoom, x: screen.x - before.x * zoom, y: screen.y - before.y * zoom })
  }

  const editingCandidate = editingTextId ? board.nodes.find((node) => node.id === editingTextId) : null
  const textNode = editingCandidate?.type === 'text' ? editingCandidate : null
  const editorPoint = textNode ? worldToScreen(textNode, board.viewport) : null
  const cancelText = () => {
    ignoreTextBlur.current = true
    if (textNode && newTextId.current === textNode.id && !draft) state.removeSelected()
    newTextId.current = null
    state.setEditingTextId(null)
  }
  const commitText = () => { if (textNode) state.updateNode(textNode.id, { text: draft }); newTextId.current = null; state.setEditingTextId(null) }

  return <div ref={root} className={`canvas-host tool-${tool}`} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onWheel={wheel} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const files = [...event.dataTransfer.files]; onImages(files, screenToWorld(local(event), board.viewport)) }}>
    {textNode && editorPoint && <textarea ref={textareaRef} className="node-editor" style={{ left: editorPoint.x, top: editorPoint.y, width: textNode.width * board.viewport.zoom, height: Math.max(textNode.height, textNode.fontSize * 1.5) * board.viewport.zoom, fontSize: textNode.fontSize * board.viewport.zoom, color: theme === 'dark' ? '#eaf0ff' : '#19243a' }} value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={() => { if (ignoreTextBlur.current) { ignoreTextBlur.current = false; return }; commitText() }} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); cancelText() }; if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') commitText() }} />}
  </div>
}
