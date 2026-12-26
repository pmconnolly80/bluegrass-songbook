# 0014 Hook tests run on a simulated page

Status: Accepted
Date recorded: 2026-12-24
Carried by: [issue #10](https://github.com/pmconnolly80/bluegrass-songbook/issues/10), delivered by [pull request #75](https://github.com/pmconnolly80/bluegrass-songbook/pull/75)

## Context

The tests run without a page: Vitest in Node, with each screen drawn once to markup. That
cannot run a hook's effects or deliver the browser's events. When #10 made a tab listen for
another tab's changes, the lines that do the listening, and the rule that a tab never
writes back what it heard, were run by no test. Deleting them passed every check, and the
rule matters: a tab left on last week's list reads this week's record as none, and if it
answered, the other tab would answer in turn for as long as both stayed open.

Three ways were weighed. Leave it to the one-time check in a real browser: that proves it
once, not on every change. `react-test-renderer`: React's own, two new packages, but React
itself prints that it is deprecated. A simulated browser: `happy-dom` (7 lock entries) or
`jsdom` (about 19 direct dependencies, not tried), the two Vitest supports. The risk register
lists a compromised dependency as Medium likelihood and High impact
([risks](../risks.md)); a test tool never ships, but it runs on the maintainer's machine and
in CI.

## Decision

Add `happy-dom` as a dev dependency, used only by a test file that opts in with
`// @vitest-environment happy-dom` on its first line. Every other file stays in Node. The
first file to opt in is `src/hooks/tabSync.test.tsx`, which runs the capo and key hooks on a
simulated page with real storage events. The tests check what is in `localStorage`, not a
spy on its methods: under `happy-dom` a spy on `Storage.prototype.setItem` passed in a full
run and failed alone.

The maintainer asked for this record and, on 2026-12-24, that a decision record be written
every time a dependency is added.

## Consequences

- The listening lines and the never-write-back rule are now tested: removing either makes
  tests fail, which was checked by removing each in turn.
- The tool is never shipped; the built page and its size are unchanged. It adds `happy-dom`
  and six packages (`ws`, `entities`, `whatwg-mimetype`, `buffer-image-size` and two
  `@types`), all MIT or BSD-2, none with install scripts. `npm audit` found nothing on
  2026-12-24. npm lists one maintainer for `happy-dom`.
- A simulated browser can fetch and run scripts if a test asks it to. None of ours does,
  and the page's own promise of no network calls
  ([0002](0002-no-accounts-and-no-network-calls.md)) is about the shipped page, which
  these tests do not loosen.
- Dependabot watches it: minor and patch updates join the weekly group after the 7-day
  cooldown, and a new major version arrives on its own.
- Writing a test that needs a page is cheap now, so the rest of the screens could be tested
  the same way. That is not part of this decision.

## Revisit when

`happy-dom` is no longer maintained, a flaw in it cannot be fixed by an update, or a test
needs something it lacks (then weigh `jsdom`). Also if more than a few files opt in, when
making it the default environment is worth asking.
