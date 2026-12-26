/**
 * Where this phone's own choices are kept: its key changes to the week's list
 * (`keyPicks.ts`), its capo picks and its theme. `localStorage`, on this phone
 * only. The list itself is not kept here: it ships with the app. No network.
 */
export type KeyValueStorage = {
  read(): string | null;
  write(value: string): void;
  /**
   * Calls `listener` with the value another tab of this browser has just written
   * (null if it removed it), until the returned function is called. The tab that
   * writes is not told of its own write: the browser does not.
   */
  subscribe(listener: (value: string | null) => void): () => void;
};

export function memoryStorage(initial: string | null = null): KeyValueStorage {
  let value = initial;
  return {
    read: () => value,
    write: (next) => {
      value = next;
    },
    // Memory belongs to one page, so no other tab can write to it.
    subscribe: () => () => {},
  };
}

/**
 * `localStorage` under `storageKey`, with every access guarded.
 *
 * Reading or writing it throws outright in a private window and where site data
 * is blocked, and it is absent in a non-browser environment. Losing saved
 * choices is acceptable; taking the page down with it is not, so a failure
 * degrades to in-memory for the rest of the session.
 *
 * The degradation is sticky, via `degraded`, rather than caught independently
 * in each method. In Safari private browsing `getItem` keeps succeeding
 * (returning `null`) even while `setItem` always throws, so a write that fell
 * back to memory would otherwise be invisible to the very next read: the value
 * written on failure would never be reachable again, and the saved choices would
 * silently read as none for the rest of the session.
 */
export function browserStorage(storageKey: string): KeyValueStorage {
  const fallback = memoryStorage();
  let degraded = false;
  return {
    read() {
      if (degraded) return fallback.read();
      try {
        return window.localStorage.getItem(storageKey);
      } catch {
        degraded = true;
        return fallback.read();
      }
    },
    write(value) {
      if (degraded) {
        fallback.write(value);
        return;
      }
      try {
        window.localStorage.setItem(storageKey, value);
      } catch {
        degraded = true;
        fallback.write(value);
      }
    },
    // The browser's own "storage" event, sent to every other tab when a value in
    // `localStorage` changes. Its key is null when another tab cleared everything,
    // and its new value is null when another tab removed this key. Listening can
    // fail (no window, or a window that will not listen); then there is nothing
    // to hear and the page carries on, as it does for reading and writing.
    subscribe(listener) {
      const onStorage = (event: StorageEvent) => {
        if (event.key === null || event.key === storageKey) listener(event.newValue);
      };
      try {
        window.addEventListener("storage", onStorage);
      } catch {
        return () => {};
      }
      return () => {
        try {
          window.removeEventListener("storage", onStorage);
        } catch {
          // Nothing was listening to stop.
        }
      };
    },
  };
}
