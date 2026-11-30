import { useCallback, useSyncExternalStore } from 'react';

export type Scheme = 'system' | 'light' | 'dark';
const STORAGE_KEY = 'turs.scheme';
const listeners = new Set<() => void>();

function read(): Scheme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  } catch {
    return 'system';
  }
}

/**
 * The override lives in <meta name="color-scheme">; CSS maps it back to the
 * `color-scheme` property (see styles/tokens.css), so `light-dark()` follows it
 * and nothing depends on a JS-applied class.
 */
function apply(scheme: Scheme): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) meta.content = scheme === 'system' ? 'light dark' : scheme;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab changed the preference.
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      apply(read());
      listener();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useScheme(): [Scheme, (scheme: Scheme) => void] {
  const scheme = useSyncExternalStore(subscribe, read, () => 'system' as Scheme);
  const setScheme = useCallback((next: Scheme) => {
    try {
      if (next === 'system') localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* still applied for this page view */
    }
    apply(next);
    listeners.forEach((listener) => listener());
  }, []);
  return [scheme, setScheme];
}
