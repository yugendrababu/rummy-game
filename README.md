# LAN Indian 13-Card Rummy

Private LAN-only Indian Rummy desktop host with browser clients, SQLite ledger, Socket.IO multiplayer, React UI, and Electron packaging.

This project is for private entertainment and score/ledger tracking only. It intentionally has no real-money gambling, betting, wallet, payment gateway, chip purchase, cash prize, or public matchmaking feature.

## Stack

- Backend: Node.js, Express, Socket.IO
- Frontend: React, Vite, Tailwind CSS, Framer Motion
- Database: SQLite through `better-sqlite3`
- Exports: CSV, PDFKit PDF, ExcelJS XLSX
- Desktop wrapper: Electron

## Install

```bash
cd rummy-game
npm install
```

## Run During Development

Terminal 1:

```bash
npm run server
```

Terminal 2:

```bash
npm run client
```

Terminal 3:

```bash
npm run electron
```

The admin password defaults to:

```text
admin123
```

Set your own password (works on any start, also changes an existing one; PowerShell):

```powershell
$env:ADMIN_PASSWORD = "your-local-password"
npm run server
```

## LAN Access

Start the backend on the host Windows desktop:

```bash
npm run server
```

The server prints LAN URLs such as:

```text
http://192.168.1.10:3000
```

Players on the same Wi-Fi/LAN open that URL in a phone, tablet, or laptop browser. Windows Firewall may ask for permission for Node.js; allow private network access.

For production-style LAN use:

```bash
npm run build
npm run server
```

Then browse to `http://HOST-IP:3000`.

## Gameplay Flow

1. Host opens Admin, logs in, creates a game with players, rounds, decks, joker/drop rules, maximum points, and optional timer value.
2. Host shares the 4-letter game code (or the join link) and LAN URL.
3. Each player opens Play, enters a nickname, confirms they are 18 or older, and types the game code.
4. A host who also plays joins from Play too, and can deal, pause and start the next round from the table.
5. Host waits until the Admin dashboard shows the required player count, then starts the game.
6. Server shuffles, selects wild joker, deals 13 cards, and sends each player only their own hand.
7. Players draw, discard, group, drop, and declare. Server validates every move.
8. Round scores and ledger entries are stored in SQLite.
9. Ledger can be exported as CSV, PDF, or Excel.

## Important Socket Events

Implemented:

- `player:register`
- `player:join`
- `game:create`
- `game:start`
- `game:state`
- `card:drawClosed`
- `card:drawOpen`
- `card:discard`
- `card:group`
- `player:drop`
- `player:declare`
- `declaration:validate`
- `round:end`
- `ledger:update`
- `game:end`
- `player:disconnect`
- `player:reconnect`

Admin control events also implemented:

- `game:pause`
- `game:reset`

## Database

SQLite file:

```text
backend/data/rummy.sqlite
```

Tables:

- `users`
- `game_sessions`
- `players_in_session`
- `rounds`
- `round_scores`
- `ledger_entries`
- `moves_history`
- `admin_settings`

## Electron Packaging

Build the React frontend and create a Windows installer:

```bash
npm run dist
```

The packaged app starts the bundled backend locally and opens the host dashboard. Other players still connect through the host IP on port `3000`.

## Notes

- Shuffle, deal, joker selection, move validation, declaration validation, score calculation, and ledger writes happen on the server.
- Other players' cards are never sent to a client.
- The admin dashboard shows player status and card counts, not private hands. Players see their cards on their own Table page.
- Reconnect is supported by stored user/session data and Socket.IO room reassignment.
- Rules validation supports pure sequences, impure sequences, sets, printed jokers, wild jokers, wrong declaration penalty, first drop, middle drop, and max points cap.
