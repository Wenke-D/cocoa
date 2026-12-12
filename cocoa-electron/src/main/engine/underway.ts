// The work the refresh tick has started and does not wait for (architecture
// §27.3): at most one piece per run.

interface Piece {
  folder: string
  done: Promise<void>
}

function key_of(folder: string, run_id: number): string {
  return `${folder}\n${run_id}`
}

export class Underway {
  private readonly pieces = new Map<string, Piece>()

  /**
   * Starts `work` for one run and holds it until it ends. `work` must not
   * reject: it answers for its own failures.
   */
  start(folder: string, run_id: number, work: () => Promise<void>): void {
    const key = key_of(folder, run_id)
    const done = work().finally(() => {
      this.pieces.delete(key)
    })
    this.pieces.set(key, { folder, done })
  }

  /** Whether the run's piece is still going. */
  holds(folder: string, run_id: number): boolean {
    return this.pieces.has(key_of(folder, run_id))
  }

  /** Whether any run of the folder has a piece still going. */
  holds_any(folder: string): boolean {
    return [...this.pieces.values()].some((piece) => piece.folder === folder)
  }

  count(): number {
    return this.pieces.size
  }

  /** Waits until nothing is going. */
  async settle(): Promise<void> {
    while (this.pieces.size > 0) {
      await Promise.all([...this.pieces.values()].map((piece) => piece.done))
    }
  }
}
