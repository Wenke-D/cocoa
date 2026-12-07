import path from 'node:path'

/**
 * The directories a launch names on its command line, absolute. `argv` starts
 * at the executable; `is_dev` says that its first plain argument is the app
 * itself, as it is when the bare Electron binary runs the project.
 */
export function directory_args(argv: readonly string[], cwd: string, is_dev: boolean): string[] {
  const plain = argv
    .slice(1)
    .filter((arg, index, args) => !arg.startsWith('-') && args[index - 1] !== '--profile')
  return (is_dev ? plain.slice(1) : plain).map((arg) => path.resolve(cwd, arg))
}
