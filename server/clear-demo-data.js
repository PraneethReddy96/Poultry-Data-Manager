import fs from 'node:fs';
import path from 'node:path';
import { initDatabase } from './db.js';

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

const db = initDatabase();

db.exec('BEGIN');
try {
  // Remove all operational / demo records while keeping Owner login(s) and the exact Feed Catalog
  db.exec(`
    DELETE FROM photos;
    DELETE FROM daily_log_feeds;
    DELETE FROM vaccine_schedules;
    DELETE FROM medicine_logs;
    DELETE FROM daily_logs;
    DELETE FROM shed_assignments;
    DELETE FROM egg_sales;
    DELETE FROM feed_stock_txns;
    DELETE FROM daily_rates;
    DELETE FROM feed_item_rates;
    DELETE FROM sheds;
    DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role != 'owner');
    DELETE FROM users WHERE role != 'owner';
  `);

  // Keep a single primary farm (FARM-01) so Owner can immediately add sheds or rename it
  const firstFarm = db.prepare('SELECT id FROM farms ORDER BY id ASC LIMIT 1').get();
  if (firstFarm) {
    db.prepare('DELETE FROM farms WHERE id != ?').run(firstFarm.id);
    db.prepare("UPDATE farms SET name = 'Main Farm', code = 'FARM-01', active = 1 WHERE id = ?").run(firstFarm.id);
  } else {
    db.prepare("INSERT INTO farms (name, code, location, notes, active) VALUES ('Main Farm', 'FARM-01', '', '', 1)").run();
  }

  db.exec('COMMIT');
} catch (err) {
  db.exec('ROLLBACK');
  console.error('Failed to clear demo data:', err);
  process.exit(1);
}

// Clean uploaded photo files on disk
if (fs.existsSync(UPLOADS_DIR)) {
  for (const file of fs.readdirSync(UPLOADS_DIR)) {
    try {
      fs.unlinkSync(path.join(UPLOADS_DIR, file));
    } catch {}
  }
}

console.log('Demo data cleared successfully.');
console.log('Retained: Owner account(s), 1 default farm (FARM-01), and exact Feed Catalog.');
db.close();
