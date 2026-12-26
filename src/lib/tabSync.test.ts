/**
 * Two tabs of one browser share one `localStorage`, and the browser tells every
 * tab but the writer when a value changes. These tests play that browser, so what
 * a player does in one tab can be seen arriving in the other: the capo choice and
 * the key changed on a song of the week's list, which are all this phone keeps.
 */
import { afterEach, describe, it, expect, vi } from "vitest";
import { NO_PREFS, withNoCapo, withPick } from "./charts/capoWays";
import { CAPO_PREFS_STORAGE_KEY, parseCapoPrefs, serializeCapoPrefs } from "./capoPrefs";
import { KEY_PICKS_STORAGE_KEY, parseKeyPicks, serializeKeyPicks } from "./keyPicks";
import { browserStorage } from "./storage";

afterEach(() => vi.unstubAllGlobals());

type Listener = (event: { key: string | null; newValue: string | null }) => void;
type Tab = { listeners: Set<Listener>; window: object };

/** One browser: a shared store, and tabs that hear of each other's writes but not their own. */
function browser() {
  const data = new Map<string, string>();
  const tabs: Tab[] = [];
  function openTab(): Tab {
    const listeners = new Set<Listener>();
    const tab: Tab = {
      listeners,
      window: {
        localStorage: {
          getItem: (key: string) => data.get(key) ?? null,
          setItem: (key: string, value: string) => {
            // As in a browser: writing the value that is already there tells nobody.
            if (data.get(key) === value) return;
            data.set(key, value);
            for (const other of tabs) {
              if (other !== tab) other.listeners.forEach((listener) => listener({ key, newValue: value }));
            }
          },
        },
        addEventListener: (type: string, listener: Listener) => {
          if (type === "storage") listeners.add(listener);
        },
        removeEventListener: (type: string, listener: Listener) => {
          if (type === "storage") listeners.delete(listener);
        },
      },
    };
    tabs.push(tab);
    return tab;
  }
  // The storage reads the global window when it is used, so a tab acts while its window is the global one.
  const inTab = <T>(tab: Tab, act: () => T): T => {
    vi.stubGlobal("window", tab.window);
    return act();
  };
  return { openTab, inTab, data };
}

describe("a capo choice in one tab", () => {
  it("reaches the other tab, and so does turning the capo off", () => {
    const { openTab, inTab } = browser();
    const [one, two] = [openTab(), openTab()];
    const seenByTwo: ReturnType<typeof parseCapoPrefs>[] = [];
    inTab(two, () => browserStorage(CAPO_PREFS_STORAGE_KEY).subscribe((raw) => seenByTwo.push(parseCapoPrefs(raw))));
    const writer = inTab(one, () => browserStorage(CAPO_PREFS_STORAGE_KEY));

    const picked = withPick(NO_PREFS, "G", "major", { shape: "D", capo: 5 });
    inTab(one, () => writer.write(serializeCapoPrefs(picked)));
    const off = withNoCapo(picked, true);
    inTab(one, () => writer.write(serializeCapoPrefs(off)));

    expect(seenByTwo).toEqual([picked, off]);
  });

  it("is not announced back to the tab that made it", () => {
    const { openTab, inTab } = browser();
    const [one] = [openTab(), openTab()];
    const seenByOne: (string | null)[] = [];
    const storage = inTab(one, () => browserStorage(CAPO_PREFS_STORAGE_KEY));
    inTab(one, () => storage.subscribe((raw) => seenByOne.push(raw)));
    inTab(one, () => storage.write(serializeCapoPrefs(withNoCapo(NO_PREFS, true))));
    expect(seenByOne).toEqual([]);
  });
});

describe("a key changed on a song of the list in one tab", () => {
  it("reaches the other tab, for the same list", () => {
    const { openTab, inTab } = browser();
    const [one, two] = [openTab(), openTab()];
    const seenByTwo: ReturnType<typeof parseKeyPicks>[] = [];
    inTab(two, () => browserStorage(KEY_PICKS_STORAGE_KEY).subscribe((raw) => seenByTwo.push(parseKeyPicks(raw, "L1"))));
    const writer = inTab(one, () => browserStorage(KEY_PICKS_STORAGE_KEY));

    inTab(one, () => writer.write(serializeKeyPicks("L1", { "chart:a": "G" })));
    inTab(one, () => writer.write(serializeKeyPicks("L1", { "chart:a": "G", "chart:b": "Bb" })));

    expect(seenByTwo).toEqual([{ "chart:a": "G" }, { "chart:a": "G", "chart:b": "Bb" }]);
  });

  // A tab left open on last week's list must not show this week's keys on it.
  it("reads as none in a tab that is showing another list", () => {
    const { openTab, inTab } = browser();
    const [one, two] = [openTab(), openTab()];
    const seenByTwo: ReturnType<typeof parseKeyPicks>[] = [];
    inTab(two, () => browserStorage(KEY_PICKS_STORAGE_KEY).subscribe((raw) => seenByTwo.push(parseKeyPicks(raw, "OLD"))));
    inTab(one, () => browserStorage(KEY_PICKS_STORAGE_KEY).write(serializeKeyPicks("NEW", { "chart:a": "G" })));
    expect(seenByTwo).toEqual([{}]);
  });
});

describe("a tab that stops listening", () => {
  it("hears nothing more, and leaves the other tab's writes alone", () => {
    const { openTab, inTab, data } = browser();
    const [one, two] = [openTab(), openTab()];
    const heard: (string | null)[] = [];
    const stop = inTab(two, () => browserStorage(KEY_PICKS_STORAGE_KEY).subscribe((raw) => heard.push(raw)));
    stop();
    inTab(one, () => browserStorage(KEY_PICKS_STORAGE_KEY).write("x"));
    expect(heard).toEqual([]);
    expect(data.get(KEY_PICKS_STORAGE_KEY)).toBe("x");
  });
});
