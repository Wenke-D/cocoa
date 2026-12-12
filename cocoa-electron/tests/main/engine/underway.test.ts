import { describe, expect, it } from 'vitest'
import { Underway } from '../../../src/main/engine/underway'

/** A piece of work that ends when the test says so. */
function piece(): { work: () => Promise<void>; end: () => void } {
  let end!: () => void
  const done = new Promise<void>((resolve) => {
    end = resolve
  })
  return { work: () => done, end }
}

describe('work the tick does not wait for', () => {
  it('holds a piece until it ends', async () => {
    const underway = new Underway()
    const first = piece()
    underway.start('/a', 1, first.work)

    expect(underway.holds('/a', 1)).toBe(true)
    expect(underway.holds('/a', 2)).toBe(false)
    expect(underway.holds_any('/a')).toBe(true)
    expect(underway.holds_any('/b')).toBe(false)
    expect(underway.count()).toBe(1)

    first.end()
    await underway.settle()
    expect(underway.holds('/a', 1)).toBe(false)
    expect(underway.count()).toBe(0)
  })

  it('settles only when a piece started meanwhile has ended too', async () => {
    const underway = new Underway()
    const first = piece()
    const second = piece()
    underway.start('/a', 1, first.work)
    const settled = underway.settle()

    underway.start('/a', 2, second.work)
    first.end()
    second.end()
    await settled
    expect(underway.count()).toBe(0)
  })
})
