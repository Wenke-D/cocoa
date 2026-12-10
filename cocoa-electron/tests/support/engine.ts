import { Engine } from '../../src/main/engine/engine'
import type { Config } from '../../src/main/engine/config'
import type { Mailer } from '../../src/main/engine/mailer'

/** An engine on the workspace `dir`: it finds the experiment folders made there. */
export function engine(dir: string, config?: Config, mailer?: Mailer): Engine {
  return new Engine(dir, config, mailer)
}

/**
 * Waits for every launch script to land, as the workbench's refresh tick
 * would collect them one by one. Tests assert on the settled record.
 */
export async function settle(cocoa: Engine): Promise<string[]> {
  const errors = await cocoa.settle_launches()
  return errors.map((error) => error.message)
}
