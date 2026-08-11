import { beforeEach, describe, expect, it } from 'vitest'
import { makeBoard } from './types'
import { makeTextNode, useCortex } from './store'

beforeEach(() => useCortex.setState({ board: makeBoard(), selected: [], history: [], future: [], transaction: null }))

describe('history and layers', () => {
  it('keeps the newest 100 undo snapshots', () => {
    const node = makeTextNode(0, 0)
    useCortex.getState().addNode(node)
    for (let index = 0; index < 120; index += 1) useCortex.getState().updateNode(node.id, { x: index })
    expect(useCortex.getState().history).toHaveLength(100)
  })

  it('restores an undone edit with redo', () => {
    const node = makeTextNode(0, 0)
    useCortex.getState().addNode(node)
    useCortex.getState().updateNode(node.id, { x: 64 })
    useCortex.getState().undo()
    expect(useCortex.getState().board.nodes[0].x).toBe(0)
    useCortex.getState().redo()
    expect(useCortex.getState().board.nodes[0].x).toBe(64)
  })

  it('changes z-order when a layer is moved', () => {
    const first = { ...makeTextNode(0, 0), id: 'first', zIndex: 1 }
    const second = { ...makeTextNode(0, 0), id: 'second', zIndex: 2 }
    useCortex.getState().addNode(first)
    useCortex.getState().addNode(second)
    useCortex.getState().reorderNode('first', 'second')
    const top = [...useCortex.getState().board.nodes].sort((a, b) => b.zIndex - a.zIndex)[0]
    expect(top.id).toBe('first')
  })
})
