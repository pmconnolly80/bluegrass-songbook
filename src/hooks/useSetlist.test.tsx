import { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, it, expect, vi } from "vitest";
import jamFile from "../../content/setlist.json";
import { listId, type JamList } from "../lib/jamList";
import { KEY_PICKS_STORAGE_KEY, serializeKeyPicks } from "../lib/keyPicks";
import type { Key } from "../lib/pitch";
import type { Setlist } from "../lib/setlist";
import { useSetlist } from "./useSetlist";

afterEach(() => vi.unstubAllGlobals());

const LIST = jamFile as unknown as JamList;
const LIST_ID = listId(LIST);

/**
 * The hook as it renders once, with `saved` as the record in this phone's storage and
 * `act` called once, during that render, with what the hook gives a screen.
 *
 * This file runs without a page, so nothing can be tapped (`tabSync.test.tsx` is the
 * one that runs the hooks on a simulated page). React lets a component set
 * state while it renders and renders it again at once, so two calls to `setKey` made
 * together behave as two taps handled in one render: the case where a key change
 * built from a value captured earlier would lose the first. Effects do not run in a
 * static render, so this shows what the screens would be given, not what is saved.
 */
function render(saved: string | null, act?: (api: ReturnType<typeof useSetlist>) => void): Setlist {
  vi.stubGlobal("window", {
    localStorage: { getItem: (key: string) => (key === KEY_PICKS_STORAGE_KEY ? saved : null), setItem: () => {} },
  });
  let seen: Setlist | undefined;
  function Probe() {
    const api = useSetlist();
    const [acted, setActed] = useState(false);
    if (act && !acted) {
      setActed(true);
      act(api);
    }
    seen = api.setlist;
    return null;
  }
  renderToStaticMarkup(<Probe />);
  if (!seen) throw new Error("the hook never rendered");
  return seen;
}

/** A key that is not `key`, so a change shows. */
const other = (key: Key): Key => (key === "A" ? "B" : "A");

describe("useSetlist", () => {
  it("is the shipped list, in order, with the leader's keys, when nothing is saved", () => {
    const setlist = render(null);
    expect(setlist.jam).toBe(LIST.jam);
    expect(setlist.entries.map((e) => e.key)).toEqual(LIST.songs.map((s) => s.key));
  });

  it("lays this phone's saved key changes over the list", () => {
    const [first, second] = LIST.songs;
    const picked = other(first.key);
    const saved = serializeKeyPicks(LIST_ID, { [`chart:${first.slug}`]: picked });
    const setlist = render(saved);
    expect(setlist.entries[0]).toEqual({ id: `chart:${first.slug}`, key: picked });
    expect(setlist.entries[1].key).toBe(second.key);
  });

  it("reads key changes saved for another list as none", () => {
    const [first] = LIST.songs;
    const saved = serializeKeyPicks("2020-01-01|an-older-list:G", { [`chart:${first.slug}`]: other(first.key) });
    expect(render(saved).entries[0].key).toBe(first.key);
  });

  it("keeps both of two key changes made before the screen has rendered again", () => {
    const [first, second] = LIST.songs;
    const setlist = render(null, ({ setlist: before, setKey }) => {
      setKey(before.entries[0].id, other(first.key));
      setKey(before.entries[1].id, other(second.key));
    });
    expect(setlist.entries[0].key).toBe(other(first.key));
    expect(setlist.entries[1].key).toBe(other(second.key));
  });

  it("keeps a change made after a saved one", () => {
    const [first, second] = LIST.songs;
    const saved = serializeKeyPicks(LIST_ID, { [`chart:${first.slug}`]: other(first.key) });
    const setlist = render(saved, ({ setlist: before, setKey }) => setKey(before.entries[1].id, other(second.key)));
    expect(setlist.entries[0].key).toBe(other(first.key));
    expect(setlist.entries[1].key).toBe(other(second.key));
  });
});
