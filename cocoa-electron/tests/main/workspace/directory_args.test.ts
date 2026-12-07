import { describe, expect, it } from 'vitest'
import { directory_args } from '../../../src/main/workspace/directory_args'

describe('directory_args', () => {
  it('takes the plain arguments, resolved against the working directory', () => {
    expect(directory_args(['cocoa', 'runs', '/exp/a', '..'], '/home/me', false)).toEqual([
      '/home/me/runs',
      '/exp/a',
      '/home'
    ])
  })

  it('leaves out flags, and the name a --profile takes', () => {
    const argv = ['cocoa', '--inspect=0', '--profile', 'dev', '/exp', '--profile=dev', '-psn_0_1']
    expect(directory_args(argv, '/', false)).toEqual(['/exp'])
  })

  it('leaves out the app the bare Electron binary is told to run', () => {
    const argv = ['electron', '--inspect=0', '.', '--profile', 'dev', 'exp']
    expect(directory_args(argv, '/home/me', true)).toEqual(['/home/me/exp'])
  })
})
