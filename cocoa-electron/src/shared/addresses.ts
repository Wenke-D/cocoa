// Mail addresses as a person types them: several in one field, separated by
// commas, semicolons, spaces or line ends.

const ADDRESS = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/

export type Addresses = { ok: true; addresses: string[] } | { ok: false; message: string }

/** The addresses in `text`, each once, in the order given; none is an answer too. */
export function parse_addresses(text: string): Addresses {
  const addresses: string[] = []
  for (const word of text.split(/[\s,;]+/)) {
    if (word === '') {
      continue
    }
    if (!ADDRESS.test(word)) {
      return { ok: false, message: `\`${word}\` is not a mail address` }
    }
    if (!addresses.includes(word)) {
      addresses.push(word)
    }
  }
  return { ok: true, addresses }
}

/** Whether `text` can be a sender: an address, or `Name <address>`. */
export function is_sender(text: string): boolean {
  const named = text.match(/^[^<>]+<([^<>]+)>$/)
  return ADDRESS.test(named === null ? text : named[1])
}
