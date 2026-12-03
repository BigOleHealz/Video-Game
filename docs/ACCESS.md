# Invite code and the /preview lobby

## Access code (`GAME_ACCESS_CODE`)

Set `GAME_ACCESS_CODE` on the server (Render: the `game-server` service, Environment) and the game becomes invite-only. Unset or blank leaves it open, which is also how local runs and the e2e servers work.

- The home screen's Play (and Join, New room, a friend's invite) asks for the code once. The server checks it (`POST /api/access`, body = the code), and the browser remembers it (`localStorage` key `access-code`).
- The server enforces it on every WebSocket too (`/ws?code=`, bare `/ws` included), closing with `ACCESS_CODE_CLOSE` (4009, `shared/src/access-close.ts`) when it is missing or wrong. A saved code that stopped working is forgotten and the prompt comes back, so changing the value on Render signs everyone out of play until they enter the new one.
- A wrong guess counts against the caller's address: ten a minute, then refused for the rest of that minute (`server/src/access-code.ts`).
- The value is never logged. The server prints only "Access code required."
- Static files, `/healthz`, `/api/rooms` and the link-preview tags stay public.

## /preview

`/preview` is the lobby for sharing: same look, orbit backdrop and menu music, with Play replaced by "Coming soon". It never opens a socket and never asks the server for rooms, accounts or friends, so it works whether or not the game is open. Browsers block sound until a tap, so it shows a "Tap to listen" button until the music is playing. The server serves `index.html` at `/preview`, so the link preview (`og:` tags) is the same as the main page's.

## Running locally

```
git pull
pnpm install
pnpm assets      # once, and after asset changes
pnpm dev         # http://localhost:5173 (the lobby), http://localhost:5173/preview
```

Locally no code is set, so the game is open. To try the gate: `GAME_ACCESS_CODE=letmein pnpm dev`.
