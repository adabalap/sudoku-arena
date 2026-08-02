# Frontend tests

```bash
npm ci
npm test          # vitest run
npm run test:watch
```

These exist because the backend suite is structurally blind to an entire class of
bug. The reported "resume lost my progress" fault was a React dependency array —
no server-side test could ever have seen it.

| File | Covers |
| --- | --- |
| `engine.test.ts` | Pure board logic: peers, conflict detection, completion, time formatting. |
| `prefs.test.tsx` | Display preferences: defaults, XL glyph bound, persistence, corrupt-storage recovery. |
| `SoloGame.test.tsx` | Autosave actually firing, mistake counting, undo, reset keeping the clock, pause, save-on-hide, resume-vs-new. |
| `versionCheck.test.tsx` | Update prompts only appear when a reload would actually help — no nagging a user who is already current. |
| `layout.test.tsx` | Panel rows can shrink (no forced horizontal overflow), presence shown in words, empty states explained. |
| `GroupGame.test.tsx` | Every action control present and functional, undo/hint no longer no-ops, check highlighting, reset keeping the clock, cross-game event isolation, periodic persistence. |

## These tests are verified to fail on the bugs they guard

Not assumed — checked by reintroducing each bug and confirming a red run:

- **Autosave never fired.** The interval depended on a per-second value, so it was
  destroyed and rebuilt every second. The test advances time *one second at a time*
  so React re-renders between ticks, exactly as in production — advancing 30s in a
  single jump passes even against the broken code, which is worthless as a guard.
- **Group Undo and Hint were wired to empty functions.** Restoring the stubs turns
  both tests red.
- **A permanent, undismissable update banner.** Any version-string difference set
  it off, so a user already on the newest build was nagged forever — a mismatch
  now also requires a genuinely waiting service worker, or persistence across
  several checks.
- **Horizontal overflow.** `noWrap` text inside a flex row without `min-width: 0`
  refuses to shrink and forces the whole page wider than the viewport, clipping
  content off the right edge.

## Accessibility bugs these tests surfaced

Writing them exposed two real defects, since queries use accessible names:

- Pause and Give-up were icon-only buttons with **no accessible name at all**.
- Action buttons took their name from the tooltip ("Clear everything you've
  entered") rather than the visible label ("Reset"), breaking WCAG *label in name*
  and voice control. Fixed with `describeChild` so the visible label wins.
