# My Daily Frog

Notebook app (Expo / React Native, iOS + Android + browser) with its own server (Node, Hono, SQLite). The product is
called "My Daily Frog", its frog and assistant is called "Pip". README.md covers running, deploying and store builds.

## Commands

```bash
npm run dev                        # server on 8787 and Expo; -- --web opens the browser
npm run typecheck                  # all workspaces
npm test                           # unit tests, Node's own test runner
npm test -w @frog/server           # one workspace: @frog/core, @frog/server, @frog/mobile
npm run e2e                        # builds, then tests the finished app in a browser
npm run e2e -- share --no-build    # one file, with the last build
```

To work on Pip or voice notes without a key, start the stand-in: `node e2e/stand-in.mjs 8790`. Its header shows the
settings that point the server at it.

## How it fits together

**One way to draw.** `packages/core` turns pages, elements, paper templates and covers into plain shapes (`Prim[]`).
It also breaks lines, so text wraps the same everywhere. Four painters draw those shapes:

| Where | Painter |
| --- | --- |
| Page in a browser | `editor/Surface.web.tsx`, SVG |
| Page on a phone or tablet | `editor/Surface.tsx`, Skia |
| Covers and page previews | `draw/Prims.tsx`, react-native-svg |
| Exported PNG and PDF | `apps/server/src/render.ts` (resvg), `pdf.ts` (pdf-lib) |

Our fonts have Latin and Cyrillic letters. For other scripts, `textRuns` in core reserves a width and the system of the
device picks a font. The server has no such help: `words.ts` picks the fonts there and turns words into shapes (HarfBuzz).

A new kind of element or shape has to be added to all four. A page is 1190 × 1540 units, whatever the screen.

**Edits are local first.** `data/notebook.ts` applies an edit, stores it on the device, and sends it later. It remembers
only *what* changed and always sends the latest version; per page and element the newest `updatedAt` wins. The server
raises the notebook's `rev` with every change and sends it over the socket (`LiveEvent` in `core/src/api.ts`); devices
then pull `changes?since=rev`. A change of rights does not raise `rev`, it has its own event (`access`).

Pictures are files with an id of their own. `data/files.ts` keeps those that were not sent yet, and copies of the others.
Phones also fetch recent notebooks before somebody opens them (`fetchAhead` in `data/library.ts`). After signing out,
nothing of that may be stored anymore.

**Two places for notebooks.** `cloud` is the server somebody signs in to, `own` is a server they connected with an
access token. Code that talks to a server gets a `Remote` for the place of the notebook. Never assume `cloud`.

**Pip** (`apps/server/src/pip.ts`, `prompts.ts`) answers in text and can call one tool, `propose_page`. The result is a
`Draft`; `core/src/draft.ts` lays it out. The app shows it as a card, and nothing lands on a page until somebody adds
it. Scheduled tasks are the exception: they write a new page.

## Things to know before changing something

- `*.web.ts(x)` next to a file replaces it in the browser. Keep the exports the same.
- Native modules have to run in Expo Go. Check that before adding one.
- On phones, `lib/kv.ts` is the only thing that opens the database. `expo-sqlite/kv-store` opens a second connection for
  every write, and one of two writes at the same time fails with "database is locked".
- Expo decides the versions of React, React Native and everything native, `react-native-web` included. Upgrade with
  `npx expo install --fix` in `apps/mobile`, not one by one.
- Reanimated only follows shared values that a worklet captures by name. Write `const { tx } = camera` first, not
  `camera.tx.value` inside.
- On phones, a shared value that was just written cannot be read back in the same moment, `camera.stage.value` for example.
  In a browser it can, so the browser tests do not notice. Keep a copy for JavaScript, like `camera.room`.
- In react-native-svg every shape is a native view of its own, so a page of handwriting would be a thousand of them.
  `Prims` joins neighbors that look the same (`joinPaths` in core). Draw many small things in one color, one after another.
- `entering` of Reanimated hides a view until its animation runs, and on Android the view can stay hidden. Things come up
  with CSS animations (`animationName`, see `ui/Overlays.tsx`).
- Nothing makes room for the on-screen keyboard by itself. Whatever has a text field and reaches the lower edge of the
  window uses `useCovered` (`lib/keyboard.ts`).
- On Android, a text field that takes the place of another one loses the keyboard: it closes for the old field after it
  opened for the new one. Keep one field and change what it asks for, as in `shelf/SignIn.tsx`.
- `TextInput` in the browser stops key events from bubbling. Listeners on the document use the capture phase
  (`useKeys` in `lib/hooks.ts`).
- Any scrolling in a browser closes the keyboard with `keyboardDismissMode="on-drag"`. Use `DISMISS_KEYBOARD`.
- Dialogs and menus are opened with `openDialog` / `openMenu` (`ui/overlay.ts`), never with React Native's `Modal`.
- Database changes: add an entry to `MIGRATIONS` in `apps/server/src/db.ts`, never edit an old one.
- The server refuses with `new Refusal(status, 'What the person can do now.', 'code')`. The app shows that text as it is.
- Server settings are read in `env.ts` only. Add new ones to `.env.example`.

## Style

- Text people see: short, plain American English, says what to do next. The only exclamation mark is in
  the greeting on the shelf.
- Colors, fonts and radii come from `core/src/theme.ts` and `apps/mobile/src/ui`.
- Three layouts (`useLayout`): wide from 1100, medium from 700, compact below that or below 480 high. Check all three.
  `e2e/layout.test.mjs` looks for words that do not fit. New screens and dialogs belong in there.
- Everything that can be pressed has a name for screen readers; the browser tests find things by those names.
- Tests describe what somebody experiences ("changes made without a connection are sent later"), not functions.
