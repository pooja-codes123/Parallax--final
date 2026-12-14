/**
 * Ephemeral in-memory Storage sandbox and strict real-localStorage isolation guards.
 *
 * Guarantees that authenticated Demo Account sessions and demo sample analyses
 * NEVER read, overwrite, delete, or mix real workspace data stored in window.localStorage.
 */

class MemorySandboxStorage implements Storage {
  private readonly store = new Map<string, string>();

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) ?? null) : null;
  }

  key(index: number): string | null {
    if (index < 0 || index >= this.store.size) return null;
    return Array.from(this.store.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    this.store.set(String(key), String(value));
  }
}

export const demoSandboxStorage = new MemorySandboxStorage();

let demoAuthSessionActive = false;

export function isDemoAnalysisId(id: string | null | undefined): boolean {
  if (!id || typeof id !== 'string') return false;
  return id === 'interactive-demo-sample' || id.startsWith('demo-acct-');
}

export function isDemoAuthSessionActive(): boolean {
  return demoAuthSessionActive;
}

export function clearDemoSandboxStorage(): void {
  demoSandboxStorage.clear();
}

export function setDemoAuthSessionActive(active: boolean): void {
  demoAuthSessionActive = Boolean(active);
  if (!demoAuthSessionActive) {
    demoSandboxStorage.clear();
  }
}

export function isBrowserLocalStorage(storage: Storage | null | undefined): boolean {
  if (!storage) return false;
  try {
    return typeof window !== 'undefined' && Boolean(window.localStorage) && storage === window.localStorage;
  } catch {
    return false;
  }
}

/**
 * Resolves the active Storage backend:
 * - Demo Account session active OR demo analysis ID -> ephemeral memory-only demoSandboxStorage
 * - Normal user workspace -> window.localStorage (when available)
 */
export function resolveDefaultStorage(analysisId?: string): Storage | null {
  if (demoAuthSessionActive || isDemoAnalysisId(analysisId)) {
    return demoSandboxStorage;
  }
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Prevents accidental read/write against real window.localStorage during demo mode or for demo IDs.
 */
export function resolveSafeStorageForWrite(
  analysisId: string | undefined,
  requestedStorage: Storage | null | undefined
): Storage | null {
  if (demoAuthSessionActive || isDemoAnalysisId(analysisId)) {
    if (!requestedStorage || isBrowserLocalStorage(requestedStorage)) {
      return demoSandboxStorage;
    }
    return requestedStorage;
  }
  return requestedStorage ?? resolveDefaultStorage(analysisId);
}
