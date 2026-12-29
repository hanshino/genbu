# Genbu - TTHOL Game Database Website

## Project Overview

A game information website for "武林同萌傳" (TTHOL), providing item queries, equipment comparison tools, and dungeon puzzle solvers. Data comes from a SQLite database (`tthol.sqlite`).

Reference project: `../tthol-line-bot` — the LINE bot version with similar features.

## Tech Stack

- **Framework:** Next.js (App Router)
- **Language:** TypeScript
- **Styling:** Tailwind CSS + shadcn/ui
- **Database:** SQLite via better-sqlite3 (server-side, read-only)
- **Deployment:** GitHub Actions publishes an ARM64 Docker image to GHCR; the EC2 host uses a pull-based deploy. The SQLite runtime mount is independent from the image.

## Project Structure

```
genbu/
├── src/
│   ├── app/          # Next.js App Router pages
│   ├── components/   # React components
│   ├── lib/          # Utilities, DB access, types
│   └── configs/      # Weighted formulas, constants
├── public/           # Static assets
├── tthol.sqlite      # Game database (read-only; not in git — `npm run db:pull`)
├── db.lock.json      # Pins which GitHub Release holds the DB for this commit
├── Dockerfile
└── CLAUDE.md
```

## Development Commands

```bash
npm run dev       # Start dev server
npm run build     # Production build
npm run lint      # ESLint
npm test          # Vitest (run once)
npm run typecheck # tsc --noEmit
```

## Database

- `tthol.sqlite` is read-only game data, do NOT modify it
- It is not tracked by git: the file lives as a GitHub Release asset (`db-YYYY-MM-DD` prerelease) and `db.lock.json` pins tag + sha256. Fresh clone → `npm run db:pull`. New DB → `npm run changelog -- <version>`, `npm run db:publish`, then commit `db.lock.json` + changelog JSON (publish before push, or CI can't download it)
- Access via better-sqlite3 in Server Components / Route Handlers only
- 隨機禮盒的內容：客戶端有表的用 `mystery_box_items`，沒有的用官方公告的機率 `src/data/official-box-odds.json`（`npm run sync:boxes` 從 `../tthol-emulator` 產生，不要手改；emulator 更新 `shop-boxes.json` 或換新 DB 後重跑）
- 商城現在賣哪些隨機禮盒：`src/data/shop-sale.json`，同一個 `npm run sync:boxes` 從 `../tthol-core/go/gamedata/shopcity.json`（客戶端 shopcity.ini）產生；每次改版後重跑，不然「販售中」會過期
- 禮盒推出年份：`src/data/box-years.json`，也由 `npm run sync:boxes` 產生（來源是官方公告日期）；查不到就不顯示，不要用編號推估
- 排行榜的取得標籤（商城、成就商店、兌換、掉落…）由 `src/lib/queries/obtain.ts` 從客戶端資料推出來：兌換、合成要連材料都拿得到才算。客戶端沒記、但實際拿得到的來源寫在該檔的 `KNOWN_*`
- 有煉化次數（`compound_number > 0`）的中飾是儲值活動名次獎勵：排行預設不列（`topup=1` 才列），建議配置也不挑。左飾、右飾不適用
- 活動時間、每日副本清單是人工整理的：`src/lib/event-schedule.ts`（改了要更新 `SCHEDULE_CHECKED_ON`）、`src/lib/daily-dungeons.ts`；`/daily` 的場景圖由 `scripts/event-scenes/build.mjs` 產生
- 猜謎題庫 `src/data/quiz-bank.json`：有 `o`（其他選項）的才是官方服近期實際出過、確認過答案的題目
- 市集擺攤掃描資料（tthol-headless 的 `market.db`）的結構與讀法見 `docs/market-db.md`
- Key tables: items (13k), magic (6k), item_rand (5k), npc (5k), strong_formula (4k), monsters (3k), hero (84), hero_connect (75)

## Conventions

- Use Traditional Chinese (zh-tw) for all user-facing text
- Follow Next.js App Router patterns (Server Components by default, 'use client' only when needed)
- Keep components small and focused
- Avoid unnecessary secondary labels and descriptions. Let the layout do the explaining.

### UI Components: shadcn-first, hand-roll last resort

Before writing any custom markup for a UI element, go through this decision order:

1. **Check `src/components/ui/`** for an existing shadcn primitive (list the directory; it grows).
2. **Check `@base-ui/react`** (already installed via shadcn) for primitives not wrapped there yet
   (e.g. `Menu`, `Switch`).
   Wrap them as shadcn components under `src/components/ui/` so they're reusable.
3. **Check `lucide-react`** for icons — never use Unicode glyphs (`×`, `▾`, `✓`) or emojis.
4. **Only hand-roll if** (a) no shadcn primitive fits AND (b) no base-ui primitive fits,
   OR forcing one would require overriding so much that the semantic becomes wrong.
5. **When hand-rolling**, match the visual vocabulary of nearby shadcn primitives:
   `rounded-md` / `rounded-lg`, `border-border/60`, `bg-card`, `text-muted-foreground`,
   `hover:bg-muted/50`, focus-visible ring via `ring-ring`.

Rule of thumb: if you catch yourself writing `<table>`, `<ul class="...dropdown...">`,
`<span class="...pill/chip...">`, or `<button>×</button>` by hand — stop and go back to
step 1. These have shadcn/base-ui equivalents.

## Roadmaps

Plans and roadmaps live in `docs/plans/` and `docs/roadmaps/`.
