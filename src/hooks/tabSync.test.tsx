// @vitest-environment happy-dom
/**
 * The two hooks that keep this phone's choices, run on a simulated page. Every other
 * test file runs without a page; this one needs one because what it checks only
 * happens once a screen is on a page: its effects run, and the browser's "storage"
 * event reaches it when another tab of the same browser changes a value.
 *
 * `tabSync.test.ts` (in lib) plays the two tabs against the storage; these tests
 * check that each hook is wired to it, and that a hook never writes back what it
 * was told, which a tab on another list would otherwise answer without end.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, it, expect, vi } from "vitest";
import jamFile from "../../content/setlist.json";
import { CAPO_PREFS_STORAGE_KEY, serializeCapoPrefs } from "../lib/capoPrefs";
import { NO_PREFS, withPick } from "../lib/charts/capoWays";
import { listId, type JamList } from "../lib/jamList";
import { KEY_PICKS_STORAGE_KEY, serializeKeyPicks } from "../lib/keyPicks";
import type { Key } from "../lib/pitch";
import { useCapoPrefs } from "./useCapoPrefs";
import { useSetlist } from "./useSetlist";

beforeAll(() => {
  // Tells React these tests drive it through `act`, so it applies updates at once.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const LIST = jamFile as unknown as JamList;
const LIST_ID = listId(LIST);
const [first, second] = LIST.songs;
const idOf = (song: { slug: string }) => `chart:${song.slug}`;
/** A key that is not `key`, so a change shows. */
const other = (key: Key): Key => (key === "A" ? "B" : "A");

let mounted: Root | undefined;
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = undefined;
  localStorage.clear();
  vi.restoreAllMocks();
});

/** The screen as a player has it open: the hook's latest answer, and a way to close it. */
function open<T>(use: () => T): { now: () => T; close: () => void } {
  let latest!: T;
  function Probe() {
    latest = use();
    return null;
  }
  const root = createRoot(document.createElement("div"));
  mounted = root;
  act(() => root.render(<Probe />));
  return { now: () => latest, close: () => act(() => root.unmount()) };
}

/** What another tab does: the browser tells this one with a "storage" event. */
function anotherTabWrites(key: string, newValue: string | null): void {
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key, newValue })));
}

/** The "storage" listeners put on the window while `run` goes, and the spy that sees them removed. */
function watchListeners(run: () => { close: () => void }) {
  const added = vi.spyOn(window, "addEventListener");
  const removed = vi.spyOn(window, "removeEventListener");
  const screen = run();
  const storageListeners = added.mock.calls.filter(([type]) => type === "storage").map(([, listener]) => listener);
  return { storageListeners, removed, close: screen.close };
}

describe("useCapoPrefs between tabs", () => {
  it("shows a capo pick another tab made, without writing it again", () => {
    const screen = open(useCapoPrefs);
    const picked = withPick(NO_PREFS, "G", "major", { shape: "D", capo: 5 });
    anotherTabWrites(CAPO_PREFS_STORAGE_KEY, serializeCapoPrefs(picked));
    expect(screen.now()[0]).toEqual(picked);
    // The other tab saved it; here the test only plays the event, so nothing is in storage unless this tab wrote it.
    expect(localStorage.getItem(CAPO_PREFS_STORAGE_KEY)).toBeNull();
  });

  it("goes back to the usual way when another tab clears the site's data", () => {
    const screen = open(useCapoPrefs);
    const picked = withPick(NO_PREFS, "G", "major", { shape: "D", capo: 5 });
    anotherTabWrites(CAPO_PREFS_STORAGE_KEY, serializeCapoPrefs(picked));
    expect(screen.now()[0]).toEqual(picked);
    anotherTabWrites(CAPO_PREFS_STORAGE_KEY, null);
    expect(screen.now()[0]).toEqual(NO_PREFS);
  });

  it("still saves a choice made in this tab", () => {
    const screen = open(useCapoPrefs);
    const picked = withPick(NO_PREFS, "G", "major", { shape: "D", capo: 5 });
    act(() => screen.now()[1](picked));
    expect(localStorage.getItem(CAPO_PREFS_STORAGE_KEY)).toBe(serializeCapoPrefs(picked));
  });

  it("listens while the screen is open, and stops when it goes", () => {
    const { storageListeners, removed, close } = watchListeners(() => open(useCapoPrefs));
    expect(storageListeners).toHaveLength(1);
    close();
    expect(removed).toHaveBeenCalledWith("storage", storageListeners[0]);
  });
});

describe("useSetlist between tabs", () => {
  it("shows a key another tab changed, without writing it again", () => {
    const screen = open(useSetlist);
    anotherTabWrites(KEY_PICKS_STORAGE_KEY, serializeKeyPicks(LIST_ID, { [idOf(first)]: other(first.key) }));
    expect(screen.now().setlist.entries[0].key).toBe(other(first.key));
    expect(screen.now().setlist.entries[1].key).toBe(second.key);
    // The other tab saved it; here the test only plays the event, so nothing is in storage unless this tab wrote it.
    expect(localStorage.getItem(KEY_PICKS_STORAGE_KEY)).toBeNull();
  });

  // A tab left open on last week's list reads this week's record as none. If it
  // answered with its own record, the other tab would read that as none and answer
  // in turn, for as long as both stayed open.
  it("reads a record for another list as none, and does not answer it", () => {
    const saved = serializeKeyPicks(LIST_ID, { [idOf(first)]: other(first.key) });
    localStorage.setItem(KEY_PICKS_STORAGE_KEY, saved);
    const screen = open(useSetlist);
    expect(screen.now().setlist.entries[0].key).toBe(other(first.key));
    anotherTabWrites(KEY_PICKS_STORAGE_KEY, serializeKeyPicks("2020-01-01|an-older-list:G", { [idOf(first)]: "E" }));
    expect(screen.now().setlist.entries[0].key).toBe(first.key);
    // Answering would have replaced what is saved with an empty record for this list.
    expect(localStorage.getItem(KEY_PICKS_STORAGE_KEY)).toBe(saved);
  });

  it("saves a change made here on top of what another tab changed", () => {
    const screen = open(useSetlist);
    anotherTabWrites(KEY_PICKS_STORAGE_KEY, serializeKeyPicks(LIST_ID, { [idOf(first)]: other(first.key) }));
    act(() => screen.now().setKey(idOf(second), other(second.key)));
    expect(localStorage.getItem(KEY_PICKS_STORAGE_KEY)).toBe(
      serializeKeyPicks(LIST_ID, { [idOf(first)]: other(first.key), [idOf(second)]: other(second.key) }),
    );
  });

  it("listens while the screen is open, and stops when it goes", () => {
    const { storageListeners, removed, close } = watchListeners(() => open(useSetlist));
    expect(storageListeners).toHaveLength(1);
    close();
    expect(removed).toHaveBeenCalledWith("storage", storageListeners[0]);
  });
});
