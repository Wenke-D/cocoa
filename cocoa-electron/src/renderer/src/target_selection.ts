// undefined follows the sole choice, null requires a deliberate choice
// (a removed target or a legacy run), and a string is an explicit choice.
export type Selection = string | null | undefined

export function selected_target(names: string[], choice: Selection): string {
  if (choice === undefined && names.length === 1) {
    return names[0]
  }
  return choice && names.includes(choice) ? choice : ''
}
