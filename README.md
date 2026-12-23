# My Daily Frog

A notebook and planner for phones, tablets and the browser. Draw and write on real pages, record a lecture and have it
written down, and ask Pip, the frog, to explain something, draw a diagram, or look things up on the web. Everything Pip
makes can go straight onto the page.

The planner starts each day with its frog: the hardest task, done first. Type "Essay draft Friday 3pm" and it lands on
the right day, see a week or a month at once, get reminders, and let Pip turn "My exam is on the 30th" into a plan. Every
day can have a page of its own in a notebook.

![The shelf](docs/shelf.png)
![A page with Ask Pip](docs/editor.png)
![A day in the planner](docs/planner.png)

It comes in two parts:

- **The app** (`apps/mobile`): React Native with Expo. One code base for iOS, Android and the browser. Phones and tablets
  keep the planner and recent notebooks, so you can read, write and plan without a connection.
- **The server** (`apps/server`): Node with SQLite. Keeps accounts, notebooks and planners, keeps everybody in step while
  they write together, talks to the AI services, and serves the browser version of the app.

## Run it on your computer

You need [Node](https://nodejs.org) 22.13 or newer.

```bash
npm install
npm run demo
npm run dev
```

`npm run demo` is optional. It fills a shelf with ten example notebooks and a week in the planner for
`jules@example.com`, and starts that account over each time you run it.

`npm run dev` starts the server and Expo. Press `w` for the browser, or scan the QR code with
[Expo Go](https://expo.dev/go) on a phone or tablet in the same network. Then sign in with any email address. As long as
the server cannot send email, it shows the code right in the app.

### Wake up Pip

Copy `.env.example` to `.env`, add a key, and start `npm run dev` again.

| Key | What works |
| --- | --- |
| `OPENROUTER_API_KEY` | Pip, web research and voice notes |
| `ANTHROPIC_API_KEY` | Pip and web research |
| `OPENAI_API_KEY` | Voice notes |

Instead of an Anthropic key you can sign in on your own computer and set `PIP_PROVIDER=anthropic`:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

Everybody gets 60 questions and 180 recorded minutes per day. You can change that in `.env`.

### Reminders

Phones and tablets remind you themselves, also without a connection and while the app is closed. They know what is in the
planner from the last time the app was open. A browser can only remind you while the app is open in a tab.

## Put it online

One container holds the server and the browser version. It keeps everything in `/data`, so that folder has to be on a
volume.

```bash
docker build -t my-daily-frog .
docker run -p 8787:8787 -v frog:/data --env-file .env -e PUBLIC_URL=https://frog.example.com my-daily-frog
```

On [Railway](https://railway.com), create a service from this repository, attach a volume at `/data`, and add a domain.
`railway.json` does the rest.

Set these before you let people in:

- `PUBLIC_URL`, the address people open. Railway fills it in.
- `RESEND_API_KEY` or `SMTP_URL`, and `MAIL_FROM`. Outside of development, codes are only sent by email.
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` if you want "Continue with Google". Register
  `<PUBLIC_URL>/api/auth/google/callback` as the redirect address.
- `SIGNUPS=closed` if it is only for you and the people you invite.

Without Docker: `npm ci && npm run build && NODE_ENV=production npm start`.

To back up, copy the data folder while the server is stopped. It holds the database and all uploaded files.

## Build the phone and tablet apps

The apps need to know your server. Set its address once, then let Expo build:

```bash
cd apps/mobile
npx eas-cli init
npx eas-cli env:set --name EXPO_PUBLIC_SERVER_URL --value https://frog.example.com --environment production --visibility plaintext
npx eas-cli build --platform all --profile production
```

- `eas init` also makes push notifications possible, so that Pip can tell you about a finished task while the app is
  closed. Android needs a [Firebase key](https://docs.expo.dev/push-notifications/fcm-credentials/) for that as well.
- The app id is `com.mydailyfrog.app`. Change it in `apps/mobile/app.json` before the first release if you want another.
- To build on your own computer instead, run `npx expo run:ios` or `npx expo run:android` in `apps/mobile`.

## Keep notebooks on a server of your own

People can use your app and still keep their notebooks at home: **Settings → Connect your own server** asks for an
address and an access token. The other side is this same server. Give it an owner, and make a token:

```bash
npm run token -- you@example.com
```

In the container that is `node apps/server/dist/token.js you@example.com`. You can also choose the token yourself, with
`OWNER_EMAIL` and `OWNER_ACCESS_TOKEN`.

The address has to start with `https://`, except in your own network, such as `http://192.168.1.20:8787`. The browser
version only connects to `https://` addresses once it is served over `https://` itself.

## Test it

```bash
npm run typecheck
npm test
npm run e2e
```

`npm run e2e` builds everything and uses the finished app in a real browser, with a stand-in for the AI services. The
first time, get the browser with `npx playwright install chromium`.

## Where things are

| Folder | What is in it |
| --- | --- |
| `packages/core` | What the app and the server share: pages and their elements, the 52 paper templates, covers, line breaking, the drawing of a page as simple shapes, and what falls on which day in the planner |
| `apps/mobile/src/app` | Screens and their addresses |
| `apps/mobile/src/data` | Notebooks and the planner on the device, sync, and the connection to the server |
| `apps/mobile/src/editor` | The page: ink, tools, selection, zoom |
| `apps/mobile/src/planner` | The planner: day, week and month |
| `apps/mobile/src/panels` | Ask Pip, Plan with Pip, and voice notes |
| `apps/server/src` | Accounts, notebooks, planners, live updates, Pip, transcription, schedules, export |
| `e2e` | Browser tests, and the stand-in for the AI services |

`CLAUDE.md` explains how the parts work together and what to watch out for when changing them.

## Credits

Fonts: Fraunces, DM Sans and Caveat (SIL Open Font License), and DejaVu. Emoji in exported pages: graphics from
[Twemoji](https://github.com/jdecked/twemoji), licensed under
[CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/).
