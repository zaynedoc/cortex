import { describe, expect, it } from 'vitest'
import { anchorPoint, cropFromHandle, hitHandle, nearestAnchor, resizeWithAspect, screenToWorld } from './geometry'
import type { TextNode } from './types'

const node: TextNode = { id: 'n', type: 'text', text: 'Text', color: '#000', fontSize: 20, zIndex: 0, x: 20, y: 40, width: 200, height: 80, visible: true, locked: false }

describe('board geometry', () => {
  it('finds node anchors', () => {
    expect(anchorPoint(node, 'right')).toEqual({ x: 220, y: 80 })
    expect(nearestAnchor(node, { x: 120, y: 10 })).toBe('top')
  })
  it('maps screen coordinates into the board', () => {
    expect(screenToWorld({ x: 210, y: 120 }, { x: 10, y: 20, zoom: 2 })).toEqual({ x: 100, y: 50 })
  })
  it('hits edge handles in screen-space tolerance', () => {
    expect(hitHandle(node, { x: 220, y: 80 }, 2)).toBe('e')
  })
  it('turns an image edge drag into normalized crop bounds', () => {
    expect(cropFromHandle({ x: 0, y: 0, width: 200, height: 100 }, { x: 0, y: 0, width: 1, height: 1 }, 'w', 40, 0)).toMatchObject({ x: 40, width: 160, crop: { x: .2, y: 0, width: .8, height: 1 } })
  })
  it('keeps an image ratio while resizing from an edge', () => {
    const next = resizeWithAspect({ x: 0, y: 0, width: 200, height: 100 }, 'e', 100, 0)
    expect(next).toEqual({ x: 0, y: -25, width: 300, height: 150 })
  })
})
