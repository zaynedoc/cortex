import { create } from 'zustand'
import { makeBoard, createId } from './types'
import type { BoardDocument, BoardNode, Edge, Theme, Tool, Viewport } from './types'

interface Snapshot { nodes: BoardNode[]; edges: Edge[]; viewport: Viewport }
interface CortexState {
  board: BoardDocument
  theme: Theme
  tool: Tool
  selected: string[]
  editingTextId: string | null
  history: Snapshot[]
  future: Snapshot[]
  transaction: Snapshot | null
  setBoard: (board: BoardDocument) => void
  setTheme: (theme: Theme) => void
  setTool: (tool: Tool) => void
  setSelected: (ids: string[]) => void
  setEditingTextId: (id: string | null) => void
  addNode: (node: BoardNode) => void
  updateNode: (id: string, changes: Partial<BoardNode>) => void
  updateNodeTransient: (id: string, changes: Partial<BoardNode>) => void
  beginTransaction: () => void
  commitTransaction: () => void
  removeSelected: () => void
  addEdge: (edge: Edge) => void
  setViewport: (viewport: Viewport) => void
  reorderNode: (id: string, beforeId: string) => void
  setNodeFlags: (id: string, changes: { visible?: boolean; locked?: boolean }) => void
  undo: () => void
  redo: () => void
}

const snapshot = (board: BoardDocument): Snapshot => ({ nodes: structuredClone(board.nodes), edges: structuredClone(board.edges), viewport: { ...board.viewport } })
const matchesSnapshot = (board: BoardDocument, before: Snapshot) => JSON.stringify({ nodes: board.nodes, edges: board.edges, viewport: board.viewport }) === JSON.stringify(before)
const systemTheme: Theme = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
const update = (set: (next: Partial<CortexState> | ((state: CortexState) => Partial<CortexState>)) => void, mutate: (board: BoardDocument) => BoardDocument) =>
  set((state) => ({ board: mutate(state.board), history: [...state.history.slice(-99), snapshot(state.board)], future: [] }))

export const useCortex = create<CortexState>((set) => ({
  board: makeBoard(),
  theme: systemTheme,
  tool: 'select',
  selected: [],
  editingTextId: null,
  history: [],
  future: [],
  transaction: null,
  setBoard: (board) => set({ board, selected: [], editingTextId: null, history: [], future: [], transaction: null }),
  setTheme: (theme) => set({ theme }),
  setTool: (tool) => set({ tool, editingTextId: null }),
  setSelected: (selected) => set({ selected }),
  setEditingTextId: (editingTextId) => set({ editingTextId }),
  addNode: (node) => update(set, (board) => ({ ...board, updatedAt: new Date().toISOString(), nodes: [...board.nodes, node] })),
  updateNode: (id, changes) => update(set, (board) => ({ ...board, updatedAt: new Date().toISOString(), nodes: board.nodes.map((node) => node.id === id ? ({ ...node, ...changes } as BoardNode) : node) })),
  updateNodeTransient: (id, changes) => set((state) => ({ board: { ...state.board, updatedAt: new Date().toISOString(), nodes: state.board.nodes.map((node) => node.id === id ? ({ ...node, ...changes } as BoardNode) : node) } })),
  beginTransaction: () => set((state) => state.transaction ? {} : { transaction: snapshot(state.board) }),
  commitTransaction: () => set((state) => {
    if (!state.transaction) return {}
    if (matchesSnapshot(state.board, state.transaction)) return { transaction: null }
    return { transaction: null, history: [...state.history.slice(-99), state.transaction], future: [] }
  }),
  removeSelected: () => set((state) => {
    if (!state.selected.length) return {}
    const ids = new Set(state.selected.filter((id) => !state.board.nodes.find((node) => node.id === id)?.locked))
    if (!ids.size) return {}
    return {
      board: { ...state.board, updatedAt: new Date().toISOString(), nodes: state.board.nodes.filter((node) => !ids.has(node.id)), edges: state.board.edges.filter((edge) => !ids.has(edge.from) && !ids.has(edge.to)) },
      selected: [], history: [...state.history.slice(-99), snapshot(state.board)], future: []
    }
  }),
  addEdge: (edge) => update(set, (board) => ({ ...board, updatedAt: new Date().toISOString(), edges: [...board.edges, edge] })),
  setViewport: (viewport) => set((state) => ({ board: { ...state.board, viewport } })),
  reorderNode: (id, beforeId) => update(set, (board) => { const ordered = [...board.nodes].sort((a, b) => b.zIndex - a.zIndex); const from = ordered.findIndex((node) => node.id === id); const to = ordered.findIndex((node) => node.id === beforeId); if (from < 0 || to < 0) return board; const [item] = ordered.splice(from, 1); ordered.splice(to, 0, item); return { ...board, nodes: ordered.map((node, index) => ({ ...node, zIndex: ordered.length - index })) } }),
  setNodeFlags: (id, changes) => update(set, (board) => ({ ...board, nodes: board.nodes.map((node) => node.id === id ? { ...node, ...changes } : node) })),
  undo: () => set((state) => {
    const previous = state.history.at(-1)
    if (!previous) return {}
    return { board: { ...state.board, ...previous, updatedAt: new Date().toISOString() }, history: state.history.slice(0, -1), future: [snapshot(state.board), ...state.future].slice(0, 100) }
  }),
  redo: () => set((state) => {
    const next = state.future.at(0)
    if (!next) return {}
    return { board: { ...state.board, ...next, updatedAt: new Date().toISOString() }, future: state.future.slice(1), history: [...state.history, snapshot(state.board)] }
  })
}))

export const makeTextNode = (x: number, y: number): BoardNode => ({ id: createId(), type: 'text', x, y, width: 240, height: 64, text: '', color: '#1b2435', fontSize: 28, zIndex: Date.now(), visible: true, locked: false })
