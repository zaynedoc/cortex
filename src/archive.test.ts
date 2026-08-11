import { describe, expect, it } from 'vitest'
import { exportArchive, importArchive } from './archive'
import { makeBoard } from './types'

describe('Cortex archive', () => {
  it('round-trips a board and its source image', async () => {
    const board = makeBoard('Test')
    const asset = { id: 'a', original: new Blob(['image'], { type: 'image/png' }), width: 1, height: 1, mime: 'image/png', name: 'test.png', createdAt: new Date().toISOString() }
    const blob = await exportArchive(board, [asset])
    const restored = await importArchive(new File([blob], 'test.cortex', { type: 'application/zip' }))
    expect(restored.board.title).toBe('Test')
    expect(await restored.assets[0].original.text()).toBe('image')
  })
})
