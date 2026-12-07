import { describe, expect, it } from 'vitest'
import { empty, some } from '../../../src/shared/maybe'
import { OpenSet } from '../../../src/main/workspace/open_set'

function open(...roots: string[]): OpenSet<{ root: string }> {
  const set = new OpenSet<{ root: string }>()
  roots.forEach((root) => set.add({ root }))
  return set
}

describe('place', () => {
  it('tells an open directory from one inside, around or apart from it', () => {
    const set = open('/exp/a')
    expect(set.place('/exp/a').kind).toBe('open')
    expect(set.place('/exp/a/jobs/solver').kind).toBe('inside')
    expect(set.place('/exp').kind).toBe('contains')
    expect(set.place('/').kind).toBe('contains')
    expect(set.place('/exp/b').kind).toBe('free')
    // Neither a shared prefix nor a name that starts with dots is containment.
    expect(set.place('/exp/ab').kind).toBe('free')
    expect(set.place('/exp/a/..hidden').kind).toBe('inside')
  })
})

describe('locate', () => {
  const root_for = (set: OpenSet<{ root: string }>, directory?: string): string => {
    const located = set.locate(directory === undefined ? empty() : some(directory))
    return located.ok ? located.workspace.root : located.message
  }

  it('looks up from the directory, then below it', () => {
    const set = open('/exp/a', '/exp/b', '/work/c')
    expect(root_for(set, '/exp/a')).toBe('/exp/a')
    expect(root_for(set, '/exp/b/jobs/solver')).toBe('/exp/b')
    expect(root_for(set, '/work')).toBe('/work/c')
  })

  it('refuses rather than guess, listing what is open', () => {
    const set = open('/exp/a', '/exp/b', '/work/c')
    expect(root_for(set, '/exp')).toContain('Several cocoa windows could be meant: /exp/a, /exp/b.')
    expect(root_for(set)).toContain(
      'Several cocoa windows could be meant: /exp/a, /exp/b, /work/c.'
    )
    expect(root_for(open('/exp/a'), '/paper')).toContain(
      'No cocoa window is open on /paper. Open: /exp/a.'
    )
    expect(root_for(open(), '/paper')).toContain('cocoa has no folder open')
  })

  it('takes the only open workspace when no directory is given', () => {
    expect(root_for(open('/exp/a'))).toBe('/exp/a')
  })
})
