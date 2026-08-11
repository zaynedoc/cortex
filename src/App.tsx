import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { asPng, download, exportArchive, importArchive } from './archive'
import { db, requestPersistentStorage } from './db'
import { createPendingAsset, optimizeAsset } from './images'
import { createId, makeBoard, normalizeBoard } from './types'
import { useCortex } from './store'
import { CanvasBoard } from './CanvasBoard'
import type { Point } from './geometry'
import type { AssetRecord, BoardDocument, StoredBoard, Tool } from './types'

const toolItems: Array<{ id: Tool; icon: string; label: string; key: string }> = [
  { id: 'select', icon: '↖', label: 'Select', key: 'V' },
  { id: 'text', icon: 'T', label: 'Text', key: 'T' },
  { id: 'link', icon: '⌁', label: 'Link', key: 'L' },
  { id: 'pan', icon: '✥', label: 'Pan', key: 'H' }
]

const assetIds = (board: BoardDocument) => board.nodes.flatMap((node) => node.type === 'image' ? [node.assetId] : [])
const safeName = (name: string) => name.trim().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'cortex-board'

export default function App() {
  const state = useCortex()
  const [boards, setBoards] = useState<StoredBoard[]>([])
  const [library, setLibrary] = useState(false)
  const [message, setMessage] = useState('Ready')
  const [loading, setLoading] = useState(true)
  const [layersOpen, setLayersOpen] = useState(false)
  const importRef = useRef<HTMLInputElement>(null)
  const canvasShell = useRef<HTMLDivElement>(null)

  const refreshBoards = async () => setBoards((await db.boards()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))

  useEffect(() => {
    let live = true
    void (async () => {
      const [savedBoards, savedTheme] = await Promise.all([db.boards(), db.theme()])
      if (!live) return
      if (savedTheme) state.setTheme(savedTheme)
      const newest = savedBoards.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
      if (newest) state.setBoard(normalizeBoard(newest))
      setBoards(savedBoards)
      setLoading(false)
      void requestPersistentStorage()
    })()
    return () => { live = false }
  // Deliberately run once. The store is a stable singleton.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = state.theme
    void db.saveTheme(state.theme)
  }, [state.theme])

  useEffect(() => {
    if (loading) return
    const timer = window.setTimeout(() => {
      const stored: StoredBoard = { ...state.board, assetIds: assetIds(state.board) }
      void db.saveBoard(stored).then(() => { setMessage('Saved'); void refreshBoards() }).catch(() => setMessage('Storage full'))
    }, 450)
    return () => window.clearTimeout(timer)
  }, [loading, state.board])

  const addImages = async (files: File[], point: Point) => {
    const images = files.filter((file) => file.type.startsWith('image/'))
    if (!images.length) return
    setMessage('Preparing')
    try {
      let x = point.x
      const created: string[] = []
      for (const file of images) {
        const asset = createPendingAsset(file)
        await db.saveAsset(asset)
        const id = createId()
        const width = 320
        state.addNode({ id, type: 'image', assetId: asset.id, title: asset.name, x, y: point.y, width, height: 240, zIndex: Date.now() + created.length, crop: { x: 0, y: 0, width: 1, height: 1 }, visible: true, locked: false, pending: true })
        created.push(id)
        x += width + 28
        void optimizeAsset(file).then(async (result) => {
          await db.saveAsset({ ...asset, ...result })
          const current = useCortex.getState().board.nodes.find((node) => node.id === id)
          if (current?.type === 'image' && current.pending) useCortex.getState().updateNodeTransient(id, { height: Math.max(72, Math.round(width * result.height / result.width)), pending: false })
        }).catch(() => { void 0 })
      }
      state.setSelected(created)
      setMessage('Added')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Image failed') }
  }

  const paste = (event: React.ClipboardEvent) => {
    const files = [...event.clipboardData.files]
    if (!files.length) return
    event.preventDefault()
    const rect = canvasShell.current?.getBoundingClientRect()
    addImages(files, { x: rect ? (rect.width / 2 - state.board.viewport.x) / state.board.viewport.zoom : 80, y: rect ? (rect.height / 2 - state.board.viewport.y) / state.board.viewport.zoom : 80 })
  }

  const createBoard = () => {
    state.setBoard(makeBoard('Untitled'))
    setLibrary(false)
    setMessage('New')
  }

  const openBoard = (board: StoredBoard) => { state.setBoard(normalizeBoard(board)); setLibrary(false); setMessage('Opened') }

  const duplicate = () => {
    const copy = structuredClone(state.board)
    copy.id = createId()
    copy.title = `${copy.title} copy`
    copy.createdAt = new Date().toISOString()
    copy.updatedAt = copy.createdAt
    state.setBoard(copy)
    setMessage('Copied')
  }

  const removeBoard = async (id: string) => {
    await db.removeBoard(id)
    await refreshBoards()
    if (id === state.board.id) createBoard()
  }

  const exportCortex = async () => {
    setMessage('Packing')
    try {
      const assets = (await Promise.all(assetIds(state.board).map((id) => db.asset(id)))).filter((asset): asset is AssetRecord => Boolean(asset))
      download(await exportArchive(state.board, assets), `${safeName(state.board.title)}.cortex`)
      setMessage('Exported')
    } catch { setMessage('Export failed') }
  }

  const exportPng = async () => {
    const canvas = canvasShell.current?.querySelector('canvas')
    if (!canvas) return
    try { download(await asPng(canvas), `${safeName(state.board.title)}.png`); setMessage('PNG ready') } catch { setMessage('PNG failed') }
  }

  const chooseImport = () => importRef.current?.click()
  const readImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setMessage('Importing')
    try {
      const { board, assets } = await importArchive(file)
      const remap = new Map<string, string>()
      for (const asset of assets) {
        const id = createId()
        remap.set(asset.id, id)
        await db.saveAsset({ ...asset, id })
      }
      const restored = normalizeBoard({ ...board, id: createId(), title: `${board.title} import`, nodes: board.nodes.map((node) => node.type === 'image' ? { ...node, assetId: remap.get(node.assetId) ?? node.assetId } : node), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
      state.setBoard(restored)
      setMessage('Imported')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Import failed') }
  }

  const selectedNode = state.selected.length === 1 ? state.board.nodes.find((node) => node.id === state.selected[0]) : undefined
  const setZoom = (change: number) => state.setViewport({ ...state.board.viewport, zoom: Math.max(0.15, Math.min(3, state.board.viewport.zoom + change)) })

  if (loading) return <main className="boot">Cortex</main>

  const dotSize = Math.max(8, 32 * state.board.viewport.zoom)
  const canvasStyle = { '--dot-size': `${dotSize}px`, '--dot-x': `${state.board.viewport.x}px`, '--dot-y': `${state.board.viewport.y}px` } as CSSProperties
  const layerNodes = [...state.board.nodes].sort((a, b) => b.zIndex - a.zIndex)

  return <main className="app-shell" style={canvasStyle} onPaste={paste}>
    <header className="topbar glass-panel">
      <button className="wordmark" onClick={() => setLibrary((open) => !open)} aria-label="Open boards">Cortex<span>.</span></button>
      <input className="board-title" value={state.board.title} aria-label="Board title" onChange={(event) => state.setBoard({ ...state.board, title: event.target.value, updatedAt: new Date().toISOString() })} />
      <div className="top-actions">
        <button className="text-btn" onClick={chooseImport}>Import</button>
        <button className="text-btn" onClick={exportCortex}>Export</button>
        <button className="icon-btn" onClick={exportPng} title="PNG export" aria-label="PNG export">⇩</button>
        <button className="icon-btn" onClick={() => state.setTheme(state.theme === 'light' ? 'dark' : 'light')} title="Theme" aria-label="Theme">{state.theme === 'light' ? '◐' : '◑'}</button>
      </div>
    </header>

    <aside className="toolbar glass-panel" aria-label="Tools">
      {toolItems.map((item) => <button key={item.id} className={`tool-btn ${state.tool === item.id ? 'is-active' : ''}`} onClick={() => state.setTool(item.id)} title={`${item.label} (${item.key})`} aria-label={item.label}><span>{item.icon}</span><small>{item.label}</small></button>)}
      <span className="tool-rule" />
      <button className="tool-btn" onClick={state.undo} title="Undo" aria-label="Undo"><span>↶</span><small>Undo</small></button>
      <button className="tool-btn" onClick={state.redo} title="Redo" aria-label="Redo"><span>↷</span><small>Redo</small></button>
      <button className={`tool-btn ${layersOpen ? 'is-active' : ''}`} onClick={() => setLayersOpen((open) => !open)} title="Layers" aria-label="Layers"><span>☷</span><small>Layers</small></button>
    </aside>

    <section ref={canvasShell} className="canvas-shell">
      <CanvasBoard onImages={addImages} />
    </section>

    {!layersOpen && <aside className={`inspector glass-panel ${selectedNode ? 'is-open' : ''}`} aria-label="Selection">
      {selectedNode ? <>
        <p className="eyebrow">{selectedNode.type}</p>
        <strong>{selectedNode.type === 'image' ? selectedNode.title : 'Text'}</strong>
        <div className="inspector-grid"><label>W<input type="number" value={Math.round(selectedNode.width)} onChange={(event) => state.updateNode(selectedNode.id, { width: Math.max(80, Number(event.target.value)) })} /></label><label>H<input type="number" value={Math.round(selectedNode.height)} onChange={(event) => state.updateNode(selectedNode.id, { height: Math.max(48, Number(event.target.value)) })} /></label></div>
        {selectedNode.type === 'text' && <label className="wide-field">Size<input type="number" value={selectedNode.fontSize} onChange={(event) => state.updateNode(selectedNode.id, { fontSize: Math.max(12, Number(event.target.value)) })} /></label>}
        <button className="inspector-action danger" onClick={state.removeSelected}>Delete</button>
      </> : <><p className="eyebrow">Board</p><strong>Ready</strong><p className="inspector-copy">Select an item for details.</p></>}
    </aside>}

    <div className="zoom glass-panel"><button onClick={() => setZoom(-0.1)} aria-label="Zoom out">−</button><span>{Math.round(state.board.viewport.zoom * 100)}%</span><button onClick={() => setZoom(0.1)} aria-label="Zoom in">+</button></div>
    <div className="status"><span className="status-dot" />{message}</div>

    <aside className={`layers-panel glass-panel ${layersOpen ? 'is-open' : ''}`} aria-label="Layers"><div className="layers-head"><strong>Layers</strong><button className="icon-btn" onClick={() => setLayersOpen(false)} aria-label="Close layers">×</button></div><div className="layers-list">{layerNodes.map((node) => <div className={`layer-row ${state.selected.includes(node.id) ? 'is-selected' : ''}`} key={node.id} draggable onDragStart={(event) => event.dataTransfer.setData('text/plain', node.id)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); state.reorderNode(event.dataTransfer.getData('text/plain'), node.id) }}><span className="layer-type">{node.type === 'image' ? '▧' : 'T'}</span><input className="layer-name" aria-label="Layer name" value={node.type === 'text' ? node.text : node.title} onFocus={() => state.setSelected([node.id])} onChange={(event) => state.updateNode(node.id, node.type === 'text' ? { text: event.target.value } : { title: event.target.value })} /><button onClick={() => state.setNodeFlags(node.id, { visible: !node.visible })} aria-label={node.visible ? 'Hide' : 'Show'}>{node.visible ? '◉' : '○'}</button><button onClick={() => state.setNodeFlags(node.id, { locked: !node.locked })} aria-label={node.locked ? 'Unlock' : 'Lock'}>{node.locked ? '●' : '◌'}</button><button onClick={() => state.reorderNode(node.id, layerNodes[Math.max(0, layerNodes.indexOf(node) - 1)]?.id ?? node.id)} aria-label="Move up">↑</button><button onClick={() => state.reorderNode(node.id, layerNodes[Math.min(layerNodes.length - 1, layerNodes.indexOf(node) + 1)]?.id ?? node.id)} aria-label="Move down">↓</button><button onClick={() => { if (!node.locked) { state.setSelected([node.id]); state.removeSelected() } }} disabled={node.locked} aria-label="Delete layer">×</button></div>)}</div></aside>

    {library && <div className="library-backdrop" onMouseDown={() => setLibrary(false)}><section className="library glass-panel" onMouseDown={(event) => event.stopPropagation()}><div className="library-head"><div><p className="eyebrow">Local</p><h1>Boards</h1></div><button className="primary-btn" onClick={createBoard}>New</button></div><div className="board-list">{boards.length ? boards.map((board) => <article key={board.id} className={`board-row ${board.id === state.board.id ? 'is-current' : ''}`}><button onClick={() => openBoard(board)}><strong>{board.title}</strong><span>{new Date(board.updatedAt).toLocaleDateString()}</span></button><button className="row-delete" onClick={() => void removeBoard(board.id)} aria-label={`Delete ${board.title}`}>×</button></article>) : <p className="empty">No boards yet.</p>}</div><button className="library-import" onClick={chooseImport}>Import</button><button className="library-import" onClick={duplicate}>Duplicate</button></section></div>}
    <input ref={importRef} className="hidden-input" type="file" accept=".cortex,application/zip" onChange={readImport} />
  </main>
}
