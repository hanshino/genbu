import Database from "better-sqlite3";

// 玩家資料獨立於唯讀遊戲資料；避免 HMR 重複建立連線。
const globalDb = globalThis as typeof globalThis & {
  _userDb?: Database.Database;
};

// 後來才加的欄位。CREATE TABLE IF NOT EXISTS 對既有的表什麼都不做，
// 所以開連線時自己比對一次；全部可為 NULL，舊資料不用回填（NULL 就是「沒填」）。
const PRICE_REPORT_COLUMNS: readonly [string, string][] = [
  ["awaken", "INTEGER"],
  ["bind_left", "INTEGER"],
  ["bind_expand", "INTEGER"],
  ["enhance", "TEXT"],
];
const MARKET_SCAN_COLUMNS: readonly [string, string][] = [["stage", "INTEGER"]];
const USER_COLUMNS: readonly [string, string][] = [["alerts_paused", "INTEGER"]];

function addMissingColumns(
  db: Database.Database,
  table: string,
  columns: readonly [string, string][],
): void {
  const existing = new Set(
    (db.pragma(`table_info(${table})`) as { name: string }[]).map((column) => column.name),
  );
  for (const [name, type] of columns) {
    if (!existing.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }
}

export function getUserDb(): Database.Database {
  if (!globalDb._userDb) {
    const db = new Database(process.env.GENBU_USER_DB_PATH || "/app/data/genbu-user.sqlite", {
      fileMustExist: false,
    });
    try {
      db.pragma("journal_mode = WAL");
      db.exec(`CREATE TABLE IF NOT EXISTS users (
        sub TEXT PRIMARY KEY,
        nickname TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`);
      addMissingColumns(db, "users", USER_COLUMNS);
      db.exec(`CREATE TABLE IF NOT EXISTS price_reports (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        item_id    INTEGER NOT NULL,
        server     TEXT NOT NULL,
        currency   TEXT NOT NULL,
        amount     INTEGER NOT NULL,
        author_sub TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`);
      db.exec(`CREATE INDEX IF NOT EXISTS idx_price_reports_item ON price_reports(item_id)`);
      addMissingColumns(db, "price_reports", PRICE_REPORT_COLUMNS);
      db.exec(`CREATE TABLE IF NOT EXISTS votes (
        report_id INTEGER NOT NULL,
        voter_sub TEXT NOT NULL,
        value     INTEGER NOT NULL,
        PRIMARY KEY (report_id, voter_sub)
      )`);
      db.exec(`CREATE TABLE IF NOT EXISTS market_scans (
        scan_id INTEGER PRIMARY KEY,
        server TEXT NOT NULL,
        started REAL NOT NULL,
        ended REAL,
        item_count INTEGER NOT NULL,
        received_at INTEGER NOT NULL,
        stage INTEGER
      )`);
      addMissingColumns(db, "market_scans", MARKET_SCAN_COLUMNS);
      db.exec(`CREATE TABLE IF NOT EXISTS market_listings (
        scan_id INTEGER NOT NULL,
        owner_hash TEXT NOT NULL,
        item_id INTEGER NOT NULL,
        price INTEGER NOT NULL,
        count INTEGER NOT NULL,
        strengthen INTEGER NOT NULL,
        data TEXT
      )`);
      db.exec(`CREATE INDEX IF NOT EXISTS idx_market_listings_item ON market_listings(item_id)`);
      db.exec(`CREATE INDEX IF NOT EXISTS idx_market_listings_scan ON market_listings(scan_id)`);
      // 攤位：owner_hash 與 market_listings 同一種雜湊，同一次掃描內用 (scan_id, owner_hash) 對回商品。
      db.exec(`CREATE TABLE IF NOT EXISTS market_stalls (
        scan_id INTEGER NOT NULL,
        owner_hash TEXT NOT NULL,
        name TEXT,
        sign TEXT NOT NULL,
        x INTEGER,
        y INTEGER,
        PRIMARY KEY (scan_id, owner_hash)
      )`);
      // 市集每日彙總（永久保留，原始掛單只留 30 天）。day 是台灣時間的日序，見 market-trend.ts。
      // market_days 記「那天有掃描」，才分得出沒人賣和沒掃描；market_trend_items 是達標過的道具。
      db.exec(`CREATE TABLE IF NOT EXISTS market_days (
        server TEXT NOT NULL,
        day INTEGER NOT NULL,
        PRIMARY KEY (server, day)
      ) WITHOUT ROWID`);
      db.exec(`CREATE TABLE IF NOT EXISTS market_daily (
        server TEXT NOT NULL,
        item_id INTEGER NOT NULL,
        day INTEGER NOT NULL,
        price INTEGER NOT NULL,
        low INTEGER NOT NULL,
        high INTEGER NOT NULL,
        stalls INTEGER NOT NULL,
        PRIMARY KEY (server, item_id, day)
      ) WITHOUT ROWID`);
      db.exec(`CREATE INDEX IF NOT EXISTS idx_market_daily_day ON market_daily(server, day)`);
      db.exec(`CREATE TABLE IF NOT EXISTS market_daily_sellers (
        server TEXT NOT NULL,
        item_id INTEGER NOT NULL,
        day INTEGER NOT NULL,
        seller TEXT NOT NULL,
        PRIMARY KEY (server, item_id, day, seller)
      ) WITHOUT ROWID`);
      db.exec(`CREATE TABLE IF NOT EXISTS market_trend_items (
        server TEXT NOT NULL,
        item_id INTEGER NOT NULL,
        day INTEGER NOT NULL,
        PRIMARY KEY (server, item_id)
      ) WITHOUT ROWID`);
      // 放置掛機存檔：state 是版本化 JSON（見 src/lib/idle/types.ts），之後的階段只加欄位、用 version 判斷。
      db.exec(`CREATE TABLE IF NOT EXISTS idle_saves (
        sub TEXT PRIMARY KEY,
        version INTEGER NOT NULL,
        state TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )`);
      // 到價通知：seen 記「這位玩家已經知道這攤主開這個價」，降價才再通知；seller 是攤主名稱的雜湊。
      db.exec(`CREATE TABLE IF NOT EXISTS price_alerts (
        sub TEXT NOT NULL,
        server TEXT NOT NULL,
        item_id INTEGER NOT NULL,
        price INTEGER NOT NULL,
        include_modified INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        notified_at INTEGER,
        PRIMARY KEY (sub, server, item_id)
      ) WITHOUT ROWID`);
      db.exec(`CREATE TABLE IF NOT EXISTS price_alert_seen (
        sub TEXT NOT NULL,
        server TEXT NOT NULL,
        item_id INTEGER NOT NULL,
        seller TEXT NOT NULL,
        price INTEGER NOT NULL,
        seen_at INTEGER NOT NULL,
        PRIMARY KEY (sub, server, item_id, seller)
      ) WITHOUT ROWID`);
      // LINE 官方帳號每月已用則數（月份以 GMT+9 計）。
      db.exec(`CREATE TABLE IF NOT EXISTS line_usage (
        month TEXT PRIMARY KEY,
        used INTEGER NOT NULL
      ) WITHOUT ROWID`);
      globalDb._userDb = db;
    } catch (error) {
      db.close();
      throw error;
    }
  }
  return globalDb._userDb;
}
