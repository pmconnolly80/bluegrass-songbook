import { afterEach, describe, it, expect, vi } from "vitest";
import { browserStorage, memoryStorage } from "./storage";

afterEach(() => vi.unstubAllGlobals());

type Backing = { getItem(key: string): string | null; setItem(key: string, value: string): void };
const stubWindow = (localStorage: Backing) => vi.stubGlobal("window", { localStorage });

describe("memoryStorage", () => {
  it("starts empty, or with what it is given, and holds what is written", () => {
    expect(memoryStorage().read()).toBeNull();
    const kept = memoryStorage("a");
    expect(kept.read()).toBe("a");
    kept.write("b");
    expect(kept.read()).toBe("b");
  });
});

type StorageEventLike = { key: string | null; newValue: string | null };
type Listener = (event: StorageEventLike) => void;

/** A window that keeps its "storage" listeners, so a test can play the browser's part. */
function listeningWindow() {
  const listeners = new Set<Listener>();
  return {
    listeners,
    fire: (event: StorageEventLike) => [...listeners].forEach((listener) => listener(event)),
    window: {
      localStorage: { getItem: () => null, setItem: () => {} },
      addEventListener: (type: string, listener: Listener) => {
        if (type === "storage") listeners.add(listener);
      },
      removeEventListener: (type: string, listener: Listener) => {
        if (type === "storage") listeners.delete(listener);
      },
    },
  };
}

describe("memoryStorage.subscribe", () => {
  // Memory is one page's own; no other tab can write to it.
  it("never calls the listener, and can be stopped", () => {
    const heard: (string | null)[] = [];
    const storage = memoryStorage();
    const stop = storage.subscribe((value) => heard.push(value));
    storage.write("x");
    stop();
    expect(heard).toEqual([]);
  });
});

describe("browserStorage.subscribe", () => {
  it("tells the listener what another tab wrote under its key", () => {
    const tab = listeningWindow();
    vi.stubGlobal("window", tab.window);
    const heard: (string | null)[] = [];
    browserStorage("songbook.test").subscribe((value) => heard.push(value));
    tab.fire({ key: "songbook.test", newValue: "one" });
    tab.fire({ key: "songbook.test", newValue: "two" });
    expect(heard).toEqual(["one", "two"]);
  });

  it("ignores what another tab wrote under any other key", () => {
    const tab = listeningWindow();
    vi.stubGlobal("window", tab.window);
    const heard: (string | null)[] = [];
    browserStorage("songbook.test").subscribe((value) => heard.push(value));
    tab.fire({ key: "songbook.theme", newValue: "light" });
    expect(heard).toEqual([]);
  });

  // Clearing the site's data from another tab is announced with no key at all.
  it("tells the listener null when another tab removed its key or cleared storage", () => {
    const tab = listeningWindow();
    vi.stubGlobal("window", tab.window);
    const heard: (string | null)[] = [];
    browserStorage("songbook.test").subscribe((value) => heard.push(value));
    tab.fire({ key: "songbook.test", newValue: null });
    tab.fire({ key: null, newValue: null });
    expect(heard).toEqual([null, null]);
  });

  it("stops listening when the returned function is called", () => {
    const tab = listeningWindow();
    vi.stubGlobal("window", tab.window);
    const heard: (string | null)[] = [];
    const stop = browserStorage("songbook.test").subscribe((value) => heard.push(value));
    expect(tab.listeners.size).toBe(1);
    stop();
    expect(tab.listeners.size).toBe(0);
    tab.fire({ key: "songbook.test", newValue: "late" });
    expect(heard).toEqual([]);
  });

  // The page must still work where there is nothing to listen to.
  it("does nothing, and does not throw, with no window or a window that cannot listen", () => {
    const storage = browserStorage("songbook.test");
    expect(() => storage.subscribe(() => {})()).not.toThrow();
    vi.stubGlobal("window", {
      addEventListener: () => {
        throw new Error("blocked");
      },
    });
    expect(() => storage.subscribe(() => {})()).not.toThrow();
  });
});

describe("browserStorage", () => {
  it("reads and writes localStorage under its own key", () => {
    const data = new Map<string, string>();
    stubWindow({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) });
    const storage = browserStorage("songbook.test");
    expect(storage.read()).toBeNull();
    storage.write("x");
    expect(data.get("songbook.test")).toBe("x");
    expect(storage.read()).toBe("x");
  });

  // A private window or blocked site data throws on every access. The page must
  // still work: the value is held for the session instead.
  it("reads null and holds a write when localStorage throws on get and on set", () => {
    const boom = () => {
      throw new Error("blocked");
    };
    stubWindow({ getItem: boom, setItem: boom });
    const storage = browserStorage("songbook.test");
    expect(() => storage.read()).not.toThrow();
    expect(storage.read()).toBeNull();
    expect(() => storage.write("x")).not.toThrow();
    expect(storage.read()).toBe("x");
  });

  // Safari's private mode: getItem keeps answering null while setItem always
  // throws, so a write that fell back to memory must still be what is read next.
  it("keeps a written value readable when only setItem throws", () => {
    stubWindow({
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    });
    const storage = browserStorage("songbook.test");
    storage.write("x");
    expect(storage.read()).toBe("x");
  });

  it("works with no window at all, as in a node test or a prerender", () => {
    const storage = browserStorage("songbook.test");
    expect(storage.read()).toBeNull();
    storage.write("x");
    expect(storage.read()).toBe("x");
  });
});
