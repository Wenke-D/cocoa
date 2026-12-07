import { Engine } from '../../src/main/engine/engine'
import type { Config } from '../../src/main/engine/config'

/** An engine on the workspace `dir`: it finds the experiment folders made there. */
export function engine(dir: string, config?: Config): Engine {
  return new Engine(dir, config)
}

/**
 * Waits for every launch script to land, as the workbench's refresh tick
 * would collect them one by one. Tests assert on the settled record.
 */
export async function settle(cocoa: Engine): Promise<string[]> {
  const errors = await cocoa.settle_launches()
  return errors.map((error) => error.message)
}
