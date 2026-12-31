import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.js';

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
const DB_PATH = path.join(DATA_DIR, 'poultry.db');

const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Kolkata';

const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function toLocalDateStr(date = new Date()) {
  const parts = dateFormatter.formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  if (y && m && d) return `${y}-${m}-${d}`;
  const fy = date.getFullYear();
  const fm = String(date.getMonth() + 1).padStart(2, '0');
  const fd = String(date.getDate()).padStart(2, '0');
  return `${fy}-${fm}-${fd}`;
}

export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return toLocalDateStr(dt);
}

export function diffDays(dateStrA, dateStrB) {
  const [y1, m1, d1] = dateStrA.split('-').map(Number);
  const [y2, m2, d2] = dateStrB.split('-').map(Number);
  const dt1 = Date.UTC(y1, m1 - 1, d1);
  const dt2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((dt1 - dt2) / (1000 * 60 * 60 * 24));
}

export function initDatabase() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);

  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS farms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      location TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('worker', 'supervisor', 'owner')),
      phone TEXT DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sheds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      capacity INTEGER NOT NULL DEFAULT 0,
      initial_birds INTEGER NOT NULL DEFAULT 0,
      bird_type TEXT NOT NULL DEFAULT 'Layer',
      breed TEXT DEFAULT '',
      placement_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'rest', 'archived')),
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS shed_assignments (
      shed_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      PRIMARY KEY (shed_id, user_id),
      FOREIGN KEY (shed_id) REFERENCES sheds(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS daily_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shed_id INTEGER NOT NULL,
      log_date TEXT NOT NULL,
      submitted_by INTEGER,
      feed_kg REAL NOT NULL DEFAULT 0,
      feed_type TEXT DEFAULT 'Layer Mash',
      eggs_good INTEGER NOT NULL DEFAULT 0,
      eggs_broken INTEGER NOT NULL DEFAULT 0,
      mortality INTEGER NOT NULL DEFAULT 0,
      vaccine_done INTEGER NOT NULL DEFAULT 0,
      vaccine_schedule_id INTEGER,
      vaccine_name TEXT DEFAULT '',
      vaccine_method TEXT DEFAULT '',
      vaccine_batch TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'flagged')),
      reviewed_by INTEGER,
      reviewed_at TEXT,
      review_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (shed_id, log_date),
      FOREIGN KEY (shed_id) REFERENCES sheds(id) ON DELETE CASCADE,
      FOREIGN KEY (submitted_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS vaccine_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shed_id INTEGER NOT NULL,
      vaccine_name TEXT NOT NULL,
      target_age_days INTEGER,
      due_date TEXT NOT NULL,
      method TEXT NOT NULL DEFAULT 'Drinking Water',
      dose TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'skipped')),
      completed_date TEXT,
      completed_by INTEGER,
      daily_log_id INTEGER,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (shed_id) REFERENCES sheds(id) ON DELETE CASCADE,
      FOREIGN KEY (completed_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (daily_log_id) REFERENCES daily_logs(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS feed_stock_txns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      txn_date TEXT NOT NULL,
      shed_id INTEGER,
      txn_type TEXT NOT NULL CHECK (txn_type IN ('in', 'adjustment')),
      feed_type TEXT NOT NULL DEFAULT 'Layer Mash',
      quantity_kg REAL NOT NULL DEFAULT 0,
      cost_per_kg REAL NOT NULL DEFAULT 0,
      supplier TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      feed_item_id INTEGER,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (shed_id) REFERENCES sheds(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS medicine_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shed_id INTEGER NOT NULL,
      log_date TEXT NOT NULL,
      medicine_name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'medicine' CHECK (category IN ('medicine', 'vitamin', 'supplement', 'dewormer', 'disinfectant')),
      dose TEXT DEFAULT '',
      method TEXT NOT NULL DEFAULT 'Drinking Water',
      duration_days INTEGER NOT NULL DEFAULT 1,
      cost REAL NOT NULL DEFAULT 0,
      reason TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      recorded_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (shed_id) REFERENCES sheds(id) ON DELETE CASCADE,
      FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS feed_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS feed_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES feed_categories(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS daily_log_feeds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      log_id INTEGER NOT NULL,
      feed_item_id INTEGER NOT NULL,
      quantity_kg REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (log_id) REFERENCES daily_logs(id) ON DELETE CASCADE,
      FOREIGN KEY (feed_item_id) REFERENCES feed_items(id) ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_log_feeds_log ON daily_log_feeds(log_id);

    CREATE TABLE IF NOT EXISTS photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL CHECK (entity_type IN ('daily_log', 'feed_stock')),
      entity_id INTEGER NOT NULL,
      photo_kind TEXT NOT NULL DEFAULT 'general' CHECK (photo_kind IN ('egg_trays', 'mortality', 'feed_vehicle', 'feed_slip', 'feed_usage', 'general')),
      file_name TEXT NOT NULL,
      original_name TEXT DEFAULT '',
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      caption TEXT DEFAULT '',
      uploaded_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_photos_entity ON photos(entity_type, entity_id);
    CREATE INDEX IF NOT EXISTS idx_log_feeds_item ON daily_log_feeds(feed_item_id);

    CREATE TABLE IF NOT EXISTS egg_sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_date TEXT NOT NULL,
      shed_id INTEGER,
      quantity_eggs INTEGER NOT NULL DEFAULT 0,
      rate_per_egg REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      buyer_name TEXT DEFAULT '',
      payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'pending')),
      notes TEXT DEFAULT '',
      recorded_by INTEGER,
      edited_at TEXT,
      edited_by INTEGER,
      edit_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (shed_id) REFERENCES sheds(id) ON DELETE SET NULL,
      FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (edited_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_daily_logs_date ON daily_logs(log_date);
    CREATE INDEX IF NOT EXISTS idx_daily_logs_shed_date ON daily_logs(shed_id, log_date);
    CREATE INDEX IF NOT EXISTS idx_vaccines_due_date ON vaccine_schedules(due_date);
    CREATE INDEX IF NOT EXISTS idx_vaccines_shed ON vaccine_schedules(shed_id);
    CREATE INDEX IF NOT EXISTS idx_feed_txns_date ON feed_stock_txns(txn_date);
    CREATE INDEX IF NOT EXISTS idx_medicine_date ON medicine_logs(log_date);
    CREATE INDEX IF NOT EXISTS idx_egg_sales_date ON egg_sales(sale_date);

    CREATE TABLE IF NOT EXISTS daily_rates (
      rate_date TEXT PRIMARY KEY,
      egg_rate_per_tray REAL NOT NULL DEFAULT 0,
      feed_rate_per_kg REAL NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      updated_by INTEGER,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS feed_item_rates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      feed_item_id INTEGER NOT NULL,
      rate_date TEXT NOT NULL,
      rate_per_kg REAL NOT NULL DEFAULT 0,
      updated_by INTEGER,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (feed_item_id, rate_date),
      FOREIGN KEY (feed_item_id) REFERENCES feed_items(id) ON DELETE CASCADE,
      FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_feed_item_rates_lookup ON feed_item_rates(feed_item_id, rate_date);

    CREATE TABLE IF NOT EXISTS feed_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      farm_id INTEGER,
      batch_date TEXT NOT NULL,
      batch_name TEXT NOT NULL DEFAULT 'Mixed Feed',
      total_kg REAL NOT NULL DEFAULT 0,
      total_cost REAL NOT NULL DEFAULT 0,
      cost_per_kg REAL NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (farm_id) REFERENCES farms(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS feed_batch_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id INTEGER NOT NULL,
      feed_item_id INTEGER NOT NULL,
      quantity_kg REAL NOT NULL DEFAULT 0,
      rate_per_kg REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (batch_id) REFERENCES feed_batches(id) ON DELETE CASCADE,
      FOREIGN KEY (feed_item_id) REFERENCES feed_items(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_feed_batches_farm_date ON feed_batches(farm_id, batch_date DESC);
  `);

const SEED_DEMO_DATA = process.env.SEED_DEMO_DATA === 'true';

  migrateSchema(db);
  if (SEED_DEMO_DATA) {
    seedIfEmpty(db);
    ensureHierarchySeeded(db);
    seedExtrasIfEmpty(db);
  } else {
    ensureProductionOwner(db);
    ensureHierarchySeeded(db);
  }
  seedFeedCatalog(db);
  backfillFeedItems(db);
  syncClientFeedCatalog(db);
  if (SEED_DEMO_DATA) {
    seedRatesIfEmpty(db);
  }
  return db;
}

function ensureProductionOwner(db) {
  const ownerCount = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'owner'").get().cnt;
  if (ownerCount > 0) return;

  const name = String(process.env.OWNER_NAME || 'Farm Owner').trim();
  const email = String(process.env.OWNER_EMAIL || 'owner@farm.local').trim().toLowerCase();
  const password = String(process.env.OWNER_PASSWORD || 'owner123');
  const phone = String(process.env.OWNER_PHONE || '').trim();

  db.prepare(
    `INSERT INTO users (name, email, password_hash, role, phone, active, must_change_password)
     VALUES (?, ?, ?, 'owner', ?, 1, 0)`
  ).run(name, email, hashPassword(password), phone);
}

function migrateSchema(db) {
  const existingCols = new Set(
    db.prepare('PRAGMA table_info(daily_logs)').all().map((c) => c.name)
  );
  const newCols = [
    ['opening_birds', 'INTEGER'],
    ['culling', 'INTEGER NOT NULL DEFAULT 0'],
    ['eggs_sold', 'INTEGER NOT NULL DEFAULT 0'],
    ['sale_rate', 'REAL NOT NULL DEFAULT 0'],
    ['sales_value', 'REAL NOT NULL DEFAULT 0'],
    ['buyer_name', "TEXT DEFAULT ''"],
    ['supervisor_remarks', "TEXT DEFAULT ''"],
    ['feed_stage', "TEXT NOT NULL DEFAULT 'layer'"],
  ];
  for (const [col, def] of newCols) {
    if (!existingCols.has(col)) {
      db.exec(`ALTER TABLE daily_logs ADD COLUMN ${col} ${def};`);
    }
  }

  const txnCols = new Set(
    db.prepare('PRAGMA table_info(feed_stock_txns)').all().map((c) => c.name)
  );
  if (!txnCols.has('feed_item_id')) {
    db.exec('ALTER TABLE feed_stock_txns ADD COLUMN feed_item_id INTEGER;');
  }

  const userCols = new Set(
    db.prepare('PRAGMA table_info(users)').all().map((c) => c.name)
  );
  if (!userCols.has('supervisor_id')) {
    db.exec('ALTER TABLE users ADD COLUMN supervisor_id INTEGER;');
  }
  // Ensure seeded supervisor oversees existing sheds and seeded workers report to that supervisor
  if (!userCols.has('must_change_password')) {
    db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;');
  }

  // Simplified workflow: all submitted daily logs are saved directly without a pending/flagged review cycle
  db.exec("UPDATE daily_logs SET status = 'approved', review_note = '' WHERE status IN ('pending', 'flagged');");

  // Add culled_date to sheds so bird age counts automatically until culled
  const shedCols = new Set(
    db.prepare('PRAGMA table_info(sheds)').all().map((c) => c.name)
  );
  if (!shedCols.has('culled_date')) {
    db.exec('ALTER TABLE sheds ADD COLUMN culled_date TEXT;');
  }
  if (!shedCols.has('age_set')) {
    db.exec('ALTER TABLE sheds ADD COLUMN age_set INTEGER NOT NULL DEFAULT 0;');
    // Existing sheds already have placement dates set, so lock age edits for supervisors immediately
    db.exec('UPDATE sheds SET age_set = 1;');
  }

  // Only 2 roles going forward: Supervisor (data entry) and Owner (data storage + rates + profit)
  db.exec("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role = 'worker');");
  db.exec("UPDATE users SET active = 0 WHERE role = 'worker' AND active = 1;");

  // Safely add 'egg_trays' to photos.photo_kind CHECK constraint on existing DBs
  const photosTableSql =
    db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'photos'").get()?.sql || '';
  if (photosTableSql && !photosTableSql.includes("'egg_trays'")) {
    db.exec('BEGIN');
    try {
      db.exec(`
        CREATE TABLE photos_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_type TEXT NOT NULL CHECK (entity_type IN ('daily_log', 'feed_stock')),
          entity_id INTEGER NOT NULL,
          photo_kind TEXT NOT NULL DEFAULT 'general' CHECK (photo_kind IN ('egg_trays', 'mortality', 'feed_vehicle', 'feed_slip', 'feed_usage', 'general')),
          file_name TEXT NOT NULL,
          original_name TEXT DEFAULT '',
          mime_type TEXT NOT NULL,
          size_bytes INTEGER NOT NULL DEFAULT 0,
          caption TEXT DEFAULT '',
          uploaded_by INTEGER,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
        );
        INSERT INTO photos_new (id, entity_type, entity_id, photo_kind, file_name, original_name, mime_type, size_bytes, caption, uploaded_by, created_at)
        SELECT id, entity_type, entity_id, photo_kind, file_name, original_name, mime_type, size_bytes, caption, uploaded_by, created_at FROM photos;
        DROP TABLE photos;
        ALTER TABLE photos_new RENAME TO photos;
        CREATE INDEX IF NOT EXISTS idx_photos_entity ON photos(entity_type, entity_id);
      `);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  // Multi-farm migration: create default farm and backfill farm_id on existing records
  let defaultFarm = db.prepare('SELECT id FROM farms ORDER BY id ASC LIMIT 1').get();
  if (!defaultFarm) {
    const ins = db
      .prepare("INSERT INTO farms (name, code, location, notes, active) VALUES ('Main Farm', 'FARM-01', '', 'Primary poultry farm', 1)")
      .run();
    defaultFarm = { id: Number(ins.lastInsertRowid) };
  }

  const addFarmIdColumn = (table) => {
    const cols = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    if (!cols.has('farm_id')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN farm_id INTEGER;`);
    }
  };
  addFarmIdColumn('sheds');
  addFarmIdColumn('users');
  addFarmIdColumn('feed_stock_txns');
  addFarmIdColumn('egg_sales');

  db.prepare('UPDATE sheds SET farm_id = ? WHERE farm_id IS NULL').run(defaultFarm.id);
  db.prepare("UPDATE users SET farm_id = ? WHERE role = 'supervisor' AND farm_id IS NULL").run(defaultFarm.id);
  db.prepare('UPDATE feed_stock_txns SET farm_id = ? WHERE farm_id IS NULL').run(defaultFarm.id);
  db.prepare('UPDATE egg_sales SET farm_id = ? WHERE farm_id IS NULL').run(defaultFarm.id);

  // Add sort_order column to feed_items so client's exact list order is preserved
  const feedItemCols = new Set(db.prepare('PRAGMA table_info(feed_items)').all().map((c) => c.name));
  if (!feedItemCols.has('sort_order')) {
    db.exec('ALTER TABLE feed_items ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;');
  }

  // Add edit tracking columns to egg_sales
  const saleCols = new Set(db.prepare('PRAGMA table_info(egg_sales)').all().map((c) => c.name));
  if (!saleCols.has('edited_at')) {
    db.exec('ALTER TABLE egg_sales ADD COLUMN edited_at TEXT;');
  }
  if (!saleCols.has('edited_by')) {
    db.exec('ALTER TABLE egg_sales ADD COLUMN edited_by INTEGER;');
  }
  if (!saleCols.has('edit_count')) {
    db.exec('ALTER TABLE egg_sales ADD COLUMN edit_count INTEGER NOT NULL DEFAULT 0;');
  }

  // Rename legacy default seeded sheds to Shed 1..4 without touching custom shed names
  const shedRenames = [
    ['Shed A — North', 'Shed 1'],
    ['Shed B — East', 'Shed 2'],
    ['Shed C — South', 'Shed 3'],
    ['Shed D — West', 'Shed 4'],
  ];
  const renameStmt = db.prepare('UPDATE sheds SET name = ? WHERE name = ?');
  for (const [oldName, newName] of shedRenames) {
    renameStmt.run(newName, oldName);
  }
}

function ensureHierarchySeeded(db) {
  const sup = db.prepare("SELECT id FROM users WHERE role = 'supervisor' ORDER BY id ASC LIMIT 1").get();
  const defaultFarm = db.prepare('SELECT id FROM farms ORDER BY id ASC LIMIT 1').get();
  if (defaultFarm) {
    db.prepare('UPDATE sheds SET farm_id = ? WHERE farm_id IS NULL').run(defaultFarm.id);
    db.prepare("UPDATE users SET farm_id = ? WHERE role = 'supervisor' AND farm_id IS NULL").run(defaultFarm.id);
    db.prepare('UPDATE feed_stock_txns SET farm_id = ? WHERE farm_id IS NULL').run(defaultFarm.id);
    db.prepare('UPDATE egg_sales SET farm_id = ? WHERE farm_id IS NULL').run(defaultFarm.id);
  }
  if (sup) {
    db.prepare("UPDATE users SET supervisor_id = ? WHERE role = 'worker' AND supervisor_id IS NULL").run(sup.id);
    const supAssignCount = db
      .prepare('SELECT COUNT(*) AS cnt FROM shed_assignments WHERE user_id = ?')
      .get(sup.id).cnt;
    if (supAssignCount === 0) {
      const activeSheds = db.prepare("SELECT id FROM sheds WHERE status != 'archived'").all();
      const ins = db.prepare('INSERT OR IGNORE INTO shed_assignments (shed_id, user_id) VALUES (?, ?)');
      for (const sh of activeSheds) ins.run(sh.id, sup.id);
    }
  }
}

function seedExtrasIfEmpty(db) {
  const owner = db.prepare("SELECT id FROM users WHERE role = 'owner' LIMIT 1").get();
  const supervisor = db.prepare("SELECT id FROM users WHERE role = 'supervisor' LIMIT 1").get();
  const sheds = db.prepare("SELECT id, code FROM sheds WHERE status != 'archived' ORDER BY code ASC").all();
  if (!owner || sheds.length === 0) return;

  const today = toLocalDateStr();

  const feedTxnCount = db.prepare('SELECT COUNT(*) AS cnt FROM feed_stock_txns').get().cnt;
  if (feedTxnCount === 0) {
    const usedRow = db.prepare('SELECT COALESCE(SUM(feed_kg), 0) AS total FROM daily_logs').get();
    const basePurchase = Math.ceil((usedRow.total + 6500) / 1000) * 1000;
    const insertTxn = db.prepare(`
      INSERT INTO feed_stock_txns (txn_date, shed_id, txn_type, feed_type, quantity_kg, cost_per_kg, supplier, notes, created_by)
      VALUES (?, NULL, 'in', ?, ?, ?, ?, ?, ?)
    `);
    insertTxn.run(addDays(today, -32), 'Maize', Math.round(basePurchase * 0.55), 31.5, 'Godrej Agrovet', 'Opening monthly stock', owner.id);
    insertTxn.run(addDays(today, -15), 'Maize', Math.round(basePurchase * 0.3), 32.0, 'Suguna Feeds', 'Mid-month refill', owner.id);
    insertTxn.run(addDays(today, -4), 'Maize', Math.round(basePurchase * 0.15), 32.2, 'Godrej Agrovet', 'Weekly top-up', owner.id);
  }

  const medCount = db.prepare('SELECT COUNT(*) AS cnt FROM medicine_logs').get().cnt;
  if (medCount === 0) {
    const insertMed = db.prepare(`
      INSERT INTO medicine_logs (shed_id, log_date, medicine_name, category, dose, method, duration_days, cost, reason, notes, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertMed.run(sheds[0].id, addDays(today, -6), 'Vitamin AD3E + Calcium', 'vitamin', '1 ml / 2L water', 'Drinking Water', 3, 1450, 'Shell strength support', 'Morning drinking line', supervisor?.id ?? owner.id);
    if (sheds[1]) {
      insertMed.run(sheds[1].id, addDays(today, -3), 'Electrolytes + Vitamin C', 'supplement', '1 g / 1L water', 'Drinking Water', 2, 820, 'Heat stress recovery', 'Hot afternoon weather', supervisor?.id ?? owner.id);
    }
    if (sheds[2]) {
      insertMed.run(sheds[2].id, addDays(today, -10), 'Albendazole Dewormer', 'dewormer', 'As per body weight', 'Drinking Water', 1, 1900, 'Routine deworming', 'Flush line afterwards', owner.id);
    }
  }

  const saleCount = db.prepare('SELECT COUNT(*) AS cnt FROM egg_sales').get().cnt;
  const logSalesCount = db.prepare('SELECT COUNT(*) AS cnt FROM daily_logs WHERE eggs_sold > 0').get().cnt;
  if (saleCount === 0 && logSalesCount === 0) {
    const goodRow = db.prepare('SELECT COALESCE(SUM(eggs_good), 0) AS total FROM daily_logs').get();
    const totalToSell = Math.floor(goodRow.total * 0.92);
    const insertSale = db.prepare(`
      INSERT INTO egg_sales (sale_date, shed_id, quantity_eggs, rate_per_egg, total_amount, buyer_name, payment_status, notes, recorded_by)
      VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?)
    `);
    const q1 = Math.round(totalToSell * 0.45);
    const q2 = Math.round(totalToSell * 0.35);
    const q3 = totalToSell - q1 - q2;
    insertSale.run(addDays(today, -18), q1, 5.2, Number((q1 * 5.2).toFixed(2)), 'Sri Sai Egg Traders', 'paid', 'Bulk dispatch', owner.id);
    insertSale.run(addDays(today, -8), q2, 5.4, Number((q2 * 5.4).toFixed(2)), 'Metro Fresh Wholesale', 'paid', 'Tray packs', owner.id);
    insertSale.run(addDays(today, -1), q3, 5.5, Number((q3 * 5.5).toFixed(2)), 'Sri Sai Egg Traders', 'pending', 'Balance due Friday', owner.id);
  }
}

function seedIfEmpty(db) {
  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (userCount > 0) return;

  const today = toLocalDateStr();

  const insertUser = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, phone, active)
    VALUES (?, ?, ?, ?, ?, 1)
  `);

  const ownerId = Number(
    insertUser.run('Ramesh Patel', 'owner@farm.local', hashPassword('owner123'), 'owner', '9876543210').lastInsertRowid
  );
  const supervisorId = Number(
    insertUser.run('Suresh Kumar', 'supervisor@farm.local', hashPassword('supervisor123'), 'supervisor', '9876543211').lastInsertRowid
  );
  const worker1Id = Number(
    insertUser.run('Ravi Verma', 'worker1@farm.local', hashPassword('worker123'), 'worker', '9876543212').lastInsertRowid
  );
  const worker2Id = Number(
    insertUser.run('Anil Singh', 'worker2@farm.local', hashPassword('worker123'), 'worker', '9876543213').lastInsertRowid
  );
  db.exec("UPDATE users SET active = 0 WHERE role = 'worker';");

  const insertShed = db.prepare(`
    INSERT INTO sheds (code, name, capacity, initial_birds, bird_type, breed, placement_date, status, notes, age_set)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, 1)
  `);

  const sheds = [
    {
      code: 'SH-01',
      name: 'Shed 1',
      capacity: 5000,
      initial_birds: 4800,
      bird_type: 'Layer',
      breed: 'BV-300',
      placement_date: addDays(today, -196), // 28 weeks
      notes: 'Peak egg production phase. Automated drinkers installed.',
      workerId: worker1Id,
      baseLayRate: 0.91,
      feedPerBirdKg: 0.112,
    },
    {
      code: 'SH-02',
      name: 'Shed 2',
      capacity: 4500,
      initial_birds: 4200,
      bird_type: 'Layer',
      breed: 'Lohmann White',
      placement_date: addDays(today, -238), // 34 weeks
      notes: 'Consistent shell quality. Check curtain vents on windy days.',
      workerId: worker1Id,
      baseLayRate: 0.87,
      feedPerBirdKg: 0.115,
    },
    {
      code: 'SH-03',
      name: 'Shed 3',
      capacity: 6000,
      initial_birds: 5500,
      bird_type: 'Layer',
      breed: 'BV-300',
      placement_date: addDays(today, -154), // 22 weeks
      notes: 'Coming into peak lay; monitor feed intake closely.',
      workerId: worker2Id,
      baseLayRate: 0.78,
      feedPerBirdKg: 0.106,
    },
    {
      code: 'SH-04',
      name: 'Shed 4',
      capacity: 3500,
      initial_birds: 3200,
      bird_type: 'Layer',
      breed: 'Hy-Line W-36',
      placement_date: addDays(today, -308), // 44 weeks
      notes: 'Older flock; watch shell breakage and calcium supplement.',
      workerId: worker2Id,
      baseLayRate: 0.81,
      feedPerBirdKg: 0.114,
    },
  ];

  const insertAssignment = db.prepare(`INSERT INTO shed_assignments (shed_id, user_id) VALUES (?, ?)`);
  const insertLog = db.prepare(`
    INSERT INTO daily_logs (
      shed_id, log_date, submitted_by, feed_kg, feed_type,
      eggs_good, eggs_broken, mortality,
      vaccine_done, vaccine_schedule_id, vaccine_name, vaccine_method, vaccine_batch,
      notes, status, reviewed_by, reviewed_at, review_note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertVaccine = db.prepare(`
    INSERT INTO vaccine_schedules (
      shed_id, vaccine_name, target_age_days, due_date, method, dose, notes,
      status, completed_date, completed_by, daily_log_id, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Deterministic pseudo-random helper so seed looks organic and repeatable
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  sheds.forEach((s, shedIdx) => {
    const shedId = Number(
      insertShed.run(
        s.code,
        s.name,
        s.capacity,
        s.initial_birds,
        s.bird_type,
        s.breed,
        s.placement_date,
        s.notes
      ).lastInsertRowid
    );
    insertAssignment.run(shedId, s.workerId);

    // Pre-create vaccine schedules for this shed
    const completedPastId = Number(
      insertVaccine.run(
        shedId,
        'Newcastle (LaSota) Booster',
        null,
        addDays(today, -14 + shedIdx),
        'Drinking Water',
        '1000 doses / 20L water',
        'Withhold water 2 hours prior to administration.',
        'completed',
        addDays(today, -14 + shedIdx),
        s.workerId,
        null,
        ownerId
      ).lastInsertRowid
    );

    // Due today for Shed A, overdue for Shed B, upcoming for others
    if (shedIdx === 0) {
      insertVaccine.run(
        shedId,
        'Infectious Bronchitis (IB)',
        null,
        today,
        'Drinking Water',
        '1000 doses / 25L water',
        'Morning session before 9 AM.',
        'scheduled',
        null,
        null,
        null,
        ownerId
      );
      insertVaccine.run(
        shedId,
        'ND + IB Killed Booster',
        null,
        addDays(today, 21),
        'Injection (IM)',
        '0.5 ml / bird',
        'Coordinate extra crew for handling.',
        'scheduled',
        null,
        null,
        null,
        ownerId
      );
    } else if (shedIdx === 1) {
      insertVaccine.run(
        shedId,
        'Fowl Pox Booster',
        null,
        addDays(today, -2),
        'Wing Web',
        '1 stab / bird',
        'Check take reaction after 7 days.',
        'scheduled',
        null,
        null,
        null,
        ownerId
      );
      insertVaccine.run(
        shedId,
        'Newcastle (LaSota)',
        null,
        addDays(today, 12),
        'Spray',
        'Coarse spray',
        'Turn off exhaust fans for 20 min.',
        'scheduled',
        null,
        null,
        null,
        ownerId
      );
    } else if (shedIdx === 2) {
      insertVaccine.run(
        shedId,
        'EDS-76 Inactivated',
        null,
        addDays(today, 3),
        'Injection (SC)',
        '0.5 ml / bird',
        'Administer before full peak lay.',
        'scheduled',
        null,
        null,
        null,
        ownerId
      );
      insertVaccine.run(
        shedId,
        'Deworming + Vitamin AD3E',
        null,
        addDays(today, 18),
        'Drinking Water',
        'As per label',
        'Follow up with plain water flush.',
        'scheduled',
        null,
        null,
        null,
        ownerId
      );
    } else {
      insertVaccine.run(
        shedId,
        'Newcastle (LaSota) Monthly',
        null,
        addDays(today, 5),
        'Drinking Water',
        '1000 doses / 20L water',
        'Use chlorine-free water.',
        'scheduled',
        null,
        null,
        null,
        ownerId
      );
    }

    let liveBirds = s.initial_birds;
    for (let dayOffset = 29; dayOffset >= 0; dayOffset--) {
      const logDate = addDays(today, -dayOffset);

      // Leave today missing on Shed C so supervisor board shows a realistic "Missing Today" alert
      if (dayOffset === 0 && shedIdx === 2) continue;

      const mortality = rand() < 0.35 ? Math.floor(rand() * 3) + 1 : 0;
      liveBirds = Math.max(0, liveBirds - mortality);

      // Slight upward curve for younger Shed C over the 30 days
      const rampBonus = shedIdx === 2 ? ((29 - dayOffset) / 29) * 0.08 : 0;
      const layNoise = (rand() - 0.5) * 0.04;
      const layRate = Math.min(0.96, Math.max(0.65, s.baseLayRate + rampBonus + layNoise));
      const totalEggs = Math.round(liveBirds * layRate);
      const brokenPct = shedIdx === 3 ? 0.022 : 0.011;
      const eggsBroken = Math.round(totalEggs * (brokenPct + rand() * 0.008));
      const eggsGood = Math.max(0, totalEggs - eggsBroken);

      const feedKg = Number((liveBirds * s.feedPerBirdKg * (0.97 + rand() * 0.06)).toFixed(1));
      const isVaccineDay = dayOffset === 14 - shedIdx;

      const status = 'approved';
      const reviewedBy = null;
      const reviewedAt = null;
      const reviewNote = '';
      let notes = '';

      if (isVaccineDay) {
        notes = 'Vaccination completed during morning shift. Birds active and drinking well.';
      } else if (mortality >= 3) {
        notes = 'Slightly higher mortality noted; culled weak birds isolated.';
      }

      const logId = Number(
        insertLog.run(
          shedId,
          logDate,
          s.workerId,
          feedKg,
          'Maize',
          eggsGood,
          eggsBroken,
          mortality,
          isVaccineDay ? 1 : 0,
          isVaccineDay ? completedPastId : null,
          isVaccineDay ? 'Newcastle (LaSota) Booster' : '',
          isVaccineDay ? 'Drinking Water' : '',
          isVaccineDay ? `LS-2026-0${shedIdx + 1}` : '',
          notes,
          status,
          reviewedBy,
          reviewedAt,
          reviewNote
        ).lastInsertRowid
      );

      if (isVaccineDay) {
        db.prepare('UPDATE vaccine_schedules SET daily_log_id = ? WHERE id = ?').run(logId, completedPastId);
      }
    }
  });
}

// ================= FEED CATALOG (categories + items) =================
const DEFAULT_FEED_CATALOG = [
  {
    name: 'Feed Ingredients',
    items: [
      'Maize',
      'Parmal Broken Rice',
      'Soya DOC',
      'Groundnut DOC',
      'Sunflower DOC',
      'DORB (Rice Bran)',
      'DDGS',
      'Rapeseed',
      'Stone',
      'Jowar',
      'Fish Meal',
      'Salt',
    ],
  },
  {
    name: 'Minerals & Additives',
    items: [
      'DCP-MCP',
      'DL-Methionine',
      'Lysine',
      'TM',
      'Toxin Binder',
      'Vitamin Premix',
      'Phytase',
      'CC',
      'Liv52',
      'SD Fire',
    ],
  },
];

function seedFeedCatalog(db) {
  const count = db.prepare('SELECT COUNT(*) AS cnt FROM feed_categories').get().cnt;
  if (count > 0) return;
  const insertCat = db.prepare('INSERT INTO feed_categories (name, sort_order, active) VALUES (?, ?, 1)');
  const insertItem = db.prepare('INSERT OR IGNORE INTO feed_items (category_id, name, sort_order, active) VALUES (?, ?, ?, 1)');
  DEFAULT_FEED_CATALOG.forEach((cat, idx) => {
    const catId = Number(insertCat.run(cat.name, idx + 1).lastInsertRowid);
    cat.items.forEach((item, itemIdx) => insertItem.run(catId, item, itemIdx + 1));
  });
}

// Safely migrates existing DBs to the client's 2-group feed catalog & exact item order without breaking historical FKs
function syncClientFeedCatalog(db) {
  // Always ensure legacy 'Feed Type' (Grower / Layer) and fallback 'Other' categories are archived
  db.exec("UPDATE feed_items SET active = 0 WHERE category_id IN (SELECT id FROM feed_categories WHERE name IN ('Feed Type', 'Other'));");
  db.exec("UPDATE feed_categories SET active = 0 WHERE name IN ('Feed Type', 'Other');");

  const maizeOrder = db.prepare("SELECT sort_order FROM feed_items WHERE name = 'Maize' AND active = 1").get()?.sort_order;
  const sdFireOrder = db.prepare("SELECT sort_order FROM feed_items WHERE name = 'SD Fire' AND active = 1").get()?.sort_order;
  const dorbOrder = db.prepare("SELECT sort_order FROM feed_items WHERE name = 'DORB (Rice Bran)' AND active = 1").get()?.sort_order;
  if (maizeOrder === 1 && sdFireOrder === 10 && dorbOrder === 6) return;

  db.exec('BEGIN');
  try {
    // Archive old categories & items safely (keeps historical foreign keys intact)
    db.exec('UPDATE feed_categories SET active = 0;');
    db.exec('UPDATE feed_items SET active = 0;');

    DEFAULT_FEED_CATALOG.forEach((cat, idx) => {
      let row = db.prepare('SELECT id FROM feed_categories WHERE name = ?').get(cat.name);
      if (row) {
        db.prepare('UPDATE feed_categories SET sort_order = ?, active = 1 WHERE id = ?').run(idx + 1, row.id);
      } else {
        const info = db
          .prepare('INSERT INTO feed_categories (name, sort_order, active) VALUES (?, ?, 1)')
          .run(cat.name, idx + 1);
        row = { id: Number(info.lastInsertRowid) };
      }

      cat.items.forEach((itemName, itemIdx) => {
        const existingItem = db.prepare('SELECT id FROM feed_items WHERE name = ?').get(itemName);
        if (existingItem) {
          db.prepare('UPDATE feed_items SET category_id = ?, sort_order = ?, active = 1 WHERE id = ?').run(
            row.id,
            itemIdx + 1,
            existingItem.id
          );
        } else {
          db.prepare('INSERT INTO feed_items (category_id, name, sort_order, active) VALUES (?, ?, ?, 1)').run(
            row.id,
            itemName,
            itemIdx + 1
          );
        }
      });
    });

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function ensureFeedItemByName(db, rawName) {
  const name = String(rawName || '').trim() || 'Layer Mash';
  const found = db.prepare('SELECT id FROM feed_items WHERE name = ?').get(name);
  if (found) return found.id;
  let cat = db.prepare("SELECT id FROM feed_categories WHERE name = 'Other'").get();
  if (!cat) {
    cat = {
      id: Number(db.prepare("INSERT INTO feed_categories (name, sort_order) VALUES ('Other', 99)").run().lastInsertRowid),
    };
  }
  return Number(db.prepare('INSERT INTO feed_items (category_id, name) VALUES (?, ?)').run(cat.id, name).lastInsertRowid);
}

// Links older records (stored only as a feed_type name) to feed items so stock is tracked per item
function backfillFeedItems(db) {
  const txns = db.prepare('SELECT id, feed_type FROM feed_stock_txns WHERE feed_item_id IS NULL').all();
  const logs = db
    .prepare(
      `SELECT l.id, l.feed_type, l.feed_kg FROM daily_logs l
       WHERE l.feed_kg > 0 AND NOT EXISTS (SELECT 1 FROM daily_log_feeds f WHERE f.log_id = l.id)`
    )
    .all();
  if (txns.length === 0 && logs.length === 0) return;

  db.exec('BEGIN');
  try {
    const updTxn = db.prepare('UPDATE feed_stock_txns SET feed_item_id = ? WHERE id = ?');
    for (const tx of txns) updTxn.run(ensureFeedItemByName(db, tx.feed_type), tx.id);

    const insFeed = db.prepare('INSERT INTO daily_log_feeds (log_id, feed_item_id, quantity_kg) VALUES (?, ?, ?)');
    for (const l of logs) insFeed.run(l.id, ensureFeedItemByName(db, l.feed_type), l.feed_kg);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function seedRatesIfEmpty(db) {
  const owner = db.prepare("SELECT id FROM users WHERE role = 'owner' LIMIT 1").get();
  const rateCount = db.prepare('SELECT COUNT(*) AS cnt FROM daily_rates').get().cnt;
  const today = toLocalDateStr();
  const startDate = addDays(today, -30);

  if (rateCount === 0) {
    db.prepare(
      `INSERT OR IGNORE INTO daily_rates (rate_date, egg_rate_per_tray, feed_rate_per_kg, notes, updated_by)
       VALUES (?, ?, ?, ?, ?)`
    ).run(startDate, 165, 32, 'Default starting rates (₹5.50/egg × 30, ₹32/kg feed)', owner?.id ?? null);
  }

  const itemRateCount = db.prepare('SELECT COUNT(*) AS cnt FROM feed_item_rates').get().cnt;
  if (itemRateCount === 0) {
    const defaults = new Map([
      ['Layer', 32],
      ['Grower', 30],
      ['Maize', 24],
      ['Parmal Broken Rice', 22],
      ['Soya DOC', 46],
      ['Groundnut DOC', 42],
      ['Sunflower DOC', 34],
      ['DORB (Rice Bran)', 18],
      ['DDGS', 28],
      ['Rapeseed', 36],
      ['Stone', 12],
      ['Jowar', 26],
      ['Fish Meal', 65],
      ['Salt', 8],
      ['DCP-MCP', 48],
      ['DL-Methionine', 240],
      ['Lysine', 135],
      ['TM', 95],
      ['Toxin Binder', 95],
      ['Vitamin Premix', 180],
      ['Phytase', 220],
      ['CC', 110],
      ['Liv52', 160],
      ['SD Fire', 140],
    ]);
    const items = db.prepare('SELECT id, name FROM feed_items').all();
    const ins = db.prepare(
      `INSERT OR IGNORE INTO feed_item_rates (feed_item_id, rate_date, rate_per_kg, updated_by)
       VALUES (?, ?, ?, ?)`
    );
    for (const it of items) {
      const rate = defaults.get(it.name);
      if (rate != null) ins.run(it.id, startDate, rate, owner?.id ?? null);
    }
  }
}
