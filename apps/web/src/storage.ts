const unsavedUntilReload = new Map<string, string>();

export function readLocal(key: string): string | null {
  const unsaved = unsavedUntilReload.get(key);
  if (unsaved !== undefined) return unsaved;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocal(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
    unsavedUntilReload.delete(key);
  } catch {
    unsavedUntilReload.set(key, value);
  }
}
