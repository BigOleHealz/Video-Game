# Online game plan

As of 2026-11-30. This turns the single shared world into an online game: a home screen, rooms with a player cap, Google sign-in with usernames, saved progress, friends with presence, moderation, and later a paid player feature-request pipeline. `docs/PLAN.md` sequences it as the online track (O1 to O5). The rules that current work must follow now are in `CLAUDE.md` under "Online-ready rules".

## Status

O1 has landed. On the server, a room manager (`server/src/room-manager.ts`) runs up to `MAX_ROOMS` rooms (default 2, from the multi-room perf job `server/perf/rooms.ts`) of `ROOM_CAPACITY` in one process on one scheduler. It has quick join, named rooms, `GET /api/rooms`, a 30 s reconnect grace with resume tokens, a deploy drain on `SIGTERM`, and `Room.dispose()` with a leak test. The client has a home screen (Play, room browser, graphics setting; `client/src/home.ts`) and a menu button that leaves to it without a reload. It reconnects with the resume token after drops, reloads into the same room after a deploy or a new build (`client/src/rejoin.ts`, per-tab session storage), and shows a version prompt.

O2 (accounts) is built and runs behind config: with no `SUPABASE_URL` the server has accounts off and everyone plays as a guest, exactly as before. The pieces, all in `server/src/accounts/`:

- `store.ts`: the `Store` interface and `MemoryStore`; `postgres-store.ts` is the same contract over Supabase Postgres (`DATABASE_URL`), with its schema as append-only migrations run at boot and row-level security on every table. `store.test.ts` runs both against one contract (`TEST_DATABASE_URL` for the Postgres run).
- `auth.ts`: checks Supabase access tokens (locally against the project's published keys, or by asking `/auth/v1/user` for legacy shared-secret projects), plus dev tokens (`AUTH_DEV_SECRET`, dev and e2e only, refused alongside `SUPABASE_URL`).
- `service.ts` and `http.ts`: `/api/config`, `/api/me` (GET, DELETE), `/api/username` (check, pick or change: 3 to 16 letters, digits, `_`, unique ignoring case, filtered by `names.ts`, once per 30 days), `/api/ticket`, `/api/admin/role` (owner only, audited) and `/api/dev/sign-in` (dev only). `OWNER_USER_ID` pins the owner; a database `owner` row without it counts as admin.
- `tickets.ts`: HMAC join tickets (`JOIN_SECRET`), 60 s, single use, sent in the Join message. A bad ticket closes with `CloseCode.Unauthorized`; no ticket joins as a guest with a "Guest1234" name.
- `sessions.ts`: one live session per account per server (a second sign-in moves you and the old socket closes with `Replaced`), and the write-behind saver: about 10 s after a change, on leave and on shutdown, versioned so a stale save is refused, never in the tick. A brand-new account starts with the starting cash; after that, saved cash and unlocks (`gear:scuba`) replace it. Kills, deaths and time played add up across sessions.

The Hello carries the player's name and whether they're signed in; the room badge shows the name. The client (`client/src/account.ts`, `account-panel.ts`) loads Supabase's library only when the server has accounts on, and the home screen has the account box: sign in with Google, pick a username (Play waits for it), then cash and stats, change name, sign out and delete account. `/privacy.html` and `/terms.html` are linked from the home screen. `e2e/accounts.spec.ts` drives all of it with dev sign-in.

Not done yet: one session per account across several game servers (needs the directory's presence, O3/O4), a name filter for languages other than English, and rate limits (O4).

### Setting up sign-in (the owner's steps)

1. **Supabase**: create a project in the region nearest the Render service. From the project's API settings copy the Project URL, the anon (publishable) key and the service-role (secret) key. From **Connect**, copy the **Session pooler** connection string and put the database password in it (Render can't reach Supabase's IPv6-only direct connection).
2. **Google Cloud**: create a project, then in Google Auth Platform set up the consent screen (app name, user support email, External audience), and create an OAuth client of type **Web application** with authorized JavaScript origin `https://goy-theft-auto.onrender.com` (plus `http://localhost:5173` for local dev) and authorized redirect URI `https://<project-ref>.supabase.co/auth/v1/callback` (Supabase shows it on its Google provider page). Basic scopes only, so no sensitive-scope review.
3. **Supabase Auth**: enable the Google provider with that client id and secret. In URL Configuration set the Site URL to `https://goy-theft-auto.onrender.com` and add redirect URLs `https://goy-theft-auto.onrender.com/**` and `http://localhost:5173/**`.
4. **Render** (game-server's Environment): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `JOIN_SECRET` (any long random string). The deploy creates the tables.
5. Sign in on the live game, pick a username, then copy your user id from Supabase (Authentication, Users) into `OWNER_USER_ID` on Render.

Rooms have a game mode (`GAME_MODES` in `shared/net/session-codec.ts`): Free Roam (`bay-N`) or Zombie Survival (`zombies-N`). The home screen picks the mode, quick join keeps to it and the room list filters by it. A zombie room plays waves for everyone in it, with no police, traffic or pedestrians; there is no map marker. All modes share `MAX_ROOMS`.

## Where the server was before O1

The good news first: almost all world state already lives on one `Room` object (`packages/server/src/room.ts`), and `shared` holds no module-level mutable state except the Rapier init promise. Rooms are not a rewrite. The single-world assumptions are all in the process wiring and the client boot:

| Assumption | Where | What it costs |
| --- | --- | --- |
| One `Room`, one `FixedLoop`, one socket map per process | `game-server.ts` | Needs a room manager: a map of rooms, each with its members, a stagger for snapshots, and creation and disposal on demand. |
| `/ws` always joins the one room; full means a raw HTTP 403 at upgrade | `game-server.ts` (`maxPlayers` default 16) | Joining has to name a room and carry a ticket. A full room must answer with a reason the client can show. |
| No identity at all: a socket is anonymous, its wire id comes from `Room.nextId` | `game-server.ts`, `room.ts` | Needs accounts, sessions and a join ticket. The wire id stays per-room; the account id is separate. |
| Cash, stats and progress live only in memory | `economy.ts` ("accounts come later") | Every restart wipes everyone. Needs a database and a write-behind save. |
| A dropped socket removes the player at once | `game-server.ts` `close` handler | Phones lose the socket whenever Safari backgrounds the tab (the user tests on iPhone). Needs a reconnect grace period. |
| **Every merge to `main` deploys, and a deploy drops every player** | Render auto-deploy + no drain | Fine for testing, unacceptable once people play. Needs a graceful drain on `SIGTERM` and automatic rejoin. |
| `Room` has no `dispose()` | `room.ts` | A closed room would leak its Rapier world. Needs one disposal path with a leak test before rooms come and go. |
| `/healthz` reports one room; tests and perf reach `server.room` (about 100 call sites) | `game-server.ts`, tests, `perf/` | Keep `server.room` as "the first room" during migration so tests don't churn; add `server.rooms`. |
| The client boots straight into the world from top-level code | `client/src/main.ts` (1,200 lines) | A home screen needs the world to start after a menu and tear down fully when leaving a room, without a page reload. This is the largest single refactor. |

### What a room costs (measured 2026-11-30, unthrottled cloud container)

- An idle room with the full NPC population (traffic, pedestrians, police, sea life) and one standing player: **0.11 ms** mean tick. NPCs are cheap when few players are near them.
- 16 bot players in one room (the `perf/load.ts` run): **2.0 ms** mean tick, p99 4.8 ms. The perf gate assumes Render's 0.5 CPU runs about twice as slow, so roughly 4 ms mean there.
- Memory: about **+0.8 MB heap and +20 MB RSS per room** (Rapier's WASM memory grows and never shrinks). 512 MB holds well over ten rooms. **CPU is the limit, not memory.**

Tick cost scales with players and the NPCs near them, not with the number of rooms. A 0.5 CPU instance has about 16 ms of CPU per 33 ms tick; keeping half of that for snapshots, sockets, GC and Node leaves about 8 ms of simulation. At roughly 0.25 ms per active player on Render, **plan on 2 to 3 rooms of 10 players (about 20 to 30 players) per starter instance.** That is an estimate from one probe; O1 adds a multi-room perf job (3 rooms of 10 bots at 0.5 CPU) that sets the real number before `MAX_ROOMS` is raised.

### N rooms per process, not worker threads

`PLAN.md` said extra rooms would use worker threads. That is wrong for this budget. At 0.5 CPU a worker adds no CPU, costs 30 to 50 MB (its own V8 isolate and Rapier WASM), and adds message passing. The plan is **one process, one scheduler that steps every live room each tick**, with each room's snapshot on a different tick phase so the sends don't land together. Workers become worth it only on a plan with more than one CPU, and even then a second process is simpler.

### Multiple servers on Render

Render's horizontal scaling (several instances of one service) load-balances connections at random, so a client can't be sent to the instance that holds a friend's room. So **each server in the browser is its own Render service with its own URL** (for example `us-east-1`, `eu-1`), each hosting up to `MAX_ROOMS` rooms. One of them, the current `goy-theft-auto` service, is also the **directory**: it serves the home screen and the API, holds presence, and hands out join tickets. Other game services register with it by heartbeat. Until there are more players than one instance holds, **there is only one service and nothing new to pay for.**

## Infrastructure choices

| Need | Choice | Cost | Notes |
| --- | --- | --- | --- |
| Database (accounts, usernames, progress, friends, reports, bans, feature requests) | **Supabase Postgres** (the owner already has an account) | Free, then Pro at about $25 a month | Tables are written **only by the game server**, with the service-role key held in server env. Row-level security is on with no client policies, so the browser's public key can't read or write game data. Free-tier caveats: a project **pauses after about a week with no activity** (it must be resumed from the dashboard, and the game can't sign anyone in meanwhile) and has **500 MB** of database, plenty for accounts and progress. Plan on Pro before public launch, mainly to stop pausing. Prices are from memory; check before choosing. |
| Driver and migrations | `postgres` (porsager) over Supabase's pooled connection string, plain SQL migration files run at boot (or the Supabase CLI) | Free | No ORM. A `Store` interface with an **in-memory implementation** keeps `pnpm dev`, unit tests and e2e running with no database or Supabase project. |
| Google sign-in | **Supabase Auth** with the Google provider: the client signs in with `supabase-js`, then sends its Supabase access token (a JWT) to the directory, which verifies it (Supabase's JWT signing keys, with `jose`) and keys the account by the Supabase user id | Free (50,000 monthly active users on the free tier) | Saves writing our own Google token checks, account linking and refresh. Still needs a Google Cloud OAuth client ID, created by the owner and pasted into Supabase. Without Supabase's paid custom-domain add-on, Google's consent screen names the `<project>.supabase.co` domain rather than the game's. Basic scopes need no sensitive-scope review, but publishing needs a privacy policy and terms URL. **Pick the final game name before Google brand review:** the working title risks rejection. |
| Sessions | Supabase Auth's own session (access and refresh tokens, kept by `supabase-js`) | Free | The game server never trusts the client's claims beyond a verified token; roles and cash come from our tables, not from token metadata the client could influence. |
| Joining a game server | A **join ticket**: the directory signs `{account, username, server, room, expiry 60 s, nonce}` with HMAC (`JOIN_SECRET`, shared by all game services). The client sends it as the first socket message. The game server verifies it without a database call | Free | Guests get tickets too, flagged as guests. Never put tickets in URLs (they end up in logs). |
| Presence | In memory on the directory, fed by each game server's heartbeat (every 5 s: rooms, counts, account ids) | Free | The game servers already know exactly who is where, so they own presence. Supabase Realtime presence is an option for the friends panel later, but it would be a second source of truth and counts against Realtime's free limits. |
| Name filter | `obscenity` (MIT) plus a reserved list | Free | |
| Payments (O5) | Stripe Checkout | 2.9 % + $0.30 per US card charge | See the feature-request section. |

## Features

**Home screen and lobby (O1).** Play (quick join), a room browser (server, region, mode, players `7/10`, ping measured from the client to each server's `/healthz`), settings (quality tier, audio, controls), credits. It is a lightweight page that loads before the world, so the 3D bundle downloads while the player looks at the menu. Leaving a room returns here without a reload.

**Rooms (O1).**
- `ROOM_CAPACITY` (default 10) and `MAX_ROOMS` (default from the multi-room perf job, probably 3) are env knobs per service.
- Rooms are created on demand and disposed after 60 s empty. One room stays warm so the first player doesn't wait.
- Rooms have stable names ("Brickell 1") and a mode, so the separate rooms per mode in `HANDOFF.md` fit the same structure.
- **Quick join** puts the player in the fullest public room that is below its **soft cap** (capacity minus 2). The last two slots are reserved for friends joining someone and for reconnects, so "join my friend" works in a busy room.
- A full room tells the client why, and the browser offers the next room.

**Reconnect and deploys (O1).**
- A dropped player's character stays for a 30 s grace period. Reconnecting with a resume token restores the same entity, position and state. After that it leaves the world.
- On `SIGTERM` (Render sends it when a new deploy is healthy) the server stops taking joins, saves everyone, and sends a restart message. Clients rejoin through the directory, into the room with the same name on the new instance, so groups stay together. World state (destruction, NPCs) resets; saved progress doesn't.
- The client compares the protocol version (`PROTOCOL_VERSION` already exists) and offers a reload when the server is newer.

**Accounts and usernames (O2).**
- Sign in with Google, then choose a username: 3 to 16 characters of letters, digits and underscore, unique ignoring case, passed through the name filter and reserved list, changeable once every 30 days.
- **Guests can play without signing in** (the old game allowed it, and it removes friction while testing). Guests get a random name and nothing is saved. This is a default the owner can reverse.
- One active session per account: logging in elsewhere moves you.
- Each account has a `role` (`player`, `tester`, `admin`, `owner`), default `player`, used for admin access and free feature requests (see O5).
- A privacy policy, terms (13+, given the violence), and a delete-my-account button before public launch.

**Persistence (O2).** Saved: cash, lifetime stats (kills, deaths, time played, heists), unlocks, and later the character's look and owned vehicles. Not saved: position, health, heat, carried weapons (the room resets them). Saves are write-behind: debounced about 10 s after a change, on leave, and on shutdown, batched and async, never inside the tick. Each save carries a version number, and an account can be in only one room at a time, so cash can't be duplicated across rooms.

**Friends and presence (O3).** Search by exact username, send, accept, decline, remove, block. A cap of 200 friends. The friends panel shows offline, in the menu, or in a room, with **Join** when the friend's room has space (counting the reserved slots) and the friend allows joins (a setting: anyone, friends, invite only). Invites. Later, a party that enters a room together. The panel polls every 15 s at first; a lobby socket for instant invites comes when needed.

**In-room basics (O3).** Name tags over players, the Tab scoreboard from `HANDOFF.md`, an AFK kick after 10 minutes so slots free up. Quick-chat and emotes come before free text chat, because text chat needs filtering, mutes and reports from day one.

**Moderation and safety (O4).** Report a player (a reason plus the server's recent events for that player), mute and block, owner-only admin endpoints behind `ADMIN_TOKEN` for kick, ban (account, plus a hashed IP for repeat offenders) and rename. Rate limits on login, ticket requests and socket connections per IP. The server is authoritative already, which stops most cheats; keep the input limits (`maxPayload`, `MAX_INPUTS_PER_TICK`) tight.

**Servers and regions (O4).** A second game service (and region) is added when one instance is regularly near its cap. It registers with the directory using `JOIN_SECRET` and shows up in the browser. Each one is another paid Render service.

**Character customization (after O2, with M6 or M7).** A look is a small struct in `shared` (body, skin tone, outfit, colours), saved per account and sent in the roster. It depends on the character art pipeline, and 10 different looks in one room must fit the Low tier's memory budget.

## Paid player feature requests (O5)

The idea: a player describes a feature, Claude scopes it and estimates what it costs to build, the player sees a price with a markup, pays, and Claude builds it. Friends get links that skip payment, which doubles as the testing pipeline.

### Honest problems first

1. **The cost estimate is the weak point, and $0.60 is far too low for a real feature.** Small tweaks (a colour, a sign, a sound) might cost a dollar or two of model time. A feature like spearfishing or the estate safes here, with tests, CI iterations and assets, plausibly costs tens of dollars, and the variance between two similar requests is large. This is my estimate, not a measurement; the free testers-only phase exists to measure it. So **price by tier with a hard compute cap per tier**, not by a per-request estimate.
2. **The real bottleneck is the owner, not Claude.** Every request needs a yes or no, a review of the result and a merge. At $5 a feature, Stripe's fee alone is about $0.45, and your review time is the largest cost. Price for that.
3. **Requests are untrusted input to an agent with write access to the repo.** Prompt injection, griefing ("make player X's car explode"), pay-to-win ("give me $1M") and content problems are certain, not hypothetical.
4. **A paid feature lands for everyone.** That is good for the game, but it means a buyer can't own the outcome. Make sure the terms say so: you're paying for the game to gain a feature, not for a private item.

### Pipeline

1. **Submit.** Signed-in accounts only (payments need identity, so this comes after O2). A short form: what, where in the game, why.
2. **Automated triage.** A cheap Claude call with **no tools and no repo access** reads the request as data and returns: a policy verdict (content, pay-to-win, targeting players, out of scope), possible duplicates of earlier requests, a written spec in the game's terms, and a size tier (small, medium, large, or reject).
3. **Owner approval.** An admin page lists triaged requests. The owner approves, edits the spec, or rejects. **Only the owner-approved spec goes to the build agent, never the player's raw text.** This is the main defence against prompt injection.
4. **Quote and pay.** The player sees the tier's price and pays through Stripe Checkout **after approval**, so a rejection never needs a refund. Accounts whose role makes them free (below) skip this step.
5. **Build.** A Claude Code run on its own branch (`feature-request-<id>`) in a sandbox with **no production secrets** (no Stripe, database, Render or Google keys), stopped at the tier's compute cap. CI runs, plus the full suite for anything touching netcode or tests.
6. **Preview and merge.** A preview build (a staging Render service, or Render's pull request previews if the plan allows; check cost) where the owner plays it. The owner merges. CI's rules still apply.
7. **Deliver.** The player is notified and credited in game ("Built for player X").

**Refunds.** Full refund if the build fails or the owner rejects the result. If the budget runs out with part of it working, the owner can ship the part with the player's agreement, or refund. Write the policy into the terms before the first paid request.

**Pricing sketch (numbers to tune from the testers-only phase).** Small $5 (compute cap about $2), medium $15 (cap about $6), large $40 or quoted by the owner. A later option is a crowdfunded bounty: several players pledge toward one feature, and it builds when funded.

**Free requests come from the account's role, not from links.** A shared link leaks and can't be taken back from one person. Instead every account has a `role` (O2):

| Role | Feature requests | Admin page |
| --- | --- | --- |
| `player` (default) | Paid | No |
| `tester` | Free, up to a monthly quota | No |
| `admin` | Free, up to a monthly quota | Moderation (kick, ban, rename) and the request queue |
| `owner` | Free, no quota | Everything, including changing roles |

- Only the owner can change a role, from the admin page (by username). **Revoking a friend means setting them back to `player`.** It takes effect on their next request; nothing else about their account changes.
- The monthly free quota defaults per role (for example 5 for testers) and can be overridden per account with a nullable `free_requests_per_month` column, for cost control. A request over quota falls back to paying.
- Every role change is written to an audit log (who, whom, from, to, when).
- The owner account is set once from an `OWNER_USER_ID` env var (the owner's Supabase user id) at boot, so it can't be granted from the database alone.
- Free requests still go through triage and owner approval; the role only waives payment.
- No invite codes: friends sign in with Google, and the owner promotes their username.

**Running costs.** Stripe 2.9 % + $0.30 per charge (more for international cards), Stripe Tax if you collect sales tax, Claude usage per build (the biggest unknown), GitHub Actions minutes (a full-suite run uses several runners for about 8 minutes, and a private repo's free minutes are limited), and a staging service at about $7 a month if used for previews.

**Legal and policy (not legal advice; confirm with a professional before taking money).** The Stripe account is in your name, and you are responsible for what ships. Terms of sale (no delivery date guarantee, features become part of the game, the refund policy), sales tax, a minimum age for buyers (18, or require a parent), a content policy published next to the form, and the final game name, since Stripe and Google both review the business.

### Phases

- **O5a, testers only (no payments).** Submit, triage, owner approval, sandboxed build, preview, merge, open to accounts with the `tester` role and above. This is the testing pipeline the owner asked for, and it measures what builds really cost.
- **O5b, paid.** Add Stripe Checkout, tiers, refunds and terms, once O5a has priced a dozen or so real builds.

## Decisions for the owner

These have defaults so work doesn't wait, but they are yours:

1. **Database and sign-in:** Supabase (chosen 2026-11-30): free now, Pro (about $25 a month) before public launch so the project never pauses.
2. **Guests:** allowed to play unsaved (recommended), or sign-in required.
3. **Google Cloud project and OAuth client** (pasted into Supabase's Google provider): you create it (needs your Google account), or let a thread do it in your browser.
4. **Final game name** before Google brand review and Stripe.
5. **Extra Render services** for more servers or regions, and for a staging preview: each is paid.
6. **O5 pricing, refund policy and buyer age**, informed by O5a's measured costs.
