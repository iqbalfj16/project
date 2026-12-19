import { useCallback, useEffect, useState } from 'react';

export const SIMPLE_MODE_STORAGE_KEY = 'fh_simple_mode';
const SIMPLE_MODE_EVENT = 'fh:simple-mode-changed';

export function loadSimpleMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SIMPLE_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveSimpleMode(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SIMPLE_MODE_STORAGE_KEY, enabled ? '1' : '0');
    window.dispatchEvent(new CustomEvent(SIMPLE_MODE_EVENT, { detail: enabled }));
  } catch {
    // Ignore storage errors (e.g., private browsing quota)
  }
}

export function useSimpleMode(): [boolean, (next: boolean) => void] {
  const [enabled, setEnabled] = useState<boolean>(() => loadSimpleMode());

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<boolean>).detail;
      if (typeof detail === 'boolean') {
        setEnabled(detail);
      } else {
        setEnabled(loadSimpleMode());
      }
    };

    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === SIMPLE_MODE_STORAGE_KEY) {
        setEnabled(ev.newValue === '1');
      }
    };

    window.addEventListener(SIMPLE_MODE_EVENT, handleCustom);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(SIMPLE_MODE_EVENT, handleCustom);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const updateSimpleMode = useCallback((next: boolean) => {
    setEnabled(next);
    saveSimpleMode(next);
  }, []);

  return [enabled, updateSimpleMode];
}
