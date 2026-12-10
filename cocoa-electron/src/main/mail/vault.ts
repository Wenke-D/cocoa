// Keeps a secret unreadable at rest. Electron's `safeStorage` is the real
// one: the key is the operating system's, so the sealed text opens only for
// this user on this machine.

import { safeStorage } from 'electron'

export interface Vault {
  /** The secret, sealed, as text a JSON file can hold. Throws when it cannot be sealed. */
  seal(secret: string): string
  /** The secret back. Throws when `sealed` does not open. */
  open(sealed: string): string
}

export const system_vault: Vault = {
  seal(secret) {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('this system offers no way to keep the API key encrypted')
    }
    return safeStorage.encryptString(secret).toString('base64')
  },
  open(sealed) {
    return safeStorage.decryptString(Buffer.from(sealed, 'base64'))
  }
}
