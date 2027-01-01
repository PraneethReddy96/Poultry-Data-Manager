import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  initDatabase,
  toLocalDateStr,
  addDays,
  diffDays,
  ensureFeedItemByName,
} from './db.js';
import {
  createAuthMiddleware,
  requireRole,
  verifyPassword,
  hashPassword,
  generateSessionToken,
  hashToken,
  extractSessionToken,
  setSessionCookie,
  clearSessionCookie,
  getSessionExpiryIso,
} from './auth.js';

const PORT = Number(process.env.PORT || 3001);
const db = initDatabase();
const app = express();
app.set('trust proxy', 1);

app.use(express.json({ limit: '10mb' }));
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  next();
});

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB max decoded size
const ALLOWED_PHOTO_MIMES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);
const ALLOWED_PHOTO_KINDS = new Set(['egg_trays', 'mortality', 'feed_vehicle', 'feed_slip', 'feed_usage', 'general']);

function formatPhotoRow(r) {
  return {
    id: r.id,
    entity_type: r.entity_type,
    entity_id: r.entity_id,
    photo_kind: r.photo_kind,
    original_name: r.original_name || '',
    mime_type: r.mime_type,
    size_bytes: r.size_bytes,
    caption: r.caption || '',
    uploaded_by: r.uploaded_by,
    uploaded_by_name: r.uploaded_by_name || null,
    created_at: r.created_at,
    url: `/api/photos/${r.id}/file`,
  };
}

function attachPhotos(entityType, rows) {
  if (!rows || rows.length === 0) return rows || [];
  const ids = rows.map((r) => r.id);
  const photos = db
    .prepare(
      `SELECT p.*, u.name AS uploaded_by_name
       FROM photos p
       LEFT JOIN users u ON u.id = p.uploaded_by
       WHERE p.entity_type = ? AND p.entity_id IN (${ids.map(() => '?').join(',')})
       ORDER BY p.id ASC`
    )
    .all(entityType, ...ids);
  const byEntity = new Map();
  for (const p of photos) {
    const arr = byEntity.get(p.entity_id) || [];
    arr.push(formatPhotoRow(p));
    byEntity.set(p.entity_id, arr);
  }
  return rows.map((r) => ({ ...r, photos: byEntity.get(r.id) || [] }));
}

function removePhotoFile(fileName) {
  if (!fileName) return;
  const safeName = path.basename(fileName);
  const fullPath = path.join(UPLOADS_DIR, safeName);
  if (fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // ignore missing/locked file
    }
  }
}

const requireAuth = createAuthMiddleware(db);

function getDefaultFarmId() {
  const row = db.prepare('SELECT id FROM farms WHERE active = 1 ORDER BY id ASC LIMIT 1').get()
    || db.prepare('SELECT id FROM farms ORDER BY id ASC LIMIT 1').get();
  return row ? row.id : null;
}

function resolveFarmId(user, requestedFarmId) {
  if (user.role === 'supervisor') return user.farm_id ?? null;
  if (requestedFarmId && requestedFarmId !== 'all') {
    const num = Number(requestedFarmId);
    return Number.isNaN(num) || num <= 0 ? null : num;
  }
  return null;
}

function canAccessShed(user, shedId) {
  if (user.role === 'owner') return true;
  const shed = db.prepare('SELECT farm_id FROM sheds WHERE id = ?').get(Number(shedId));
  return Boolean(shed && user.farm_id != null && shed.farm_id === user.farm_id);
}

function canAccessFeedTxn(user, txnId) {
  if (user.role === 'owner') return true;
  const txn = db.prepare('SELECT farm_id FROM feed_stock_txns WHERE id = ?').get(Number(txnId));
  return Boolean(txn && user.farm_id != null && txn.farm_id === user.farm_id);
}

function generateTempPassword() {
  const num = crypto.randomInt(1000, 9999);
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const a = chars[crypto.randomInt(0, chars.length)];
  const b = chars[crypto.randomInt(0, chars.length)];
  return `Farm@${a}${b}${num}`;
}

// ---------- Multi-feed helpers ----------
function parseFeedRows(raw) {
  if (!Array.isArray(raw)) return null;
  const merged = new Map();
  for (const r of raw) {
    const itemId = Number(r?.feed_item_id);
    const qty = Number(r?.quantity_kg);
    if (!itemId || Number.isNaN(qty) || qty < 0) continue;
    merged.set(itemId, (merged.get(itemId) || 0) + qty);
  }
  return Array.from(merged.entries()).map(([feed_item_id, quantity_kg]) => ({
    feed_item_id,
    quantity_kg: Number(quantity_kg.toFixed(2)),
  }));
}

function validateFeedRows(rows) {
  const check = db.prepare('SELECT id FROM feed_items WHERE id = ?');
  for (const r of rows) {
    if (!check.get(r.feed_item_id)) return 'One of the selected feed items no longer exists.';
  }
  return null;
}

function summarizeFeedRows(rows) {
  const getName = db.prepare('SELECT name FROM feed_items WHERE id = ?');
  const names = rows
    .filter((r) => r.quantity_kg > 0)
    .map((r) => getName.get(r.feed_item_id)?.name)
    .filter(Boolean);
  const totalKg = Number(rows.reduce((s, r) => s + r.quantity_kg, 0).toFixed(2));
  return { totalKg, label: names.join(', ') || 'Unspecified' };
}

function saveLogFeeds(logId, rows) {
  db.prepare('DELETE FROM daily_log_feeds WHERE log_id = ?').run(logId);
  const ins = db.prepare('INSERT INTO daily_log_feeds (log_id, feed_item_id, quantity_kg) VALUES (?, ?, ?)');
  for (const r of rows) {
    if (r.quantity_kg > 0) ins.run(logId, r.feed_item_id, r.quantity_kg);
  }
}

function attachFeeds(logs) {
  if (!logs || logs.length === 0) return logs || [];
  const ids = logs.map((l) => l.id);
  const rows = db
    .prepare(
      `SELECT f.log_id, f.feed_item_id, f.quantity_kg, i.name AS item_name, c.name AS category_name
       FROM daily_log_feeds f
       JOIN feed_items i ON i.id = f.feed_item_id
       JOIN feed_categories c ON c.id = i.category_id
       WHERE f.log_id IN (${ids.map(() => '?').join(',')})
       ORDER BY f.id ASC`
    )
    .all(...ids);
  const byLog = new Map();
  for (const r of rows) {
    const arr = byLog.get(r.log_id) || [];
    arr.push({
      feed_item_id: r.feed_item_id,
      item_name: r.item_name,
      category_name: r.category_name,
      quantity_kg: r.quantity_kg,
    });
    byLog.set(r.log_id, arr);
  }
  return attachPhotos('daily_log', logs.map((l) => ({ ...l, feeds: byLog.get(l.id) || [] })));
}

function getShedWithStats(shed, today) {
  const mortRow = db
    .prepare(
      'SELECT COALESCE(SUM(mortality), 0) AS total_mort, COALESCE(SUM(culling), 0) AS total_cull FROM daily_logs WHERE shed_id = ?'
    )
    .get(shed.id);
  const totalMort = mortRow?.total_mort ?? 0;
  const totalCull = mortRow?.total_cull ?? 0;
  const liveBirds = Math.max(0, shed.initial_birds - totalMort - totalCull);
  const culledDate = shed.culled_date || null;
  const ageRefDate = culledDate && culledDate < today ? culledDate : today;
  const ageDays = Math.max(0, diffDays(ageRefDate, shed.placement_date));
  const ageWeeks = Number((ageDays / 7).toFixed(1));

  const todayLog = db
    .prepare(
      `SELECT id, status, eggs_good, eggs_broken, feed_kg, mortality, culling, eggs_sold, sales_value, vaccine_done, submitted_by
       FROM daily_logs WHERE shed_id = ? AND log_date = ?`
    )
    .get(shed.id, today);

  const overdueVaccines = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM vaccine_schedules
       WHERE shed_id = ? AND status = 'scheduled' AND due_date < ?`
    )
    .get(shed.id, today).cnt;

  const dueTodayVaccines = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM vaccine_schedules
       WHERE shed_id = ? AND status = 'scheduled' AND due_date = ?`
    )
    .get(shed.id, today).cnt;

  const workers = db
    .prepare(
      `SELECT u.id, u.name, u.email FROM shed_assignments sa
       JOIN users u ON u.id = sa.user_id
       WHERE sa.shed_id = ? AND u.active = 1`
    )
    .all(shed.id);

  const farm = shed.farm_id
    ? db.prepare('SELECT id, name, code FROM farms WHERE id = ?').get(shed.farm_id)
    : null;

  return {
    ...shed,
    farm_id: shed.farm_id ?? null,
    farm_name: farm?.name || null,
    farm_code: farm?.code || null,
    live_birds: liveBirds,
    total_mortality: totalMort,
    total_culling: totalCull,
    age_days: ageDays,
    age_weeks: ageWeeks,
    age_set: Boolean(shed.age_set),
    culled_date: culledDate,
    is_culled: Boolean(culledDate),
    today_log: todayLog || null,
    overdue_vaccines: overdueVaccines,
    due_today_vaccines: dueTodayVaccines,
    workers,
  };
}

function computeVaccineStatus(row, today) {
  if (row.status === 'completed') return 'completed';
  if (row.status === 'skipped') return 'skipped';
  if (row.due_date < today) return 'overdue';
  if (row.due_date === today) return 'due_today';
  return 'upcoming';
}

function syncVaccineFromLog({ logId, shedId, logDate, userId, vaccineDone, vaccineScheduleId, vaccineName }) {
  if (vaccineDone && vaccineScheduleId) {
    const sched = db
      .prepare('SELECT id, shed_id FROM vaccine_schedules WHERE id = ?')
      .get(Number(vaccineScheduleId));
    if (sched && sched.shed_id === Number(shedId)) {
      db.prepare(
        `UPDATE vaccine_schedules
         SET status = 'completed', completed_date = ?, completed_by = ?, daily_log_id = ?
         WHERE id = ?`
      ).run(logDate, userId, logId, sched.id);
      return sched.id;
    }
  }

  // If worker marked a scheduled vaccine by exact name without schedule id, leave schedule intact unless explicitly linked
  if (vaccineDone && !vaccineScheduleId && vaccineName) {
    return null;
  }
  return vaccineScheduleId ? Number(vaccineScheduleId) : null;
}

function csvCell(val) {
  const s = val == null ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', today: toLocalDateStr() });
});

// ================= AUTH =================
app.post('/api/auth/login', (req, res) => {
  const identifier = String(req.body?.email || '').trim();
  const lower = identifier.toLowerCase();
  const password = String(req.body?.password || '');
  if (!identifier || !password) {
    return res.status(400).json({ error: 'Email / phone and password are required.' });
  }
  const user = db
    .prepare(
      `SELECT u.*, f.name AS farm_name, f.code AS farm_code
       FROM users u
       LEFT JOIN farms f ON f.id = u.farm_id
       WHERE LOWER(u.email) = ? OR (u.phone != '' AND u.phone = ?)`
    )
    .get(lower, identifier);
  if (!user || !user.active || user.role === 'worker' || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid login credentials.' });
  }
  if (user.role === 'supervisor' && !user.farm_id) {
    return res.status(403).json({ error: 'No farm is assigned to this supervisor account. Contact the owner.' });
  }

  const token = generateSessionToken();
  const tokenHash = hashToken(token);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    tokenHash,
    user.id,
    getSessionExpiryIso()
  );
  setSessionCookie(res, token, req);

  const assignedShedIds = db
    .prepare('SELECT shed_id FROM shed_assignments WHERE user_id = ?')
    .all(user.id)
    .map((r) => r.shed_id);

  res.json({
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone || '',
      active: Boolean(user.active),
      supervisor_id: user.supervisor_id ?? null,
      must_change_password: Boolean(user.must_change_password),
      farm_id: user.farm_id ?? null,
      farm_name: user.farm_name || null,
      farm_code: user.farm_code || null,
      assignedShedIds,
    },
  });
});

app.post('/api/auth/change-password', requireAuth, (req, res) => {
  const currentPassword = String(req.body?.current_password || '');
  const newPassword = String(req.body?.new_password || '');
  if (!currentPassword || newPassword.length < 6) {
    return res.status(400).json({ error: 'Enter your current password and a new password (min 6 characters).' });
  }
  if (currentPassword === newPassword) {
    return res.status(400).json({ error: 'New password must be different from the current password.' });
  }
  const user = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!user || !verifyPassword(currentPassword, user.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(
    hashPassword(newPassword),
    req.user.id
  );
  // Revoke any other active sessions for this user
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(
    req.user.id,
    req.sessionTokenHash
  );

  res.json({
    ok: true,
    user: { ...req.user, must_change_password: false },
  });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractSessionToken(req);
  if (token) {
    const tokenHash = hashToken(token);
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user, today: toLocalDateStr() });
});

// ================= FARMS (MULTI-FARM, OWNER ONLY) =================
app.get('/api/farms', requireAuth, (req, res) => {
  const today = toLocalDateStr();
  const includeInactive = req.query.includeInactive === 'true' && req.user.role === 'owner';
  const rows =
    req.user.role === 'supervisor'
      ? db.prepare('SELECT * FROM farms WHERE id = ?').all(req.user.farm_id ?? -1)
      : includeInactive
      ? db.prepare('SELECT * FROM farms ORDER BY active DESC, id ASC').all()
      : db.prepare('SELECT * FROM farms WHERE active = 1 ORDER BY id ASC').all();

  const farms = rows.map((f) => {
    const sheds = db
      .prepare("SELECT id, initial_birds, status FROM sheds WHERE farm_id = ? AND status != 'archived'")
      .all(f.id);
    let liveBirds = 0;
    let missingToday = 0;
    let todayGood = 0;
    let todayBroken = 0;
    let todayFeed = 0;
    for (const s of sheds) {
      const cum = db
        .prepare('SELECT COALESCE(SUM(mortality), 0) AS m, COALESCE(SUM(culling), 0) AS c FROM daily_logs WHERE shed_id = ?')
        .get(s.id);
      liveBirds += Math.max(0, s.initial_birds - (cum?.m ?? 0) - (cum?.c ?? 0));
      if (s.status === 'active') {
        const tl = db
          .prepare('SELECT eggs_good, eggs_broken, feed_kg FROM daily_logs WHERE shed_id = ? AND log_date = ?')
          .get(s.id, today);
        if (!tl) missingToday++;
        else {
          todayGood += tl.eggs_good;
          todayBroken += tl.eggs_broken;
          todayFeed += tl.feed_kg;
        }
      }
    }
    const supCount = db
      .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'supervisor' AND active = 1 AND farm_id = ?")
      .get(f.id).cnt;
    return {
      ...f,
      active: Boolean(f.active),
      shed_count: sheds.length,
      live_birds: liveBirds,
      supervisor_count: supCount,
      missing_today: missingToday,
      today_eggs_trays: Number((todayGood / 30).toFixed(1)),
      today_good_eggs: todayGood,
      today_damage_eggs: todayBroken,
      today_feed_kg: Number(todayFeed.toFixed(1)),
    };
  });
  res.json({ farms });
});

app.post('/api/farms', requireAuth, requireRole('owner'), (req, res) => {
  const name = String(req.body?.name || '').trim();
  const code = String(req.body?.code || '').trim().toUpperCase();
  const location = String(req.body?.location || '').trim();
  const notes = String(req.body?.notes || '').trim();
  if (!name || !code) {
    return res.status(400).json({ error: 'Farm name and code are required.' });
  }
  const dup = db.prepare('SELECT id FROM farms WHERE UPPER(code) = ?').get(code);
  if (dup) {
    return res.status(409).json({ error: `Farm code "${code}" already exists.` });
  }
  const info = db
    .prepare('INSERT INTO farms (name, code, location, notes, active) VALUES (?, ?, ?, ?, 1)')
    .run(name, code, location, notes);
  const created = db.prepare('SELECT * FROM farms WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ farm: { ...created, active: Boolean(created.active) } });
});

app.put('/api/farms/:id', requireAuth, requireRole('owner'), (req, res) => {
  const farmId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM farms WHERE id = ?').get(farmId);
  if (!existing) return res.status(404).json({ error: 'Farm not found.' });

  const name = req.body?.name != null ? String(req.body.name).trim() : existing.name;
  const code = req.body?.code != null ? String(req.body.code).trim().toUpperCase() : existing.code;
  const location = req.body?.location != null ? String(req.body.location).trim() : existing.location;
  const notes = req.body?.notes != null ? String(req.body.notes).trim() : existing.notes;
  const active = req.body?.active != null ? (req.body.active ? 1 : 0) : existing.active;
  if (!name || !code) {
    return res.status(400).json({ error: 'Farm name and code are required.' });
  }
  const dup = db.prepare('SELECT id FROM farms WHERE UPPER(code) = ? AND id != ?').get(code, farmId);
  if (dup) {
    return res.status(409).json({ error: `Farm code "${code}" is already in use.` });
  }
  db.prepare('UPDATE farms SET name = ?, code = ?, location = ?, notes = ?, active = ? WHERE id = ?').run(
    name,
    code,
    location,
    notes,
    active,
    farmId
  );
  const updated = db.prepare('SELECT * FROM farms WHERE id = ?').get(farmId);
  res.json({ farm: { ...updated, active: Boolean(updated.active) } });
});

app.delete('/api/farms/:id', requireAuth, requireRole('owner'), (req, res) => {
  const farmId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM farms WHERE id = ?').get(farmId);
  if (!existing) return res.status(404).json({ error: 'Farm not found.' });

  const farmCount = db.prepare('SELECT COUNT(*) AS cnt FROM farms').get().cnt;
  if (farmCount <= 1) {
    return res.status(400).json({ error: 'Cannot delete the only remaining farm.' });
  }
  const shedCount = db.prepare('SELECT COUNT(*) AS cnt FROM sheds WHERE farm_id = ?').get(farmId).cnt;
  if (shedCount > 0) {
    return res.status(409).json({
      error: `This farm still has ${shedCount} shed(s). Delete those sheds first before deleting the farm.`,
    });
  }

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE users SET farm_id = NULL WHERE farm_id = ?').run(farmId);
    db.prepare('DELETE FROM feed_stock_txns WHERE farm_id = ?').run(farmId);
    db.prepare('DELETE FROM egg_sales WHERE farm_id = ?').run(farmId);
    db.prepare('DELETE FROM farms WHERE id = ?').run(farmId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  res.json({ deleted: true });
});

// ================= SHEDS =================
app.get('/api/sheds', requireAuth, (req, res) => {
  const today = toLocalDateStr();
  const includeArchived = req.query.includeArchived === 'true' && req.user.role === 'owner';
  const farmId = resolveFarmId(req.user, req.query.farmId);
  const conds = [];
  const params = [];
  if (!includeArchived) conds.push("status != 'archived'");
  if (farmId != null) {
    conds.push('farm_id = ?');
    params.push(farmId);
  }
  const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT * FROM sheds ${where} ORDER BY farm_id ASC, code ASC, name ASC`).all(...params);

  res.json({ sheds: rows.map((s) => getShedWithStats(s, today)) });
});

app.post('/api/sheds', requireAuth, requireRole('owner'), (req, res) => {
  const farmId = req.body?.farm_id ? Number(req.body.farm_id) : getDefaultFarmId();
  if (!farmId || !db.prepare('SELECT id FROM farms WHERE id = ?').get(farmId)) {
    return res.status(400).json({ error: 'Please select a valid farm.' });
  }
  const code = String(req.body?.code || '').trim().toUpperCase();
  const name = String(req.body?.name || '').trim();
  const capacity = Math.max(0, Number(req.body?.capacity || 0));
  const initialBirds = Math.max(0, Number(req.body?.initial_birds || 0));
  const birdType = String(req.body?.bird_type || 'Layer').trim();
  const breed = String(req.body?.breed || '').trim();
  const placementDate = String(req.body?.placement_date || toLocalDateStr()).trim();
  const status = ['active', 'rest', 'archived'].includes(req.body?.status) ? req.body.status : 'active';
  const notes = String(req.body?.notes || '').trim();
  const workerIds = Array.isArray(req.body?.worker_ids) ? req.body.worker_ids.map(Number) : [];

  if (!code || !name) {
    return res.status(400).json({ error: 'Shed code and name are required.' });
  }
  const existing = db.prepare('SELECT id FROM sheds WHERE UPPER(code) = ?').get(code);
  if (existing) {
    return res.status(409).json({ error: `Shed code "${code}" already exists. Try a unique code like F2-SH-01.` });
  }

  const ageSet = req.body?.age_set === false ? 0 : 1;
  const result = db
    .prepare(
      `INSERT INTO sheds (farm_id, code, name, capacity, initial_birds, bird_type, breed, placement_date, status, notes, age_set)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(farmId, code, name, capacity, initialBirds, birdType, breed, placementDate, status, notes, ageSet);

  const shedId = Number(result.lastInsertRowid);
  const assignStmt = db.prepare('INSERT OR IGNORE INTO shed_assignments (shed_id, user_id) VALUES (?, ?)');
  for (const wid of workerIds) {
    if (wid > 0) assignStmt.run(shedId, wid);
  }

  const shed = db.prepare('SELECT * FROM sheds WHERE id = ?').get(shedId);
  res.status(201).json({ shed: getShedWithStats(shed, toLocalDateStr()) });
});

app.put('/api/sheds/:id', requireAuth, requireRole('owner'), (req, res) => {
  const shedId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM sheds WHERE id = ?').get(shedId);
  if (!existing) return res.status(404).json({ error: 'Shed not found.' });

  const farmId =
    req.body?.farm_id != null && db.prepare('SELECT id FROM farms WHERE id = ?').get(Number(req.body.farm_id))
      ? Number(req.body.farm_id)
      : existing.farm_id;
  const code = req.body?.code != null ? String(req.body.code).trim().toUpperCase() : existing.code;
  const name = req.body?.name != null ? String(req.body.name).trim() : existing.name;
  const capacity = req.body?.capacity != null ? Math.max(0, Number(req.body.capacity)) : existing.capacity;
  const initialBirds =
    req.body?.initial_birds != null ? Math.max(0, Number(req.body.initial_birds)) : existing.initial_birds;
  const birdType = req.body?.bird_type != null ? String(req.body.bird_type).trim() : existing.bird_type;
  const breed = req.body?.breed != null ? String(req.body.breed).trim() : existing.breed;
  const placementDate =
    req.body?.placement_date != null ? String(req.body.placement_date).trim() : existing.placement_date;
  const status = ['active', 'rest', 'archived'].includes(req.body?.status) ? req.body.status : existing.status;
  const notes = req.body?.notes != null ? String(req.body.notes).trim() : existing.notes;

  if (!code || !name) {
    return res.status(400).json({ error: 'Shed code and name are required.' });
  }
  const dup = db.prepare('SELECT id FROM sheds WHERE UPPER(code) = ? AND id != ?').get(code, shedId);
  if (dup) {
    return res.status(409).json({ error: `Shed code "${code}" is already in use.` });
  }

  db.prepare(
    `UPDATE sheds
     SET farm_id = ?, code = ?, name = ?, capacity = ?, initial_birds = ?, bird_type = ?, breed = ?,
         placement_date = ?, status = ?, notes = ?
     WHERE id = ?`
  ).run(farmId, code, name, capacity, initialBirds, birdType, breed, placementDate, status, notes, shedId);

  if (Array.isArray(req.body?.worker_ids)) {
    db.prepare('DELETE FROM shed_assignments WHERE shed_id = ?').run(shedId);
    const assignStmt = db.prepare('INSERT OR IGNORE INTO shed_assignments (shed_id, user_id) VALUES (?, ?)');
    for (const wid of req.body.worker_ids.map(Number)) {
      if (wid > 0) assignStmt.run(shedId, wid);
    }
  }

  const updated = db.prepare('SELECT * FROM sheds WHERE id = ?').get(shedId);
  res.json({ shed: getShedWithStats(updated, toLocalDateStr()) });
});

app.delete('/api/sheds/:id', requireAuth, requireRole('owner'), (req, res) => {
  const shedId = Number(req.params.id);
  const force = req.query.force === 'true';
  const existing = db.prepare('SELECT * FROM sheds WHERE id = ?').get(shedId);
  if (!existing) return res.status(404).json({ error: 'Shed not found.' });

  const logCount = db.prepare('SELECT COUNT(*) AS cnt FROM daily_logs WHERE shed_id = ?').get(shedId).cnt;
  if (logCount > 0 && !force) {
    db.prepare("UPDATE sheds SET status = 'archived' WHERE id = ?").run(shedId);
    return res.json({ archived: true, message: 'Shed has historical logs, so it was archived instead of deleted.' });
  }

  const photoRows = db
    .prepare(
      `SELECT id, file_name FROM photos
       WHERE entity_type = 'daily_log' AND entity_id IN (SELECT id FROM daily_logs WHERE shed_id = ?)`
    )
    .all(shedId);

  db.exec('BEGIN');
  try {
    for (const p of photoRows) {
      db.prepare('DELETE FROM photos WHERE id = ?').run(p.id);
    }
    db.prepare('DELETE FROM daily_log_feeds WHERE log_id IN (SELECT id FROM daily_logs WHERE shed_id = ?)').run(shedId);
    db.prepare('UPDATE vaccine_schedules SET daily_log_id = NULL WHERE shed_id = ?').run(shedId);
    db.prepare('DELETE FROM daily_logs WHERE shed_id = ?').run(shedId);
    db.prepare('DELETE FROM vaccine_schedules WHERE shed_id = ?').run(shedId);
    db.prepare('DELETE FROM medicine_logs WHERE shed_id = ?').run(shedId);
    db.prepare('DELETE FROM shed_assignments WHERE shed_id = ?').run(shedId);
    db.prepare('UPDATE egg_sales SET shed_id = NULL WHERE shed_id = ?').run(shedId);
    db.prepare('UPDATE feed_stock_txns SET shed_id = NULL WHERE shed_id = ?').run(shedId);
    db.prepare('DELETE FROM sheds WHERE id = ?').run(shedId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  for (const p of photoRows) {
    if (p.file_name) {
      try {
        fs.unlinkSync(path.join(UPLOADS_DIR, p.file_name));
      } catch {}
    }
  }
  res.json({ deleted: true });
});

app.post('/api/sheds/:id/set-age', requireAuth, requireRole('supervisor', 'owner'), (req, res) => {
  const shedId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM sheds WHERE id = ?').get(shedId);
  if (!existing) return res.status(404).json({ error: 'Shed not found.' });
  if (!canAccessShed(req.user, shedId)) {
    return res.status(403).json({ error: 'You cannot modify sheds belonging to another farm.' });
  }

  const ageDays = Math.max(0, Math.round(Number(req.body?.age_days ?? -1)));
  if (Number.isNaN(ageDays) || ageDays < 0) {
    return res.status(400).json({ error: 'Enter a valid bird age in days (0 or more).' });
  }
  const today = toLocalDateStr();
  const placementDate = addDays(today, -ageDays);
  const clearCull = req.body?.clear_cull !== false;

  if (clearCull) {
    db.prepare('UPDATE sheds SET placement_date = ?, culled_date = NULL, age_set = 1 WHERE id = ?').run(placementDate, shedId);
  } else {
    db.prepare('UPDATE sheds SET placement_date = ?, age_set = 1 WHERE id = ?').run(placementDate, shedId);
  }
  const updated = db.prepare('SELECT * FROM sheds WHERE id = ?').get(shedId);
  res.json({ shed: getShedWithStats(updated, today) });
});

app.post('/api/sheds/:id/cull', requireAuth, requireRole('supervisor', 'owner'), (req, res) => {
  const shedId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM sheds WHERE id = ?').get(shedId);
  if (!existing) return res.status(404).json({ error: 'Shed not found.' });
  if (!canAccessShed(req.user, shedId)) {
    return res.status(403).json({ error: 'You cannot modify sheds belonging to another farm.' });
  }

  const clear = Boolean(req.body?.clear);
  const culledDate = clear ? null : String(req.body?.culled_date || toLocalDateStr()).trim();
  if (!clear && !/^\d{4}-\d{2}-\d{2}$/.test(culledDate)) {
    return res.status(400).json({ error: 'Invalid culled date.' });
  }
  db.prepare('UPDATE sheds SET culled_date = ? WHERE id = ?').run(culledDate, shedId);
  const updated = db.prepare('SELECT * FROM sheds WHERE id = ?').get(shedId);
  res.json({ shed: getShedWithStats(updated, toLocalDateStr()) });
});

// ================= DAILY LOGS =================
app.get('/api/logs/today-status', requireAuth, requireRole('supervisor', 'owner'), (req, res) => {
  const date = String(req.query.date || toLocalDateStr());
  const farmId = resolveFarmId(req.user, req.query.farmId);
  const sheds =
    farmId != null
      ? db.prepare("SELECT * FROM sheds WHERE status = 'active' AND farm_id = ? ORDER BY code ASC, name ASC").all(farmId)
      : db.prepare("SELECT * FROM sheds WHERE status = 'active' ORDER BY farm_id ASC, code ASC, name ASC").all();
  const items = sheds.map((shed) => {
    const log = db
      .prepare(
        `SELECT l.*, u.name AS submitted_by_name, rv.name AS reviewed_by_name
         FROM daily_logs l
         LEFT JOIN users u ON u.id = l.submitted_by
         LEFT JOIN users rv ON rv.id = l.reviewed_by
         WHERE l.shed_id = ? AND l.log_date = ?`
      )
      .get(shed.id, date);
    const workers = db
      .prepare(
        `SELECT u.id, u.name FROM shed_assignments sa
         JOIN users u ON u.id = sa.user_id
         WHERE sa.shed_id = ? AND u.active = 1`
      )
      .all(shed.id);
    const dueVaccines = db
      .prepare(
        `SELECT id, vaccine_name, due_date, method, status FROM vaccine_schedules
         WHERE shed_id = ? AND status = 'scheduled' AND due_date <= ?
         ORDER BY due_date ASC`
      )
      .all(shed.id, date)
      .map((v) => ({ ...v, computed_status: computeVaccineStatus(v, toLocalDateStr()) }));
    return {
      shed_id: shed.id,
      code: shed.code,
      name: shed.name,
      bird_type: shed.bird_type,
      workers,
      log: log ? attachFeeds([log])[0] : null,
      state: log ? log.status : 'missing',
      due_vaccines: dueVaccines,
    };
  });
  res.json({ date, items });
});

app.get('/api/logs', requireAuth, (req, res) => {
  const { shedId, from, to, status, mine } = req.query;
  const farmId = resolveFarmId(req.user, req.query.farmId);
  const conditions = [];
  const params = [];

  if (farmId != null) {
    conditions.push('s.farm_id = ?');
    params.push(farmId);
  }
  if (req.user.role === 'worker' && mine === 'true') {
    conditions.push('l.submitted_by = ?');
    params.push(req.user.id);
  }
  if (shedId && shedId !== 'all') {
    conditions.push('l.shed_id = ?');
    params.push(Number(shedId));
  }
  if (from) {
    conditions.push('l.log_date >= ?');
    params.push(String(from));
  }
  if (to) {
    conditions.push('l.log_date <= ?');
    params.push(String(to));
  }
  if (status && ['pending', 'approved', 'flagged'].includes(String(status))) {
    conditions.push('l.status = ?');
    params.push(String(status));
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(500, Math.max(10, Number(req.query.limit || 200)));

  const logs = db
    .prepare(
      `SELECT l.*,
              s.code AS shed_code, s.name AS shed_name, s.farm_id,
              f.name AS farm_name, f.code AS farm_code,
              u.name AS submitted_by_name,
              rv.name AS reviewed_by_name
       FROM daily_logs l
       JOIN sheds s ON s.id = l.shed_id
       LEFT JOIN farms f ON f.id = s.farm_id
       LEFT JOIN users u ON u.id = l.submitted_by
       LEFT JOIN users rv ON rv.id = l.reviewed_by
       ${where}
       ORDER BY l.log_date DESC, s.code ASC
       LIMIT ?`
    )
    .all(...params, limit);

  res.json({ logs: attachFeeds(logs) });
});

app.get('/api/logs/export.csv', requireAuth, requireRole('supervisor', 'owner'), (req, res) => {
  const { shedId, from, to, status } = req.query;
  const farmId = resolveFarmId(req.user, req.query.farmId);
  const conditions = [];
  const params = [];

  if (farmId != null) {
    conditions.push('s.farm_id = ?');
    params.push(farmId);
  }

  if (shedId && shedId !== 'all') {
    conditions.push('l.shed_id = ?');
    params.push(Number(shedId));
  }
  if (from) {
    conditions.push('l.log_date >= ?');
    params.push(String(from));
  }
  if (to) {
    conditions.push('l.log_date <= ?');
    params.push(String(to));
  }
  if (status && ['pending', 'approved', 'flagged'].includes(String(status))) {
    conditions.push('l.status = ?');
    params.push(String(status));
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT l.id AS log_id, l.log_date, s.code AS shed_code, s.name AS shed_name,
              l.opening_birds, l.feed_kg, l.feed_type, l.eggs_good, l.eggs_broken,
              (l.eggs_good + l.eggs_broken) AS eggs_total,
              l.mortality, l.culling, l.eggs_sold, l.sale_rate, l.sales_value, l.buyer_name,
              l.vaccine_done, l.vaccine_name, l.vaccine_method, l.vaccine_batch,
              l.status, u.name AS submitted_by, rv.name AS reviewed_by,
              l.review_note, l.supervisor_remarks, l.notes
       FROM daily_logs l
       JOIN sheds s ON s.id = l.shed_id
       LEFT JOIN users u ON u.id = l.submitted_by
       LEFT JOIN users rv ON rv.id = l.reviewed_by
       ${where}
       ORDER BY l.log_date DESC, s.code ASC`
    )
    .all(...params);

  const headers = [
    'Date',
    'Shed Code',
    'Shed Name',
    'Opening Live Birds',
    'Feed (tons)',
    'Feed Type',
    'Feed Breakdown',
    'Good Eggs',
    'Broken Eggs',
    'Total Eggs',
    'Mortality',
    'Culling',
    'Eggs Sold',
    'Sale Rate (INR)',
    'Sales Value (INR)',
    'Buyer',
    'Vaccine Done',
    'Vaccine Name',
    'Vaccine Method',
    'Vaccine Batch',
    'Status',
    'Submitted By',
    'Reviewed By',
    'Review Note',
    'Supervisor Remarks',
    'Notes',
  ];

  const lines = [headers.join(',')];
  for (const r of attachFeeds(rows.map((row) => ({ ...row, id: row.log_id })))) {
    lines.push(
      [
        r.log_date,
        r.shed_code,
        r.shed_name,
        r.opening_birds ?? '',
        Number(((r.feed_kg || 0) / 1000).toFixed(3)),
        r.feed_type,
        (r.feeds || []).map((f) => `${f.item_name}: ${Number(((f.quantity_kg || 0) / 1000).toFixed(3))} t`).join('; '),
        r.eggs_good,
        r.eggs_broken,
        r.eggs_total,
        r.mortality,
        r.culling,
        r.eggs_sold,
        r.sale_rate,
        r.sales_value,
        r.buyer_name,
        r.vaccine_done ? 'Yes' : 'No',
        r.vaccine_name,
        r.vaccine_method,
        r.vaccine_batch,
        r.status,
        r.submitted_by,
        r.reviewed_by,
        r.review_note,
        r.supervisor_remarks,
        r.notes,
      ]
        .map(csvCell)
        .join(',')
    );
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="poultry-logs-${toLocalDateStr()}.csv"`);
  res.send(lines.join('\n'));
});

app.post('/api/logs', requireAuth, (req, res) => {
  const shedId = Number(req.body?.shed_id);
  const logDate = String(req.body?.log_date || toLocalDateStr()).trim();
  const feedKgInput = Number(req.body?.feed_kg);
  let feedKg = feedKgInput;
  const feedMode = req.body?.feed_mode === 'mixed' ? 'mixed' : 'auto';
  let feedType = String(req.body?.feed_type || (feedMode === 'mixed' ? 'Mixed Feed' : 'Layer Feed')).trim();
  const feedStage = req.body?.feed_stage === 'grower' ? 'grower' : 'layer';
  const feedRowsInput = parseFeedRows(req.body?.feeds);
  let feedRows = [];
  if (feedRowsInput && feedRowsInput.length > 0) {
    const feedErr = validateFeedRows(feedRowsInput);
    if (feedErr) return res.status(400).json({ error: feedErr });
    const summary = summarizeFeedRows(feedRowsInput);
    feedRows = feedRowsInput;
    feedKg = summary.totalKg;
    feedType = summary.label;
  } else if (feedMode === 'mixed') {
    feedType = 'Mixed Feed';
  }
  const eggsGood = Number(req.body?.eggs_good ?? 0);
  const eggsBroken = Number(req.body?.eggs_broken ?? 0);
  const mortality = Number(req.body?.mortality ?? 0);
  const culling = Math.max(0, Math.round(Number(req.body?.culling ?? 0)));
  const isWorker = req.user.role === 'worker';
  const eggsSold = isWorker ? 0 : Math.max(0, Math.round(Number(req.body?.eggs_sold ?? 0)));
  const saleRate = isWorker ? 0 : Math.max(0, Number(req.body?.sale_rate ?? 0));
  const salesValue = Number((eggsSold * saleRate).toFixed(2));
  const buyerName = isWorker ? '' : String(req.body?.buyer_name || '').trim();
  const supervisorRemarks = isWorker ? '' : String(req.body?.supervisor_remarks || '').trim();
  const rawOpening = req.body?.opening_birds;
  const openingBirds =
    rawOpening !== undefined && rawOpening !== null && rawOpening !== ''
      ? Math.max(0, Math.round(Number(rawOpening)))
      : null;
  const vaccineDone = req.body?.vaccine_done ? 1 : 0;
  const vaccineScheduleId = req.body?.vaccine_schedule_id ? Number(req.body.vaccine_schedule_id) : null;
  const vaccineName = vaccineDone ? String(req.body?.vaccine_name || '').trim() : '';
  const vaccineMethod = vaccineDone ? String(req.body?.vaccine_method || '').trim() : '';
  const vaccineBatch = vaccineDone ? String(req.body?.vaccine_batch || '').trim() : '';
  const notes = String(req.body?.notes || '').trim();

  if (!shedId || !db.prepare('SELECT id FROM sheds WHERE id = ?').get(shedId)) {
    return res.status(400).json({ error: 'Please select a valid shed.' });
  }
  if (!canAccessShed(req.user, shedId)) {
    return res.status(403).json({ error: 'You are not assigned to this shed.' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(logDate)) {
    return res.status(400).json({ error: 'Invalid date format (expected YYYY-MM-DD).' });
  }
  if (Number.isNaN(feedKg) || feedKg < 0 || Number.isNaN(eggsGood) || eggsGood < 0 || Number.isNaN(eggsBroken) || eggsBroken < 0 || Number.isNaN(mortality) || mortality < 0) {
    return res.status(400).json({ error: 'Feed, eggs, and mortality must be non-negative numbers.' });
  }
  if (vaccineDone && !vaccineName && !vaccineScheduleId) {
    return res.status(400).json({ error: 'Please select a scheduled vaccine or enter the vaccine name.' });
  }

  let resolvedVaccineName = vaccineName;
  let resolvedMethod = vaccineMethod;
  if (vaccineDone && vaccineScheduleId) {
    const sched = db.prepare('SELECT * FROM vaccine_schedules WHERE id = ?').get(vaccineScheduleId);
    if (sched) {
      if (!resolvedVaccineName) resolvedVaccineName = sched.vaccine_name;
      if (!resolvedMethod) resolvedMethod = sched.method;
    }
  }

  const existing = db
    .prepare('SELECT * FROM daily_logs WHERE shed_id = ? AND log_date = ?')
    .get(shedId, logDate);

  if (existing) {
    return res.status(409).json({
      error: `A daily log for this shed on ${logDate} already exists.`,
      existingLogId: existing.id,
      existingStatus: existing.status,
    });
  }

  const status = 'approved';
  const reviewedBy = req.user.role === 'owner' || req.user.role === 'supervisor' ? req.user.id : null;
  const reviewedAt = reviewedBy ? new Date().toISOString() : null;

  const result = db
    .prepare(
      `INSERT INTO daily_logs (
        shed_id, log_date, submitted_by, opening_birds, feed_kg, feed_type, feed_stage,
        eggs_good, eggs_broken, mortality, culling,
        eggs_sold, sale_rate, sales_value, buyer_name, supervisor_remarks,
        vaccine_done, vaccine_schedule_id, vaccine_name, vaccine_method, vaccine_batch,
        notes, status, reviewed_by, reviewed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      shedId,
      logDate,
      req.user.id,
      openingBirds,
      feedKg,
      feedType,
      feedStage,
      Math.round(eggsGood),
      Math.round(eggsBroken),
      Math.round(mortality),
      culling,
      eggsSold,
      saleRate,
      salesValue,
      buyerName,
      supervisorRemarks,
      vaccineDone,
      vaccineScheduleId,
      resolvedVaccineName,
      resolvedMethod,
      vaccineBatch,
      notes,
      status,
      reviewedBy,
      reviewedAt
    );

  const logId = Number(result.lastInsertRowid);
  if (feedRows.length === 0 && feedKg > 0 && feedMode !== 'mixed') {
    feedRows = [{ feed_item_id: ensureFeedItemByName(db, feedType), quantity_kg: feedKg }];
  }
  saveLogFeeds(logId, feedRows);
  syncVaccineFromLog({
    logId,
    shedId,
    logDate,
    userId: req.user.id,
    vaccineDone,
    vaccineScheduleId,
    vaccineName: resolvedVaccineName,
  });

  const saved = db
    .prepare(
      `SELECT l.*, s.code AS shed_code, s.name AS shed_name,
              u.name AS submitted_by_name, rv.name AS reviewed_by_name
       FROM daily_logs l
       JOIN sheds s ON s.id = l.shed_id
       LEFT JOIN users u ON u.id = l.submitted_by
       LEFT JOIN users rv ON rv.id = l.reviewed_by
       WHERE l.id = ?`
    )
    .get(logId);

  res.status(201).json({ log: attachFeeds([saved])[0] });
});

app.put('/api/logs/:id', requireAuth, (req, res) => {
  const logId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM daily_logs WHERE id = ?').get(logId);
  if (!existing) return res.status(404).json({ error: 'Log not found.' });

  if (!canAccessShed(req.user, existing.shed_id)) {
    return res.status(403).json({ error: 'You cannot edit logs for this shed.' });
  }

  const openingBirds =
    req.body?.opening_birds !== undefined
      ? req.body.opening_birds === '' || req.body.opening_birds === null
        ? null
        : Math.max(0, Math.round(Number(req.body.opening_birds)))
      : existing.opening_birds;
  let feedKg = req.body?.feed_kg != null ? Number(req.body.feed_kg) : existing.feed_kg;
  let feedType = req.body?.feed_type != null ? String(req.body.feed_type).trim() : existing.feed_type;
  const feedStage =
    req.body?.feed_stage === 'grower' || req.body?.feed_stage === 'layer'
      ? req.body.feed_stage
      : existing.feed_stage || 'layer';
  const feedRowsInput = parseFeedRows(req.body?.feeds);
  let replaceFeeds = null;
  const feedMode = req.body?.feed_mode === 'mixed' ? 'mixed' : 'auto';
  if (feedRowsInput && feedRowsInput.length > 0) {
    const feedErr = validateFeedRows(feedRowsInput);
    if (feedErr) return res.status(400).json({ error: feedErr });
    const summary = summarizeFeedRows(feedRowsInput);
    feedKg = summary.totalKg;
    feedType = summary.label;
    replaceFeeds = feedRowsInput;
  } else if (feedMode === 'mixed') {
    feedType = 'Mixed Feed';
    replaceFeeds = [];
  } else if (feedRowsInput) {
    feedKg = feedRowsInput.length > 0 ? feedKg : feedKg;
    replaceFeeds = [];
  } else if (req.body?.feed_kg != null) {
    replaceFeeds = feedKg > 0 ? [{ feed_item_id: ensureFeedItemByName(db, feedType), quantity_kg: feedKg }] : [];
  }
  const eggsGood = req.body?.eggs_good != null ? Math.round(Number(req.body.eggs_good)) : existing.eggs_good;
  const eggsBroken = req.body?.eggs_broken != null ? Math.round(Number(req.body.eggs_broken)) : existing.eggs_broken;
  const mortality = req.body?.mortality != null ? Math.round(Number(req.body.mortality)) : existing.mortality;
  const culling = req.body?.culling != null ? Math.max(0, Math.round(Number(req.body.culling))) : (existing.culling ?? 0);
  const isWorkerEdit = req.user.role === 'worker';
  const eggsSold = isWorkerEdit
    ? (existing.eggs_sold ?? 0)
    : req.body?.eggs_sold != null
    ? Math.max(0, Math.round(Number(req.body.eggs_sold)))
    : (existing.eggs_sold ?? 0);
  const saleRate = isWorkerEdit
    ? (existing.sale_rate ?? 0)
    : req.body?.sale_rate != null
    ? Math.max(0, Number(req.body.sale_rate))
    : (existing.sale_rate ?? 0);
  const salesValue = Number((eggsSold * saleRate).toFixed(2));
  const buyerName = isWorkerEdit
    ? (existing.buyer_name ?? '')
    : req.body?.buyer_name != null
    ? String(req.body.buyer_name).trim()
    : (existing.buyer_name ?? '');
  const supervisorRemarks = isWorkerEdit
    ? (existing.supervisor_remarks ?? '')
    : req.body?.supervisor_remarks != null
    ? String(req.body.supervisor_remarks).trim()
    : (existing.supervisor_remarks ?? '');
  const vaccineDone = req.body?.vaccine_done != null ? (req.body.vaccine_done ? 1 : 0) : existing.vaccine_done;
  const vaccineScheduleId =
    req.body?.vaccine_schedule_id !== undefined
      ? req.body.vaccine_schedule_id
        ? Number(req.body.vaccine_schedule_id)
        : null
      : existing.vaccine_schedule_id;
  let vaccineName = vaccineDone
    ? req.body?.vaccine_name != null
      ? String(req.body.vaccine_name).trim()
      : existing.vaccine_name
    : '';
  let vaccineMethod = vaccineDone
    ? req.body?.vaccine_method != null
      ? String(req.body.vaccine_method).trim()
      : existing.vaccine_method
    : '';
  const vaccineBatch = vaccineDone
    ? req.body?.vaccine_batch != null
      ? String(req.body.vaccine_batch).trim()
      : existing.vaccine_batch
    : '';
  const notes = req.body?.notes != null ? String(req.body.notes).trim() : existing.notes;

  if (feedKg < 0 || eggsGood < 0 || eggsBroken < 0 || mortality < 0) {
    return res.status(400).json({ error: 'Values must be non-negative.' });
  }
  if (vaccineDone && vaccineScheduleId && !vaccineName) {
    const sched = db.prepare('SELECT vaccine_name, method FROM vaccine_schedules WHERE id = ?').get(vaccineScheduleId);
    if (sched) {
      vaccineName = sched.vaccine_name;
      if (!vaccineMethod) vaccineMethod = sched.method;
    }
  }

  // Simplified workflow: edits are saved directly without a pending/flagged review cycle
  const nextStatus = 'approved';

  const reviewedBy =
    req.user.role === 'supervisor' || req.user.role === 'owner'
      ? req.user.id
      : existing.reviewed_by;
  const reviewedAt =
    req.user.role === 'supervisor' || req.user.role === 'owner'
      ? new Date().toISOString()
      : existing.reviewed_at;
  const reviewNote =
    req.body?.review_note != null ? String(req.body.review_note).trim() : '';

  db.prepare(
    `UPDATE daily_logs
     SET opening_birds = ?, feed_kg = ?, feed_type = ?, feed_stage = ?, eggs_good = ?, eggs_broken = ?,
         mortality = ?, culling = ?, eggs_sold = ?, sale_rate = ?, sales_value = ?,
         buyer_name = ?, supervisor_remarks = ?,
         vaccine_done = ?, vaccine_schedule_id = ?, vaccine_name = ?, vaccine_method = ?, vaccine_batch = ?,
         notes = ?, status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ?,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    openingBirds,
    feedKg,
    feedType,
    feedStage,
    eggsGood,
    eggsBroken,
    mortality,
    culling,
    eggsSold,
    saleRate,
    salesValue,
    buyerName,
    supervisorRemarks,
    vaccineDone,
    vaccineScheduleId,
    vaccineName,
    vaccineMethod,
    vaccineBatch,
    notes,
    nextStatus,
    reviewedBy,
    reviewedAt,
    reviewNote,
    logId
  );

  if (replaceFeeds) saveLogFeeds(logId, replaceFeeds);

  // Revert previous linked schedule if unchecked or switched
  if (existing.vaccine_schedule_id && (!vaccineDone || existing.vaccine_schedule_id !== vaccineScheduleId)) {
    db.prepare(
      `UPDATE vaccine_schedules
       SET status = 'scheduled', completed_date = NULL, completed_by = NULL, daily_log_id = NULL
       WHERE id = ? AND daily_log_id = ?`
    ).run(existing.vaccine_schedule_id, logId);
  }
  syncVaccineFromLog({
    logId,
    shedId: existing.shed_id,
    logDate: existing.log_date,
    userId: req.user.id,
    vaccineDone,
    vaccineScheduleId,
    vaccineName,
  });

  const updated = db
    .prepare(
      `SELECT l.*, s.code AS shed_code, s.name AS shed_name,
              u.name AS submitted_by_name, rv.name AS reviewed_by_name
       FROM daily_logs l
       JOIN sheds s ON s.id = l.shed_id
       LEFT JOIN users u ON u.id = l.submitted_by
       LEFT JOIN users rv ON rv.id = l.reviewed_by
       WHERE l.id = ?`
    )
    .get(logId);

  res.json({ log: attachFeeds([updated])[0] });
});

app.delete('/api/logs/:id', requireAuth, requireRole('owner'), (req, res) => {
  const logId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM daily_logs WHERE id = ?').get(logId);
  if (!existing) return res.status(404).json({ error: 'Log not found.' });

  const photoRows = db
    .prepare("SELECT id, file_name FROM photos WHERE entity_type = 'daily_log' AND entity_id = ?")
    .all(logId);

  db.exec('BEGIN');
  try {
    db.prepare("DELETE FROM photos WHERE entity_type = 'daily_log' AND entity_id = ?").run(logId);
    db.prepare('UPDATE vaccine_schedules SET daily_log_id = NULL WHERE daily_log_id = ?').run(logId);
    db.prepare('DELETE FROM daily_log_feeds WHERE log_id = ?').run(logId);
    db.prepare('DELETE FROM daily_logs WHERE id = ?').run(logId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  for (const p of photoRows) {
    if (p.file_name) {
      try {
        fs.unlinkSync(path.join(UPLOADS_DIR, p.file_name));
      } catch {}
    }
  }
  res.json({ deleted: true });
});

app.post('/api/logs/:id/review', requireAuth, requireRole('supervisor', 'owner'), (req, res) => {
  const logId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM daily_logs WHERE id = ?').get(logId);
  if (!existing) return res.status(404).json({ error: 'Log not found.' });

  const action = String(req.body?.status || '').trim();
  if (!['approved', 'flagged', 'pending'].includes(action)) {
    return res.status(400).json({ error: 'Invalid review status.' });
  }
  const reviewNote = String(req.body?.review_note || '').trim();
  if (action === 'flagged' && !reviewNote) {
    return res.status(400).json({ error: 'Please add a short note explaining what needs correction.' });
  }

  db.prepare(
    `UPDATE daily_logs
     SET status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(action, req.user.id, new Date().toISOString(), reviewNote, logId);

  const updated = db
    .prepare(
      `SELECT l.*, s.code AS shed_code, s.name AS shed_name,
              u.name AS submitted_by_name, rv.name AS reviewed_by_name
       FROM daily_logs l
       JOIN sheds s ON s.id = l.shed_id
       LEFT JOIN users u ON u.id = l.submitted_by
       LEFT JOIN users rv ON rv.id = l.reviewed_by
       WHERE l.id = ?`
    )
    .get(logId);

  res.json({ log: attachFeeds([updated])[0] });
});

// ================= VACCINE SCHEDULES =================
app.get('/api/vaccines', requireAuth, (req, res) => {
  const today = toLocalDateStr();
  const { shedId, filter } = req.query;
  const farmId = resolveFarmId(req.user, req.query.farmId);
  const conditions = [];
  const params = [];

  if (farmId != null) {
    conditions.push('s.farm_id = ?');
    params.push(farmId);
  }
  if (shedId && shedId !== 'all') {
    conditions.push('v.shed_id = ?');
    params.push(Number(shedId));
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  let rows = db
    .prepare(
      `SELECT v.*, s.code AS shed_code, s.name AS shed_name, s.placement_date,
              u.name AS completed_by_name
       FROM vaccine_schedules v
       JOIN sheds s ON s.id = v.shed_id
       LEFT JOIN users u ON u.id = v.completed_by
       ${where}
       ORDER BY
         CASE WHEN v.status = 'scheduled' THEN 0 ELSE 1 END,
         v.due_date ASC`
    )
    .all(...params)
    .map((r) => ({
      ...r,
      computed_status: computeVaccineStatus(r, today),
      age_at_due_days: diffDays(r.due_date, r.placement_date),
    }));

  if (filter && filter !== 'all') {
    if (filter === 'pending') {
      rows = rows.filter((r) => r.status === 'scheduled');
    } else {
      rows = rows.filter((r) => r.computed_status === filter);
    }
  }

  res.json({ vaccines: rows, today });
});

app.post('/api/vaccines', requireAuth, requireRole('owner'), (req, res) => {
  const shedIds = Array.isArray(req.body?.shed_ids)
    ? req.body.shed_ids.map(Number).filter((id) => id > 0)
    : req.body?.shed_id
    ? [Number(req.body.shed_id)]
    : [];
  const vaccineName = String(req.body?.vaccine_name || '').trim();
  const method = String(req.body?.method || 'Drinking Water').trim();
  const dose = String(req.body?.dose || '').trim();
  const notes = String(req.body?.notes || '').trim();
  const targetAgeDays =
    req.body?.target_age_days != null && req.body.target_age_days !== ''
      ? Number(req.body.target_age_days)
      : null;
  const explicitDueDate = req.body?.due_date ? String(req.body.due_date).trim() : '';

  if (shedIds.length === 0 || !vaccineName) {
    return res.status(400).json({ error: 'Select at least one shed and enter a vaccine name.' });
  }
  if (!explicitDueDate && (targetAgeDays == null || Number.isNaN(targetAgeDays) || targetAgeDays < 0)) {
    return res.status(400).json({ error: 'Provide either a due date or a target flock age in days.' });
  }

  const created = [];
  const insertStmt = db.prepare(
    `INSERT INTO vaccine_schedules (shed_id, vaccine_name, target_age_days, due_date, method, dose, notes, status, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)`
  );
  const today = toLocalDateStr();

  for (const sid of shedIds) {
    const shed = db.prepare('SELECT id, placement_date FROM sheds WHERE id = ?').get(sid);
    if (!shed) continue;
    const dueDate = explicitDueDate || addDays(shed.placement_date, Math.round(targetAgeDays));
    const info = insertStmt.run(sid, vaccineName, targetAgeDays, dueDate, method, dose, notes, req.user.id);
    const row = db
      .prepare(
        `SELECT v.*, s.code AS shed_code, s.name AS shed_name, s.placement_date
         FROM vaccine_schedules v JOIN sheds s ON s.id = v.shed_id WHERE v.id = ?`
      )
      .get(Number(info.lastInsertRowid));
    created.push({ ...row, computed_status: computeVaccineStatus(row, today) });
  }

  res.status(201).json({ vaccines: created });
});

app.put('/api/vaccines/:id', requireAuth, requireRole('owner'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM vaccine_schedules WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Vaccine schedule entry not found.' });

  const vaccineName = req.body?.vaccine_name != null ? String(req.body.vaccine_name).trim() : existing.vaccine_name;
  const dueDate = req.body?.due_date != null ? String(req.body.due_date).trim() : existing.due_date;
  const method = req.body?.method != null ? String(req.body.method).trim() : existing.method;
  const dose = req.body?.dose != null ? String(req.body.dose).trim() : existing.dose;
  const notes = req.body?.notes != null ? String(req.body.notes).trim() : existing.notes;
  const status = ['scheduled', 'completed', 'skipped'].includes(req.body?.status) ? req.body.status : existing.status;

  let completedDate = existing.completed_date;
  let completedBy = existing.completed_by;
  if (status === 'completed' && !completedDate) {
    completedDate = String(req.body?.completed_date || toLocalDateStr());
    completedBy = req.user.id;
  } else if (status === 'scheduled') {
    completedDate = null;
    completedBy = null;
  }

  db.prepare(
    `UPDATE vaccine_schedules
     SET vaccine_name = ?, due_date = ?, method = ?, dose = ?, notes = ?,
         status = ?, completed_date = ?, completed_by = ?
     WHERE id = ?`
  ).run(vaccineName, dueDate, method, dose, notes, status, completedDate, completedBy, id);

  const updated = db
    .prepare(
      `SELECT v.*, s.code AS shed_code, s.name AS shed_name, s.placement_date, u.name AS completed_by_name
       FROM vaccine_schedules v
       JOIN sheds s ON s.id = v.shed_id
       LEFT JOIN users u ON u.id = v.completed_by
       WHERE v.id = ?`
    )
    .get(id);
  res.json({ vaccine: { ...updated, computed_status: computeVaccineStatus(updated, toLocalDateStr()) } });
});

app.post('/api/vaccines/:id/complete', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM vaccine_schedules WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Vaccine schedule entry not found.' });
  if (!canAccessShed(req.user, existing.shed_id)) {
    return res.status(403).json({ error: 'Not authorized for this shed.' });
  }
  const completedDate = String(req.body?.completed_date || toLocalDateStr());
  db.prepare(
    `UPDATE vaccine_schedules
     SET status = 'completed', completed_date = ?, completed_by = ?
     WHERE id = ?`
  ).run(completedDate, req.user.id, id);

  const updated = db
    .prepare(
      `SELECT v.*, s.code AS shed_code, s.name AS shed_name, s.placement_date, u.name AS completed_by_name
       FROM vaccine_schedules v
       JOIN sheds s ON s.id = v.shed_id
       LEFT JOIN users u ON u.id = v.completed_by
       WHERE v.id = ?`
    )
    .get(id);
  res.json({ vaccine: { ...updated, computed_status: computeVaccineStatus(updated, toLocalDateStr()) } });
});

app.delete('/api/vaccines/:id', requireAuth, requireRole('owner'), (req, res) => {
  const id = Number(req.params.id);
  const info = db.prepare('DELETE FROM vaccine_schedules WHERE id = ?').run(id);
  if (info.changes === 0) return res.status(404).json({ error: 'Not found.' });
  res.json({ deleted: true });
});

// ================= ANALYTICS =================
app.get('/api/analytics', requireAuth, requireRole('owner', 'supervisor'), (req, res) => {
  const today = toLocalDateStr();
  const to = String(req.query.to || today);
  const from = String(req.query.from || addDays(to, -29));
  const farmId = resolveFarmId(req.user, req.query.farmId);
  const shedId = req.query.shedId && req.query.shedId !== 'all' ? Number(req.query.shedId) : null;

  const everyShed = db.prepare("SELECT * FROM sheds WHERE status != 'archived' ORDER BY farm_id ASC, code ASC").all();
  const allSheds = farmId != null ? everyShed.filter((s) => s.farm_id === farmId) : everyShed;
  const targetSheds = shedId ? allSheds.filter((s) => s.id === shedId) : allSheds;
  const targetShedIds = targetSheds.map((s) => s.id);

  if (targetShedIds.length === 0) {
    return res.json({
      range: { from, to, shedId: shedId || 'all' },
      kpis: {
        activeSheds: 0,
        liveBirds: 0,
        totalEggs: 0,
        goodEggs: 0,
        brokenEggs: 0,
        brokenPct: 0,
        totalFeedKg: 0,
        totalMortality: 0,
        mortalityPct: 0,
        avgLayRatePct: 0,
        feedPer100EggsKg: 0,
        feedPerBirdGrams: 0,
        pendingLogs: 0,
        flaggedLogs: 0,
        missingToday: 0,
        vaccinesCompleted: 0,
        vaccinesUpcoming: 0,
        vaccinesOverdue: 0,
        vaccinesDueToday: 0,
      },
      dailyTrend: [],
      shedComparison: [],
    });
  }

  const ph = targetShedIds.map(() => '?').join(',');
  const logs = db
    .prepare(
      `SELECT l.*, s.code AS shed_code, s.name AS shed_name, s.initial_birds
       FROM daily_logs l
       JOIN sheds s ON s.id = l.shed_id
       WHERE l.shed_id IN (${ph}) AND l.log_date >= ? AND l.log_date <= ?
       ORDER BY l.log_date ASC`
    )
    .all(...targetShedIds, from, to);

  // Cumulative mortality before or equal to today per shed for live bird calculation
  const shedStatsMap = new Map();
  let totalLiveBirds = 0;
  let totalInitialBirds = 0;
  let missingToday = 0;
  for (const s of targetSheds) {
    const cumRow = db
      .prepare('SELECT COALESCE(SUM(mortality), 0) AS mort, COALESCE(SUM(culling), 0) AS cull FROM daily_logs WHERE shed_id = ?')
      .get(s.id);
    const live = Math.max(0, s.initial_birds - (cumRow?.mort ?? 0) - (cumRow?.cull ?? 0));
    totalLiveBirds += live;
    totalInitialBirds += s.initial_birds;
    if (s.status === 'active') {
      const hasToday = db
        .prepare('SELECT 1 FROM daily_logs WHERE shed_id = ? AND log_date = ?')
        .get(s.id, today);
      if (!hasToday) missingToday++;
    }
    shedStatsMap.set(s.id, {
      shed_id: s.id,
      code: s.code,
      name: s.name,
      bird_type: s.bird_type,
      live_birds: live,
      initial_birds: s.initial_birds,
      days_logged: 0,
      eggs_good: 0,
      eggs_broken: 0,
      eggs_total: 0,
      feed_kg: 0,
      mortality: 0,
      culling: 0,
      eggs_sold: 0,
      sales_value: 0,
      vaccines_done: 0,
    });
  }

  const dailyMap = new Map();
  let totalGood = 0;
  let totalBroken = 0;
  let totalFeed = 0;
  let totalMort = 0;
  let totalCull = 0;
  let logEggsSold = 0;
  let logSalesVal = 0;
  let pendingLogs = 0;
  let flaggedLogs = 0;
  let totalBirdDays = 0;

  for (const l of logs) {
    const totalEggs = l.eggs_good + l.eggs_broken;
    totalGood += l.eggs_good;
    totalBroken += l.eggs_broken;
    totalFeed += l.feed_kg;
    totalMort += l.mortality;
    totalCull += l.culling ?? 0;
    logEggsSold += l.eggs_sold ?? 0;
    logSalesVal += l.sales_value ?? 0;
    if (l.status === 'pending') pendingLogs++;
    if (l.status === 'flagged') flaggedLogs++;

    const st = shedStatsMap.get(l.shed_id);
    if (st) {
      st.days_logged += 1;
      st.eggs_good += l.eggs_good;
      st.eggs_broken += l.eggs_broken;
      st.eggs_total += totalEggs;
      st.feed_kg += l.feed_kg;
      st.mortality += l.mortality;
      st.culling += l.culling ?? 0;
      st.eggs_sold += l.eggs_sold ?? 0;
      st.sales_value += l.sales_value ?? 0;
      if (l.vaccine_done) st.vaccines_done += 1;
      totalBirdDays += st.live_birds;
    }

    const dm = dailyMap.get(l.log_date) || {
      date: l.log_date,
      eggs_good: 0,
      eggs_broken: 0,
      eggs_total: 0,
      feed_kg: 0,
      mortality: 0,
      bird_count: 0,
    };
    dm.eggs_good += l.eggs_good;
    dm.eggs_broken += l.eggs_broken;
    dm.eggs_total += totalEggs;
    dm.feed_kg = Number((dm.feed_kg + l.feed_kg).toFixed(1));
    dm.mortality += l.mortality;
    dm.bird_count += st ? st.live_birds : 0;
    dailyMap.set(l.log_date, dm);
  }

  const totalEggs = totalGood + totalBroken;
  const { dailyRows: profitRows, latestEggRate, latestFeedRate } = buildDailyProfitData({
    targetShedIds,
    from,
    to,
  });
  const profitByDate = new Map(profitRows.map((r) => [r.date, r]));

  const dailyTrend = Array.from(dailyMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => {
      const pr = profitByDate.get(d.date);
      return {
        ...d,
        eggs_trays: Number((d.eggs_good / 30).toFixed(2)),
        egg_rate_per_tray: pr?.effective_egg_rate ?? 0,
        feed_rate_per_kg: pr?.effective_feed_rate ?? 0,
        egg_revenue: pr?.egg_revenue ?? 0,
        feed_cost: pr?.feed_cost ?? 0,
        daily_profit: pr?.daily_profit ?? 0,
        lay_rate_pct: d.bird_count > 0 ? Number(((d.eggs_total / d.bird_count) * 100).toFixed(1)) : 0,
      };
    });

  const totalEggRevenue = Number(profitRows.reduce((s, r) => s + r.egg_revenue, 0).toFixed(2));
  const totalFeedCost = Number(profitRows.reduce((s, r) => s + r.feed_cost, 0).toFixed(2));
  const totalProfit = Number((totalEggRevenue - totalFeedCost).toFixed(2));
  const totalEggTrays = Number((totalGood / 30).toFixed(2));
  const avgProfitPerDay = profitRows.length > 0 ? Number((totalProfit / profitRows.length).toFixed(2)) : 0;

  const shedComparison = Array.from(shedStatsMap.values()).map((st) => {
    const birdDays = st.live_birds * st.days_logged;
    return {
      ...st,
      feed_kg: Number(st.feed_kg.toFixed(1)),
      lay_rate_pct: birdDays > 0 ? Number(((st.eggs_total / birdDays) * 100).toFixed(1)) : 0,
      broken_pct: st.eggs_total > 0 ? Number(((st.eggs_broken / st.eggs_total) * 100).toFixed(2)) : 0,
      mortality_pct: st.initial_birds > 0 ? Number(((st.mortality / st.initial_birds) * 100).toFixed(2)) : 0,
      feed_per_100_eggs_kg: st.eggs_total > 0 ? Number(((st.feed_kg / st.eggs_total) * 100).toFixed(2)) : 0,
      feed_per_bird_g: birdDays > 0 ? Number(((st.feed_kg * 1000) / birdDays).toFixed(1)) : 0,
    };
  });

  // Vaccine summary across target sheds
  const vaccines = db
    .prepare(`SELECT status, due_date FROM vaccine_schedules WHERE shed_id IN (${ph})`)
    .all(...targetShedIds);
  let vaccinesCompleted = 0;
  let vaccinesOverdue = 0;
  let vaccinesDueToday = 0;
  let vaccinesUpcoming = 0;
  for (const v of vaccines) {
    const cs = computeVaccineStatus(v, today);
    if (cs === 'completed') vaccinesCompleted++;
    else if (cs === 'overdue') vaccinesOverdue++;
    else if (cs === 'due_today') vaccinesDueToday++;
    else if (cs === 'upcoming') vaccinesUpcoming++;
  }

  // Feed used per feed item (ingredient mix)
  const feedByType = db
    .prepare(
      `SELECT i.name AS feed_type, c.name AS category, COALESCE(SUM(f.quantity_kg), 0) AS kg
       FROM daily_log_feeds f
       JOIN daily_logs l ON l.id = f.log_id
       JOIN feed_items i ON i.id = f.feed_item_id
       JOIN feed_categories c ON c.id = i.category_id
       WHERE l.shed_id IN (${ph}) AND l.log_date >= ? AND l.log_date <= ?
       GROUP BY i.id
       ORDER BY kg DESC`
    )
    .all(...targetShedIds, from, to)
    .map((r) => ({ ...r, kg: Number(r.kg.toFixed(1)) }));

  // Sales & stock KPIs
  const extraSaleQuery = shedId
    ? db
        .prepare(
          'SELECT COALESCE(SUM(quantity_eggs), 0) AS qty, COALESCE(SUM(total_amount), 0) AS amt FROM egg_sales WHERE shed_id = ? AND sale_date >= ? AND sale_date <= ?'
        )
        .get(shedId, from, to)
    : db
        .prepare(
          'SELECT COALESCE(SUM(quantity_eggs), 0) AS qty, COALESCE(SUM(total_amount), 0) AS amt FROM egg_sales WHERE sale_date >= ? AND sale_date <= ?'
        )
        .get(from, to);

  const todayLogSales = db
    .prepare('SELECT COALESCE(SUM(sales_value), 0) AS amt FROM daily_logs WHERE log_date = ?')
    .get(today).amt;
  const todayExtraSales = db
    .prepare('SELECT COALESCE(SUM(total_amount), 0) AS amt FROM egg_sales WHERE sale_date = ?')
    .get(today).amt;

  const allGoodEggs = db.prepare('SELECT COALESCE(SUM(eggs_good), 0) AS total FROM daily_logs').get().total;
  const allLogSold = db.prepare('SELECT COALESCE(SUM(eggs_sold), 0) AS total FROM daily_logs').get().total;
  const allExtraSold = db.prepare('SELECT COALESCE(SUM(quantity_eggs), 0) AS total FROM egg_sales').get().total;
  const currentEggStock = allGoodEggs - allLogSold - allExtraSold;

  const allFeedIn = db.prepare('SELECT COALESCE(SUM(quantity_kg), 0) AS total FROM feed_stock_txns').get().total;
  const allFeedUsed = db.prepare('SELECT COALESCE(SUM(feed_kg), 0) AS total FROM daily_logs').get().total;
  const currentFeedStockKg = Number((allFeedIn - allFeedUsed).toFixed(1));

  const medCostRow = shedId
    ? db
        .prepare('SELECT COALESCE(SUM(cost), 0) AS total FROM medicine_logs WHERE shed_id = ? AND log_date >= ? AND log_date <= ?')
        .get(shedId, from, to)
    : db
        .prepare('SELECT COALESCE(SUM(cost), 0) AS total FROM medicine_logs WHERE log_date >= ? AND log_date <= ?')
        .get(from, to);

  res.json({
    range: { from, to, shedId: shedId || 'all' },
    kpis: {
      activeSheds: targetSheds.filter((s) => s.status === 'active').length,
      liveBirds: totalLiveBirds,
      totalEggs,
      goodEggs: totalGood,
      brokenEggs: totalBroken,
      totalEggTrays,
      totalEggRevenue,
      totalFeedCost,
      totalProfit,
      avgProfitPerDay,
      latestEggRatePerTray: latestEggRate,
      latestFeedRatePerKg: latestFeedRate,
      brokenPct: totalEggs > 0 ? Number(((totalBroken / totalEggs) * 100).toFixed(2)) : 0,
      totalFeedKg: Number(totalFeed.toFixed(1)),
      totalMortality: totalMort,
      totalCulling: totalCull,
      mortalityPct: totalInitialBirds > 0 ? Number(((totalMort / totalInitialBirds) * 100).toFixed(2)) : 0,
      avgLayRatePct: totalBirdDays > 0 ? Number(((totalEggs / totalBirdDays) * 100).toFixed(1)) : 0,
      feedPer100EggsKg: totalEggs > 0 ? Number(((totalFeed / totalEggs) * 100).toFixed(2)) : 0,
      feedPerBirdGrams: totalBirdDays > 0 ? Number(((totalFeed * 1000) / totalBirdDays).toFixed(1)) : 0,
      totalEggsSold: logEggsSold + (extraSaleQuery?.qty ?? 0),
      totalSalesValue: Number((logSalesVal + (extraSaleQuery?.amt ?? 0)).toFixed(2)),
      todaySalesValue: Number((todayLogSales + todayExtraSales).toFixed(2)),
      currentEggStock,
      currentFeedStockKg,
      totalMedicineCost: Number((medCostRow?.total ?? 0).toFixed(2)),
      pendingLogs,
      flaggedLogs,
      missingToday,
      vaccinesCompleted,
      vaccinesUpcoming,
      vaccinesOverdue,
      vaccinesDueToday,
    },
    dailyTrend,
    shedComparison,
    feedByType,
    farmComparison: (() => {
      if (req.user.role !== 'owner') return [];
      const allFarms = db.prepare('SELECT id, name, code, location FROM farms WHERE active = 1 ORDER BY id ASC').all();
      return allFarms.map((f) => {
        const fSheds = everyShed.filter((s) => s.farm_id === f.id);
        const fShedIds = fSheds.map((s) => s.id);
        let fLive = 0;
        let fMissing = 0;
        for (const s of fSheds) {
          const cum = db.prepare('SELECT COALESCE(SUM(mortality), 0) AS m, COALESCE(SUM(culling), 0) AS c FROM daily_logs WHERE shed_id = ?').get(s.id);
          fLive += Math.max(0, s.initial_birds - (cum?.m ?? 0) - (cum?.c ?? 0));
          if (s.status === 'active' && !db.prepare('SELECT 1 FROM daily_logs WHERE shed_id = ? AND log_date = ?').get(s.id, today)) fMissing++;
        }
        const fProf = buildDailyProfitData({ targetShedIds: fShedIds, from, to });
        const fTrays = Number(fProf.dailyRows.reduce((a, r) => a + r.eggs_trays, 0).toFixed(1));
        const fGood = fProf.dailyRows.reduce((a, r) => a + r.eggs_good, 0);
        const fBroken = fProf.dailyRows.reduce((a, r) => a + r.eggs_broken, 0);
        const fFeed = Number(fProf.dailyRows.reduce((a, r) => a + r.feed_kg, 0).toFixed(1));
        const fRev = Number(fProf.dailyRows.reduce((a, r) => a + r.egg_revenue, 0).toFixed(2));
        const fCost = Number(fProf.dailyRows.reduce((a, r) => a + r.feed_cost, 0).toFixed(2));
        const fDaysLogged = fShedIds.length > 0
          ? db.prepare(`SELECT COUNT(*) AS cnt FROM daily_logs WHERE shed_id IN (${fShedIds.map(() => '?').join(',')}) AND log_date >= ? AND log_date <= ?`).get(...fShedIds, from, to).cnt
          : 0;
        const avgBirdDays = fSheds.length > 0 ? fLive * (fDaysLogged / fSheds.length) : 0;
        return {
          farm_id: f.id,
          code: f.code,
          name: f.name,
          location: f.location || '',
          shed_count: fSheds.length,
          live_birds: fLive,
          missing_today: fMissing,
          eggs_trays: fTrays,
          damage_eggs: fBroken,
          feed_kg: fFeed,
          lay_rate_pct: avgBirdDays > 0 ? Number((((fGood + fBroken) / avgBirdDays) * 100).toFixed(1)) : 0,
          egg_revenue: fRev,
          feed_cost: fCost,
          net_profit: Number((fRev - fCost).toFixed(2)),
        };
      });
    })(),
  });
});

// ================= DAILY RATES & PROFIT ENGINE (OWNER) =================
function getLatestRatesSummary() {
  const lastDaily = db
    .prepare('SELECT egg_rate_per_tray, feed_rate_per_kg FROM daily_rates ORDER BY rate_date DESC LIMIT 1')
    .get();
  const activeItems = db
    .prepare(
      `SELECT i.id, i.name, c.name AS category_name
       FROM feed_items i
       JOIN feed_categories c ON c.id = i.category_id
       WHERE i.active = 1 AND c.active = 1
       ORDER BY c.sort_order ASC, i.sort_order ASC, i.id ASC`
    )
    .all();
  const rateStmt = db.prepare(
    'SELECT rate_per_kg, rate_date FROM feed_item_rates WHERE feed_item_id = ? ORDER BY rate_date DESC LIMIT 1'
  );
  const ingredientRates = activeItems.map((it) => {
    const latest = rateStmt.get(it.id);
    return {
      feed_item_id: it.id,
      item_name: it.name,
      category_name: it.category_name,
      rate_per_kg: latest ? Number(latest.rate_per_kg) : 0,
      rate_date: latest ? latest.rate_date : null,
    };
  });
  return {
    latestEggRate: Number(lastDaily?.egg_rate_per_tray ?? 0),
    latestFeedRate: Number(lastDaily?.feed_rate_per_kg ?? 0),
    ingredientRates,
  };
}

function buildDailyProfitData({ targetShedIds, from, to }) {
  if (!targetShedIds || targetShedIds.length === 0) {
    return { dailyRows: [], ...getLatestRatesSummary() };
  }
  const ph = targetShedIds.map(() => '?').join(',');
  const logs = db
    .prepare(
      `SELECT l.id, l.log_date, l.eggs_good, l.eggs_broken, l.feed_kg, l.mortality, l.culling
       FROM daily_logs l
       WHERE l.shed_id IN (${ph}) AND l.log_date >= ? AND l.log_date <= ?
       ORDER BY l.log_date ASC`
    )
    .all(...targetShedIds, from, to);

  const logIds = logs.map((l) => l.id);
  const feedsByLog = new Map();
  const eggPhotosByLog = new Map();
  if (logIds.length > 0) {
    const idPh = logIds.map(() => '?').join(',');
    const fRows = db
      .prepare(
        `SELECT f.log_id, f.feed_item_id, f.quantity_kg, i.name AS item_name
         FROM daily_log_feeds f
         JOIN feed_items i ON i.id = f.feed_item_id
         WHERE f.log_id IN (${idPh})`
      )
      .all(...logIds);
    for (const r of fRows) {
      const arr = feedsByLog.get(r.log_id) || [];
      arr.push(r);
      feedsByLog.set(r.log_id, arr);
    }

    const pRows = db
      .prepare(
        `SELECT p.*, u.name AS uploaded_by_name
         FROM photos p
         LEFT JOIN users u ON u.id = p.uploaded_by
         WHERE p.entity_type = 'daily_log' AND p.photo_kind = 'egg_trays' AND p.entity_id IN (${idPh})
         ORDER BY p.id ASC`
      )
      .all(...logIds);
    for (const pr of pRows) {
      const arr = eggPhotosByLog.get(pr.entity_id) || [];
      arr.push(formatPhotoRow(pr));
      eggPhotosByLog.set(pr.entity_id, arr);
    }
  }

  const allDailyRates = db
    .prepare('SELECT rate_date, egg_rate_per_tray, feed_rate_per_kg, notes FROM daily_rates ORDER BY rate_date ASC')
    .all();
  const dailyRateExact = new Map(allDailyRates.map((r) => [r.rate_date, r]));

  const allItemRates = db
    .prepare('SELECT feed_item_id, rate_date, rate_per_kg FROM feed_item_rates ORDER BY rate_date ASC')
    .all();
  const itemRatesMap = new Map();
  for (const ir of allItemRates) {
    const arr = itemRatesMap.get(ir.feed_item_id) || [];
    arr.push(ir);
    itemRatesMap.set(ir.feed_item_id, arr);
  }

  const getDailyFallback = (date) => {
    let best = null;
    for (const r of allDailyRates) {
      if (r.rate_date <= date) best = r;
      else break;
    }
    return best || allDailyRates[0] || null;
  };

  const getItemRateForDate = (itemId, date) => {
    const arr = itemRatesMap.get(itemId);
    if (!arr || arr.length === 0) return null;
    let best = null;
    for (const r of arr) {
      if (r.rate_date <= date) best = r;
      else break;
    }
    return best ? Number(best.rate_per_kg) : null;
  };

  // Group logs by date
  const byDate = new Map();
  for (const l of logs) {
    const d = byDate.get(l.log_date) || {
      date: l.log_date,
      shed_count: 0,
      eggs_good: 0,
      eggs_broken: 0,
      feed_kg: 0,
      mortality: 0,
      culling: 0,
      feeds: new Map(), // item_name -> { feed_item_id, item_name, quantity_kg }
      egg_photos: [],
    };
    d.shed_count += 1;
    d.eggs_good += l.eggs_good;
    d.eggs_broken += l.eggs_broken;
    d.feed_kg += l.feed_kg;
    d.mortality += l.mortality;
    d.culling += l.culling ?? 0;

    const ep = eggPhotosByLog.get(l.id) || [];
    if (ep.length > 0) d.egg_photos.push(...ep);

    const logFeeds = feedsByLog.get(l.id) || [];
    for (const f of logFeeds) {
      const prev = d.feeds.get(f.feed_item_id) || {
        feed_item_id: f.feed_item_id,
        item_name: f.item_name,
        quantity_kg: 0,
      };
      prev.quantity_kg += f.quantity_kg;
      d.feeds.set(f.feed_item_id, prev);
    }
    byDate.set(l.log_date, d);
  }

  const dailyRows = Array.from(byDate.values())
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((d) => {
      const exact = dailyRateExact.get(d.date) || null;
      const fallback = getDailyFallback(d.date);
      const effectiveEggRate = exact && exact.egg_rate_per_tray > 0
        ? Number(exact.egg_rate_per_tray)
        : Number(fallback?.egg_rate_per_tray ?? 0);
      const effectiveFeedRate = exact && exact.feed_rate_per_kg > 0
        ? Number(exact.feed_rate_per_kg)
        : Number(fallback?.feed_rate_per_kg ?? 0);

      const feedList = Array.from(d.feeds.values()).map((f) => ({
        ...f,
        quantity_kg: Number(f.quantity_kg.toFixed(1)),
      }));

      // Fallback batch cost_per_kg on or before date (for 1-box Mixed Feed logs)
      const batchFallbackRow = db
        .prepare(
          'SELECT cost_per_kg FROM feed_batches WHERE batch_date <= ? AND cost_per_kg > 0 ORDER BY batch_date DESC, id DESC LIMIT 1'
        )
        .get(d.date);
      const batchCostPerKg = Number(batchFallbackRow?.cost_per_kg ?? 0);

      // If owner explicitly saved a day-level feed_rate_per_kg > 0, use it for that day;
      // otherwise compute exact ingredient cost (item rate if set, else latest batch cost, else fallback feed_rate_per_kg)
      let feedCost = 0;
      let costSource = 'fallback';
      if (exact && exact.feed_rate_per_kg > 0) {
        feedCost = d.feed_kg * Number(exact.feed_rate_per_kg);
        costSource = 'daily_override';
      } else if (feedList.length > 0) {
        let usedItemRate = false;
        let sum = 0;
        let accountedKg = 0;
        for (const f of feedList) {
          const itemRate = getItemRateForDate(f.feed_item_id, d.date);
          if (itemRate != null && itemRate > 0) {
            sum += f.quantity_kg * itemRate;
            usedItemRate = true;
          } else {
            sum += f.quantity_kg * (batchCostPerKg > 0 ? batchCostPerKg : effectiveFeedRate);
          }
          accountedKg += f.quantity_kg;
        }
        if (d.feed_kg > accountedKg + 0.01) {
          sum += (d.feed_kg - accountedKg) * (batchCostPerKg > 0 ? batchCostPerKg : effectiveFeedRate);
        }
        feedCost = sum;
        costSource = usedItemRate ? 'ingredients' : 'fallback';
      } else if (batchCostPerKg > 0) {
        feedCost = d.feed_kg * batchCostPerKg;
        costSource = 'batch';
      } else {
        feedCost = d.feed_kg * effectiveFeedRate;
      }

      const eggsTrays = Number((d.eggs_good / 30).toFixed(2));
      const totalTrays = Number(((d.eggs_good + d.eggs_broken) / 30).toFixed(2));
      const eggRevenue = Number((eggsTrays * effectiveEggRate).toFixed(2));
      feedCost = Number(feedCost.toFixed(2));
      const dailyProfit = Number((eggRevenue - feedCost).toFixed(2));
      const impliedFeedRate = d.feed_kg > 0 ? Number((feedCost / d.feed_kg).toFixed(2)) : effectiveFeedRate;

      return {
        date: d.date,
        shed_count: d.shed_count,
        eggs_good: d.eggs_good,
        eggs_broken: d.eggs_broken,
        eggs_trays: eggsTrays,
        total_trays: totalTrays,
        feed_kg: Number(d.feed_kg.toFixed(1)),
        mortality: d.mortality,
        culling: d.culling,
        feeds: feedList,
        egg_photos: d.egg_photos,
        saved_egg_rate: exact ? Number(exact.egg_rate_per_tray) : null,
        saved_feed_rate: exact ? Number(exact.feed_rate_per_kg) : null,
        notes: exact?.notes || '',
        effective_egg_rate: effectiveEggRate,
        effective_feed_rate: impliedFeedRate,
        cost_source: costSource,
        egg_revenue: eggRevenue,
        feed_cost: feedCost,
        daily_profit: dailyProfit,
      };
    });

  const lastDaily = allDailyRates[allDailyRates.length - 1] || null;
  const activeItems = db
    .prepare(
      `SELECT i.id, i.name, c.name AS category_name
       FROM feed_items i
       JOIN feed_categories c ON c.id = i.category_id
       WHERE i.active = 1
       ORDER BY c.sort_order ASC, i.sort_order ASC, i.id ASC`
    )
    .all();
  const ingredientRates = activeItems.map((it) => {
    const arr = itemRatesMap.get(it.id) || [];
    const latest = arr[arr.length - 1] || null;
    return {
      feed_item_id: it.id,
      item_name: it.name,
      category_name: it.category_name,
      rate_per_kg: latest ? Number(latest.rate_per_kg) : 0,
      rate_date: latest ? latest.rate_date : null,
    };
  });

  return {
    dailyRows,
    latestEggRate: Number(lastDaily?.egg_rate_per_tray ?? 0),
    latestFeedRate: Number(lastDaily?.feed_rate_per_kg ?? 0),
    ingredientRates,
  };
}

app.get('/api/daily-rates', requireAuth, requireRole('owner'), (req, res) => {
  const today = toLocalDateStr();
  const to = String(req.query.to || today);
  const from = String(req.query.from || addDays(to, -29));
  const shedId = req.query.shedId && req.query.shedId !== 'all' ? Number(req.query.shedId) : null;
  const farmId = resolveFarmId(req.user, req.query.farmId);
  const everyShed = db.prepare("SELECT id, farm_id FROM sheds WHERE status != 'archived'").all();
  const allSheds = farmId != null ? everyShed.filter((s) => s.farm_id === farmId) : everyShed;
  const targetShedIds = shedId ? allSheds.filter((s) => s.id === shedId).map((s) => s.id) : allSheds.map((s) => s.id);
  const result = buildDailyProfitData({ targetShedIds, from, to });
  res.json({ range: { from, to, shedId: shedId || 'all', farmId: farmId ?? 'all' }, ...result });
});

app.put('/api/daily-rates/:date', requireAuth, requireRole('owner'), (req, res) => {
  const rateDate = String(req.params.date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rateDate)) {
    return res.status(400).json({ error: 'Invalid date format (expected YYYY-MM-DD).' });
  }
  const eggRate = Math.max(0, Number(req.body?.egg_rate_per_tray ?? 0));
  const feedRate = Math.max(0, Number(req.body?.feed_rate_per_kg ?? 0));
  const notes = String(req.body?.notes || '').trim();
  if (Number.isNaN(eggRate) || Number.isNaN(feedRate)) {
    return res.status(400).json({ error: 'Enter valid numeric rates.' });
  }

  db.prepare(
    `INSERT INTO daily_rates (rate_date, egg_rate_per_tray, feed_rate_per_kg, notes, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(rate_date) DO UPDATE SET
       egg_rate_per_tray = excluded.egg_rate_per_tray,
       feed_rate_per_kg = excluded.feed_rate_per_kg,
       notes = excluded.notes,
       updated_by = excluded.updated_by,
       updated_at = datetime('now')`
  ).run(rateDate, eggRate, feedRate, notes, req.user.id);

  res.json({ ok: true, rate_date: rateDate, egg_rate_per_tray: eggRate, feed_rate_per_kg: feedRate, notes });
});

app.put('/api/feed-item-rates', requireAuth, requireRole('owner'), (req, res) => {
  const feedItemId = Number(req.body?.feed_item_id);
  const ratePerKg = Math.max(0, Number(req.body?.rate_per_kg ?? 0));
  const rateDate = String(req.body?.rate_date || toLocalDateStr()).trim();
  if (!feedItemId || !db.prepare('SELECT id FROM feed_items WHERE id = ?').get(feedItemId)) {
    return res.status(400).json({ error: 'Select a valid feed ingredient.' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rateDate) || Number.isNaN(ratePerKg)) {
    return res.status(400).json({ error: 'Enter a valid date and rate per kg.' });
  }

  db.prepare(
    `INSERT INTO feed_item_rates (feed_item_id, rate_date, rate_per_kg, updated_by, updated_at)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(feed_item_id, rate_date) DO UPDATE SET
       rate_per_kg = excluded.rate_per_kg,
       updated_by = excluded.updated_by,
       updated_at = datetime('now')`
  ).run(feedItemId, rateDate, ratePerKg, req.user.id);

  res.json({ ok: true, feed_item_id: feedItemId, rate_date: rateDate, rate_per_kg: ratePerKg });
});

// ================= EGG STOCK =================
app.get('/api/egg-stock', requireAuth, requireRole('owner', 'supervisor'), (req, res) => {
  const farmId = resolveFarmId(req.user, req.query.farmId);
  const prodTotals = farmId != null
    ? db.prepare('SELECT COALESCE(SUM(l.eggs_good), 0) AS good_eggs, COALESCE(SUM(l.eggs_broken), 0) AS broken_eggs, COALESCE(SUM(l.eggs_sold), 0) AS log_sold FROM daily_logs l JOIN sheds s ON s.id = l.shed_id WHERE s.farm_id = ?').get(farmId)
    : db.prepare('SELECT COALESCE(SUM(eggs_good), 0) AS good_eggs, COALESCE(SUM(eggs_broken), 0) AS broken_eggs, COALESCE(SUM(eggs_sold), 0) AS log_sold FROM daily_logs').get();
  const extraSold = farmId != null
    ? db.prepare('SELECT COALESCE(SUM(quantity_eggs), 0) AS total FROM egg_sales WHERE farm_id = ?').get(farmId).total
    : db.prepare('SELECT COALESCE(SUM(quantity_eggs), 0) AS total FROM egg_sales').get().total;
  const totalSold = (prodTotals.log_sold ?? 0) + (extraSold ?? 0);
  const currentStock = (prodTotals.good_eggs ?? 0) - totalSold;

  const dailyProd = farmId != null
    ? db.prepare('SELECT l.log_date AS date, SUM(l.eggs_good) AS good_eggs, SUM(l.eggs_broken) AS broken_eggs, SUM(l.eggs_sold) AS log_sold FROM daily_logs l JOIN sheds s ON s.id = l.shed_id WHERE s.farm_id = ? GROUP BY l.log_date ORDER BY l.log_date DESC LIMIT 60').all(farmId)
    : db.prepare('SELECT log_date AS date, SUM(eggs_good) AS good_eggs, SUM(eggs_broken) AS broken_eggs, SUM(eggs_sold) AS log_sold FROM daily_logs GROUP BY log_date ORDER BY log_date DESC LIMIT 60').all();
  const dailyExtraSales = farmId != null
    ? db.prepare('SELECT sale_date AS date, SUM(quantity_eggs) AS extra_sold FROM egg_sales WHERE farm_id = ? GROUP BY sale_date').all(farmId)
    : db.prepare('SELECT sale_date AS date, SUM(quantity_eggs) AS extra_sold FROM egg_sales GROUP BY sale_date').all();
  const extraByDate = new Map(dailyExtraSales.map((r) => [r.date, r.extra_sold]));
  const dateSet = new Set([...dailyProd.map((r) => r.date), ...dailyExtraSales.map((r) => r.date)]);
  const prodByDate = new Map(dailyProd.map((r) => [r.date, r]));

  const movements = Array.from(dateSet)
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 45)
    .map((date) => {
      const p = prodByDate.get(date);
      const good = p?.good_eggs ?? 0;
      const broken = p?.broken_eggs ?? 0;
      const sold = (p?.log_sold ?? 0) + (extraByDate.get(date) ?? 0);
      return {
        date,
        good_eggs: good,
        broken_eggs: broken,
        sold_eggs: sold,
        net_change: good - sold,
      };
    });

  res.json({
    summary: {
      total_good_eggs: prodTotals.good_eggs ?? 0,
      total_broken_eggs: prodTotals.broken_eggs ?? 0,
      total_sold_eggs: totalSold,
      current_stock_eggs: currentStock,
      current_stock_trays: Number((currentStock / 30).toFixed(1)),
    },
    movements,
  });
});

// ================= FEED CATALOG (CATEGORIES & ITEMS) =================
app.get('/api/feed-catalog', requireAuth, (req, res) => {
  const includeInactive = req.query.includeInactive === 'true' && req.user.role === 'owner';
  const cats = includeInactive
    ? db.prepare('SELECT * FROM feed_categories ORDER BY sort_order ASC, name ASC').all()
    : db.prepare('SELECT * FROM feed_categories WHERE active = 1 ORDER BY sort_order ASC, name ASC').all();
  const items = includeInactive
    ? db.prepare('SELECT * FROM feed_items ORDER BY sort_order ASC, id ASC').all()
    : db.prepare('SELECT * FROM feed_items WHERE active = 1 ORDER BY sort_order ASC, id ASC').all();

  const itemsByCat = new Map();
  for (const it of items) {
    const arr = itemsByCat.get(it.category_id) || [];
    arr.push({ ...it, active: Boolean(it.active) });
    itemsByCat.set(it.category_id, arr);
  }

  res.json({
    categories: cats.map((c) => ({
      ...c,
      active: Boolean(c.active),
      items: itemsByCat.get(c.id) || [],
    })),
  });
});

app.post('/api/feed-categories', requireAuth, requireRole('owner', 'supervisor'), (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Category name is required.' });

  const existing = db.prepare('SELECT * FROM feed_categories WHERE name = ?').get(name);
  if (existing) {
    if (!existing.active) {
      db.prepare('UPDATE feed_categories SET active = 1 WHERE id = ?').run(existing.id);
      return res.status(200).json({ category: { ...existing, active: true, items: [] } });
    }
    return res.status(409).json({ error: `Category "${name}" already exists.` });
  }

  const maxSort = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM feed_categories').get().m;
  const info = db
    .prepare('INSERT INTO feed_categories (name, sort_order, active) VALUES (?, ?, 1)')
    .run(name, maxSort + 1);
  const created = db.prepare('SELECT * FROM feed_categories WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ category: { ...created, active: true, items: [] } });
});

app.delete('/api/feed-categories/:id', requireAuth, requireRole('owner'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM feed_categories WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Category not found.' });

  const itemCount = db.prepare('SELECT COUNT(*) AS cnt FROM feed_items WHERE category_id = ?').get(id).cnt;
  if (itemCount > 0) {
    db.prepare('UPDATE feed_categories SET active = 0 WHERE id = ?').run(id);
    db.prepare('UPDATE feed_items SET active = 0 WHERE category_id = ?').run(id);
    return res.json({ archived: true });
  }
  db.prepare('DELETE FROM feed_categories WHERE id = ?').run(id);
  res.json({ deleted: true });
});

app.post('/api/feed-items', requireAuth, requireRole('owner', 'supervisor'), (req, res) => {
  const categoryId = Number(req.body?.category_id);
  const name = String(req.body?.name || '').trim();
  if (!categoryId || !name) {
    return res.status(400).json({ error: 'Category and feed name are required.' });
  }
  const cat = db.prepare('SELECT id FROM feed_categories WHERE id = ?').get(categoryId);
  if (!cat) return res.status(404).json({ error: 'Category not found.' });

  const existing = db.prepare('SELECT * FROM feed_items WHERE name = ?').get(name);
  if (existing) {
    if (!existing.active) {
      db.prepare('UPDATE feed_items SET active = 1, category_id = ? WHERE id = ?').run(categoryId, existing.id);
      return res.status(200).json({ item: { ...existing, category_id: categoryId, active: true } });
    }
    return res.status(409).json({ error: `Feed item "${name}" already exists.` });
  }

  const info = db
    .prepare('INSERT INTO feed_items (category_id, name, active) VALUES (?, ?, 1)')
    .run(categoryId, name);
  const created = db.prepare('SELECT * FROM feed_items WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ item: { ...created, active: true } });
});

app.delete('/api/feed-items/:id', requireAuth, requireRole('owner'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM feed_items WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Feed item not found.' });

  const usedInLogs = db.prepare('SELECT COUNT(*) AS cnt FROM daily_log_feeds WHERE feed_item_id = ?').get(id).cnt;
  const usedInTxns = db.prepare('SELECT COUNT(*) AS cnt FROM feed_stock_txns WHERE feed_item_id = ?').get(id).cnt;
  if (usedInLogs > 0 || usedInTxns > 0) {
    db.prepare('UPDATE feed_items SET active = 0 WHERE id = ?').run(id);
    return res.json({ archived: true });
  }
  db.prepare('DELETE FROM feed_items WHERE id = ?').run(id);
  res.json({ deleted: true });
});

// ================= FEED & STOCK =================
app.get('/api/feed-stock', requireAuth, requireRole('owner', 'supervisor'), (req, res) => {
  const farmId = resolveFarmId(req.user, req.query.farmId);
  const txns = farmId != null
    ? db
        .prepare(
          `SELECT t.*, s.code AS shed_code, f.name AS farm_name, f.code AS farm_code, u.name AS created_by_name,
                  COALESCE(i.name, t.feed_type) AS item_name,
                  COALESCE(c.name, '') AS category_name
           FROM feed_stock_txns t
           LEFT JOIN sheds s ON s.id = t.shed_id
           LEFT JOIN farms f ON f.id = t.farm_id
           LEFT JOIN users u ON u.id = t.created_by
           LEFT JOIN feed_items i ON i.id = t.feed_item_id
           LEFT JOIN feed_categories c ON c.id = i.category_id
           WHERE t.farm_id = ?
           ORDER BY t.txn_date DESC, t.id DESC
           LIMIT 100`
        )
        .all(farmId)
    : db
        .prepare(
          `SELECT t.*, s.code AS shed_code, f.name AS farm_name, f.code AS farm_code, u.name AS created_by_name,
                  COALESCE(i.name, t.feed_type) AS item_name,
                  COALESCE(c.name, '') AS category_name
           FROM feed_stock_txns t
           LEFT JOIN sheds s ON s.id = t.shed_id
           LEFT JOIN farms f ON f.id = t.farm_id
           LEFT JOIN users u ON u.id = t.created_by
           LEFT JOIN feed_items i ON i.id = t.feed_item_id
           LEFT JOIN feed_categories c ON c.id = i.category_id
           ORDER BY t.txn_date DESC, t.id DESC
           LIMIT 100`
        )
        .all();

  const totalIn = farmId != null
    ? db.prepare('SELECT COALESCE(SUM(quantity_kg), 0) AS total FROM feed_stock_txns WHERE farm_id = ?').get(farmId).total
    : db.prepare('SELECT COALESCE(SUM(quantity_kg), 0) AS total FROM feed_stock_txns').get().total;
  const totalUsed = farmId != null
    ? db.prepare('SELECT COALESCE(SUM(l.feed_kg), 0) AS total FROM daily_logs l JOIN sheds s ON s.id = l.shed_id WHERE s.farm_id = ?').get(farmId).total
    : db.prepare('SELECT COALESCE(SUM(feed_kg), 0) AS total FROM daily_logs').get().total;
  const totalCost = farmId != null
    ? db.prepare("SELECT COALESCE(SUM(quantity_kg * cost_per_kg), 0) AS total FROM feed_stock_txns WHERE txn_type = 'in' AND farm_id = ?").get(farmId).total
    : db.prepare("SELECT COALESCE(SUM(quantity_kg * cost_per_kg), 0) AS total FROM feed_stock_txns WHERE txn_type = 'in'").get().total;

  const inByItem = farmId != null
    ? db.prepare('SELECT feed_item_id, COALESCE(SUM(quantity_kg), 0) AS kg FROM feed_stock_txns WHERE feed_item_id IS NOT NULL AND farm_id = ? GROUP BY feed_item_id').all(farmId)
    : db.prepare('SELECT feed_item_id, COALESCE(SUM(quantity_kg), 0) AS kg FROM feed_stock_txns WHERE feed_item_id IS NOT NULL GROUP BY feed_item_id').all();
  const usedByItem = farmId != null
    ? db.prepare('SELECT df.feed_item_id, COALESCE(SUM(df.quantity_kg), 0) AS kg FROM daily_log_feeds df JOIN daily_logs l ON l.id = df.log_id JOIN sheds s ON s.id = l.shed_id WHERE s.farm_id = ? GROUP BY df.feed_item_id').all(farmId)
    : db.prepare('SELECT feed_item_id, COALESCE(SUM(quantity_kg), 0) AS kg FROM daily_log_feeds GROUP BY feed_item_id').all();
  const batchedByItem = farmId != null
    ? db.prepare('SELECT bi.feed_item_id, COALESCE(SUM(bi.quantity_kg), 0) AS kg FROM feed_batch_items bi JOIN feed_batches b ON b.id = bi.batch_id WHERE b.farm_id = ? GROUP BY bi.feed_item_id').all(farmId)
    : db.prepare('SELECT feed_item_id, COALESCE(SUM(quantity_kg), 0) AS kg FROM feed_batch_items GROUP BY feed_item_id').all();

  const inMap = new Map(inByItem.map((r) => [r.feed_item_id, r.kg]));
  const usedMap = new Map();
  for (const r of usedByItem) usedMap.set(r.feed_item_id, (usedMap.get(r.feed_item_id) || 0) + r.kg);
  for (const r of batchedByItem) usedMap.set(r.feed_item_id, (usedMap.get(r.feed_item_id) || 0) + r.kg);
  const mixedSummary = getFeedBatchSummary(farmId);
  const allItems = db
    .prepare(
      `SELECT i.id, i.name, i.active, c.id AS category_id, c.name AS category_name, c.sort_order
       FROM feed_items i
       JOIN feed_categories c ON c.id = i.category_id
       ORDER BY c.sort_order ASC, c.name ASC, i.sort_order ASC, i.id ASC`
    )
    .all();

  const byType = allItems
    .filter((it) => inMap.has(it.id) || usedMap.has(it.id))
    .map((it) => {
      const purchased = inMap.get(it.id) ?? 0;
      const used = usedMap.get(it.id) ?? 0;
      return {
        feed_item_id: it.id,
        feed_type: it.name,
        category_id: it.category_id,
        category_name: it.category_name,
        purchased_kg: Number(purchased.toFixed(1)),
        used_kg: Number(used.toFixed(1)),
        balance_kg: Number((purchased - used).toFixed(1)),
      };
    });

  res.json({
    summary: {
      total_purchased_kg: Number(totalIn.toFixed(1)),
      total_used_kg: Number(totalUsed.toFixed(1)),
      balance_kg: Number((totalIn - totalUsed).toFixed(1)),
      total_cost: Number(totalCost.toFixed(2)),
    },
    mixedSummary,
    byType,
    transactions: attachPhotos('feed_stock', txns),
  });
});

// ================= FEED BATCH MIXING (OPTION A) =================
function getFeedBatchSummary(farmId) {
  const totalMixed = farmId != null
    ? db.prepare('SELECT COALESCE(SUM(total_kg), 0) AS kg FROM feed_batches WHERE farm_id = ?').get(farmId).kg
    : db.prepare('SELECT COALESCE(SUM(total_kg), 0) AS kg FROM feed_batches').get().kg;
  // Daily logs entered via 1-box Mixed Feed have no daily_log_feeds rows
  const totalFed = farmId != null
    ? db
        .prepare(
          `SELECT COALESCE(SUM(l.feed_kg), 0) AS kg
           FROM daily_logs l
           JOIN sheds s ON s.id = l.shed_id
           WHERE s.farm_id = ? AND NOT EXISTS (SELECT 1 FROM daily_log_feeds df WHERE df.log_id = l.id)`
        )
        .get(farmId).kg
    : db
        .prepare(
          `SELECT COALESCE(SUM(l.feed_kg), 0) AS kg
           FROM daily_logs l
           WHERE NOT EXISTS (SELECT 1 FROM daily_log_feeds df WHERE df.log_id = l.id)`
        )
        .get().kg;
  const latestBatch = farmId != null
    ? db.prepare('SELECT cost_per_kg FROM feed_batches WHERE farm_id = ? AND cost_per_kg > 0 ORDER BY batch_date DESC, id DESC LIMIT 1').get(farmId)
    : db.prepare('SELECT cost_per_kg FROM feed_batches WHERE cost_per_kg > 0 ORDER BY batch_date DESC, id DESC LIMIT 1').get();
  return {
    total_mixed_kg: Number(totalMixed.toFixed(1)),
    total_fed_kg: Number(totalFed.toFixed(1)),
    ready_balance_kg: Number((totalMixed - totalFed).toFixed(1)),
    latest_cost_per_kg: Number(latestBatch?.cost_per_kg ?? 0),
  };
}

app.get('/api/feed-batches', requireAuth, requireRole('owner', 'supervisor'), (req, res) => {
  const farmId = resolveFarmId(req.user, req.query.farmId);
  const batches = farmId != null
    ? db
        .prepare(
          `SELECT b.*, f.name AS farm_name, f.code AS farm_code, u.name AS created_by_name
           FROM feed_batches b
           LEFT JOIN farms f ON f.id = b.farm_id
           LEFT JOIN users u ON u.id = b.created_by
           WHERE b.farm_id = ?
           ORDER BY b.batch_date DESC, b.id DESC
           LIMIT 50`
        )
        .all(farmId)
    : db
        .prepare(
          `SELECT b.*, f.name AS farm_name, f.code AS farm_code, u.name AS created_by_name
           FROM feed_batches b
           LEFT JOIN farms f ON f.id = b.farm_id
           LEFT JOIN users u ON u.id = b.created_by
           ORDER BY b.batch_date DESC, b.id DESC
           LIMIT 50`
        )
        .all();

  const itemsStmt = db.prepare(
    `SELECT bi.feed_item_id, bi.quantity_kg, bi.rate_per_kg,
            i.name AS item_name, c.name AS category_name
     FROM feed_batch_items bi
     JOIN feed_items i ON i.id = bi.feed_item_id
     JOIN feed_categories c ON c.id = i.category_id
     WHERE bi.batch_id = ?
     ORDER BY c.sort_order ASC, i.sort_order ASC, i.id ASC`
  );
  const enriched = batches.map((b) => ({
    ...b,
    items: itemsStmt.all(b.id),
  }));
  res.json({ batches: enriched, summary: getFeedBatchSummary(farmId) });
});

app.post('/api/feed-batches', requireAuth, requireRole('owner', 'supervisor'), (req, res) => {
  const batchDate = String(req.body?.batch_date || toLocalDateStr()).trim();
  const batchName = String(req.body?.batch_name || 'Mixed Feed').trim() || 'Mixed Feed';
  const notes = String(req.body?.notes || '').trim();
  const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
  const validItems = rawItems
    .map((it) => ({
      feed_item_id: Number(it?.feed_item_id),
      quantity_kg: Number(it?.quantity_kg),
    }))
    .filter((it) => it.feed_item_id > 0 && Number.isFinite(it.quantity_kg) && it.quantity_kg > 0);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(batchDate)) {
    return res.status(400).json({ error: 'Invalid batch date.' });
  }
  if (validItems.length === 0) {
    return res.status(400).json({ error: 'Add at least one ingredient with quantity greater than 0.' });
  }

  const farmId =
    req.user.role === 'supervisor'
      ? req.user.farm_id
      : req.body?.farm_id
      ? Number(req.body.farm_id)
      : getDefaultFarmId();

  const itemRateStmt = db.prepare(
    'SELECT rate_per_kg FROM feed_item_rates WHERE feed_item_id = ? AND rate_date <= ? ORDER BY rate_date DESC LIMIT 1'
  );
  const purchaseRateStmt = db.prepare(
    "SELECT cost_per_kg FROM feed_stock_txns WHERE feed_item_id = ? AND txn_type = 'in' AND cost_per_kg > 0 ORDER BY txn_date DESC, id DESC LIMIT 1"
  );
  const itemCheckStmt = db.prepare('SELECT id FROM feed_items WHERE id = ?');

  let totalKg = 0;
  let totalCost = 0;
  const pricedItems = [];
  for (const it of validItems) {
    if (!itemCheckStmt.get(it.feed_item_id)) {
      return res.status(400).json({ error: 'Selected ingredient does not exist.' });
    }
    const rateRow = itemRateStmt.get(it.feed_item_id, batchDate);
    const purchRow = purchaseRateStmt.get(it.feed_item_id);
    const ratePerKg = Number(rateRow?.rate_per_kg || purchRow?.cost_per_kg || 0);
    totalKg += it.quantity_kg;
    totalCost += it.quantity_kg * ratePerKg;
    pricedItems.push({ ...it, rate_per_kg: ratePerKg });
  }
  const costPerKg = totalKg > 0 ? Number((totalCost / totalKg).toFixed(4)) : 0;

  let batchId = 0;
  db.exec('BEGIN');
  try {
    const info = db
      .prepare(
        `INSERT INTO feed_batches (farm_id, batch_date, batch_name, total_kg, total_cost, cost_per_kg, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        farmId,
        batchDate,
        batchName,
        Number(totalKg.toFixed(3)),
        Number(totalCost.toFixed(2)),
        costPerKg,
        notes,
        req.user.id
      );
    batchId = Number(info.lastInsertRowid);
    const insItem = db.prepare(
      'INSERT INTO feed_batch_items (batch_id, feed_item_id, quantity_kg, rate_per_kg) VALUES (?, ?, ?, ?)'
    );
    for (const pi of pricedItems) {
      insItem.run(batchId, pi.feed_item_id, Number(pi.quantity_kg.toFixed(3)), pi.rate_per_kg);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const created = db.prepare('SELECT * FROM feed_batches WHERE id = ?').get(batchId);
  res.status(201).json({ batch: created, summary: getFeedBatchSummary(farmId) });
});

app.put('/api/feed-batches/:id', requireAuth, requireRole('owner'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM feed_batches WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Feed batch not found.' });

  const batchDate = String(req.body?.batch_date || existing.batch_date).trim();
  const batchName = String(req.body?.batch_name ?? existing.batch_name).trim() || 'Mixed Feed';
  const notes = String(req.body?.notes ?? existing.notes ?? '').trim();
  const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
  const validItems = rawItems
    .map((it) => ({
      feed_item_id: Number(it?.feed_item_id),
      quantity_kg: Number(it?.quantity_kg),
    }))
    .filter((it) => it.feed_item_id > 0 && Number.isFinite(it.quantity_kg) && it.quantity_kg > 0);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(batchDate)) {
    return res.status(400).json({ error: 'Invalid batch date.' });
  }
  if (validItems.length === 0) {
    return res.status(400).json({ error: 'Add at least one ingredient with quantity greater than 0.' });
  }

  const itemRateStmt = db.prepare(
    'SELECT rate_per_kg FROM feed_item_rates WHERE feed_item_id = ? AND rate_date <= ? ORDER BY rate_date DESC LIMIT 1'
  );
  const purchaseRateStmt = db.prepare(
    "SELECT cost_per_kg FROM feed_stock_txns WHERE feed_item_id = ? AND txn_type = 'in' AND cost_per_kg > 0 ORDER BY txn_date DESC, id DESC LIMIT 1"
  );
  const itemCheckStmt = db.prepare('SELECT id FROM feed_items WHERE id = ?');

  let totalKg = 0;
  let totalCost = 0;
  const pricedItems = [];
  for (const it of validItems) {
    if (!itemCheckStmt.get(it.feed_item_id)) {
      return res.status(400).json({ error: 'Selected ingredient does not exist.' });
    }
    const rateRow = itemRateStmt.get(it.feed_item_id, batchDate);
    const purchRow = purchaseRateStmt.get(it.feed_item_id);
    const ratePerKg = Number(rateRow?.rate_per_kg || purchRow?.cost_per_kg || 0);
    totalKg += it.quantity_kg;
    totalCost += it.quantity_kg * ratePerKg;
    pricedItems.push({ ...it, rate_per_kg: ratePerKg });
  }
  const costPerKg = totalKg > 0 ? Number((totalCost / totalKg).toFixed(4)) : 0;

  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE feed_batches
       SET batch_date = ?, batch_name = ?, total_kg = ?, total_cost = ?, cost_per_kg = ?, notes = ?
       WHERE id = ?`
    ).run(
      batchDate,
      batchName,
      Number(totalKg.toFixed(3)),
      Number(totalCost.toFixed(2)),
      costPerKg,
      notes,
      id
    );
    db.prepare('DELETE FROM feed_batch_items WHERE batch_id = ?').run(id);
    const insItem = db.prepare(
      'INSERT INTO feed_batch_items (batch_id, feed_item_id, quantity_kg, rate_per_kg) VALUES (?, ?, ?, ?)'
    );
    for (const pi of pricedItems) {
      insItem.run(id, pi.feed_item_id, Number(pi.quantity_kg.toFixed(3)), pi.rate_per_kg);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updated = db.prepare('SELECT * FROM feed_batches WHERE id = ?').get(id);
  res.json({ batch: updated, summary: getFeedBatchSummary(existing.farm_id) });
});

app.delete('/api/feed-batches/:id', requireAuth, requireRole('owner'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM feed_batches WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Feed batch not found.' });
  db.prepare('DELETE FROM feed_batches WHERE id = ?').run(id);
  res.json({ deleted: true });
});

app.get('/api/feed-loads/mine', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT t.id, t.txn_date, t.feed_type, t.feed_item_id, t.quantity_kg, t.supplier, t.notes, t.created_at,
              COALESCE(i.name, t.feed_type) AS item_name,
              COALESCE(c.name, '') AS category_name,
              (SELECT COUNT(*) FROM photos p WHERE p.entity_type = 'feed_stock' AND p.entity_id = t.id) AS photo_count
       FROM feed_stock_txns t
       LEFT JOIN feed_items i ON i.id = t.feed_item_id
       LEFT JOIN feed_categories c ON c.id = i.category_id
       WHERE t.txn_type = 'in' AND t.created_by = ?
       ORDER BY t.txn_date DESC, t.id DESC
       LIMIT 30`
    )
    .all(req.user.id);
  res.json({ loads: rows });
});

app.post('/api/feed-stock', requireAuth, (req, res) => {
  const isWorker = req.user.role === 'worker';
  const txnDate = String(req.body?.txn_date || toLocalDateStr()).trim();
  const txnType = !isWorker && req.body?.txn_type === 'adjustment' ? 'adjustment' : 'in';
  let feedItemId = req.body?.feed_item_id ? Number(req.body.feed_item_id) : null;
  let feedType = String(req.body?.feed_type || '').trim();
  const quantityKg = Number(req.body?.quantity_kg);
  const costPerKg = isWorker ? 0 : Math.max(0, Number(req.body?.cost_per_kg || 0));
  const supplier = String(req.body?.supplier || '').trim();
  const notes = String(req.body?.notes || '').trim();
  const shedId = req.body?.shed_id ? Number(req.body.shed_id) : null;
  if (shedId && !canAccessShed(req.user, shedId)) {
    return res.status(403).json({ error: 'You cannot record feed for another farm.' });
  }
  const farmId =
    req.user.role === 'supervisor'
      ? req.user.farm_id
      : req.body?.farm_id
      ? Number(req.body.farm_id)
      : shedId
      ? db.prepare('SELECT farm_id FROM sheds WHERE id = ?').get(shedId)?.farm_id ?? getDefaultFarmId()
      : getDefaultFarmId();

  if (Number.isNaN(quantityKg) || quantityKg === 0 || (txnType === 'in' && quantityKg < 0)) {
    return res.status(400).json({ error: 'Enter a valid feed quantity in kg.' });
  }

  if (feedItemId) {
    const item = db.prepare('SELECT id, name FROM feed_items WHERE id = ?').get(feedItemId);
    if (!item) return res.status(400).json({ error: 'Selected feed item not found.' });
    feedType = item.name;
  } else {
    feedType = feedType || 'Layer Mash';
    feedItemId = ensureFeedItemByName(db, feedType);
  }

  const info = db
    .prepare(
      `INSERT INTO feed_stock_txns (farm_id, txn_date, shed_id, txn_type, feed_type, feed_item_id, quantity_kg, cost_per_kg, supplier, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(farmId, txnDate, shedId, txnType, feedType, feedItemId, quantityKg, costPerKg, supplier, notes, req.user.id);

  const row = db
    .prepare(
      `SELECT t.*, s.code AS shed_code, u.name AS created_by_name,
              COALESCE(i.name, t.feed_type) AS item_name,
              COALESCE(c.name, '') AS category_name
       FROM feed_stock_txns t
       LEFT JOIN sheds s ON s.id = t.shed_id
       LEFT JOIN users u ON u.id = t.created_by
       LEFT JOIN feed_items i ON i.id = t.feed_item_id
       LEFT JOIN feed_categories c ON c.id = i.category_id
       WHERE t.id = ?`
    )
    .get(Number(info.lastInsertRowid));
  res.status(201).json({ transaction: attachPhotos('feed_stock', [row])[0] });
});

app.put('/api/feed-stock/:id', requireAuth, requireRole('owner'), (req, res) => {
  const txnId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM feed_stock_txns WHERE id = ?').get(txnId);
  if (!existing) return res.status(404).json({ error: 'Transaction not found.' });

  const txnDate = String(req.body?.txn_date || existing.txn_date).trim();
  const txnType = req.body?.txn_type === 'adjustment' ? 'adjustment' : 'in';
  let feedItemId = req.body?.feed_item_id ? Number(req.body.feed_item_id) : existing.feed_item_id;
  let feedType = existing.feed_type;
  const quantityKg = Number(req.body?.quantity_kg ?? existing.quantity_kg);
  const costPerKg = Math.max(0, Number(req.body?.cost_per_kg ?? existing.cost_per_kg ?? 0));
  const supplier = String(req.body?.supplier ?? existing.supplier ?? '').trim();
  const notes = String(req.body?.notes ?? existing.notes ?? '').trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(txnDate)) {
    return res.status(400).json({ error: 'Invalid date format (expected YYYY-MM-DD).' });
  }
  if (Number.isNaN(quantityKg) || quantityKg === 0 || (txnType === 'in' && quantityKg < 0)) {
    return res.status(400).json({ error: 'Enter a valid feed quantity in kg.' });
  }
  if (feedItemId) {
    const item = db.prepare('SELECT id, name FROM feed_items WHERE id = ?').get(feedItemId);
    if (!item) return res.status(400).json({ error: 'Selected feed item not found.' });
    feedType = item.name;
  }

  db.prepare(
    `UPDATE feed_stock_txns
     SET txn_date = ?, txn_type = ?, feed_type = ?, feed_item_id = ?,
         quantity_kg = ?, cost_per_kg = ?, supplier = ?, notes = ?
     WHERE id = ?`
  ).run(txnDate, txnType, feedType, feedItemId, quantityKg, costPerKg, supplier, notes, txnId);

  const row = db
    .prepare(
      `SELECT t.*, s.code AS shed_code, u.name AS created_by_name,
              COALESCE(i.name, t.feed_type) AS item_name,
              COALESCE(c.name, '') AS category_name
       FROM feed_stock_txns t
       LEFT JOIN sheds s ON s.id = t.shed_id
       LEFT JOIN users u ON u.id = t.created_by
       LEFT JOIN feed_items i ON i.id = t.feed_item_id
       LEFT JOIN feed_categories c ON c.id = i.category_id
       WHERE t.id = ?`
    )
    .get(txnId);
  res.json({ transaction: attachPhotos('feed_stock', [row])[0] });
});

app.delete('/api/feed-stock/:id', requireAuth, requireRole('owner'), (req, res) => {
  const txnId = Number(req.params.id);
  const linkedPhotos = db
    .prepare("SELECT id, file_name FROM photos WHERE entity_type = 'feed_stock' AND entity_id = ?")
    .all(txnId);
  const info = db.prepare('DELETE FROM feed_stock_txns WHERE id = ?').run(txnId);
  if (info.changes === 0) return res.status(404).json({ error: 'Transaction not found.' });
  for (const p of linkedPhotos) {
    db.prepare('DELETE FROM photos WHERE id = ?').run(p.id);
    removePhotoFile(p.file_name);
  }
  res.json({ deleted: true });
});

// ================= SALES REGISTER =================
app.get('/api/sales', requireAuth, requireRole('owner', 'supervisor'), (req, res) => {
  const farmId = resolveFarmId(req.user, req.query.farmId);
  const standalone = farmId != null
    ? db
        .prepare(
          `SELECT e.id, 'sale' AS source, e.sale_date AS date, e.shed_id,
                  s.code AS shed_code, e.quantity_eggs, e.rate_per_egg, e.total_amount,
                  e.buyer_name, e.payment_status, e.notes, u.name AS recorded_by_name,
                  e.edited_at, e.edited_by, eu.name AS edited_by_name,
                  COALESCE(e.edit_count, 0) AS edit_count
           FROM egg_sales e
           LEFT JOIN sheds s ON s.id = e.shed_id
           LEFT JOIN users u ON u.id = e.recorded_by
           LEFT JOIN users eu ON eu.id = e.edited_by
           WHERE e.farm_id = ?
           ORDER BY e.sale_date DESC, e.id DESC`
        )
        .all(farmId)
    : db
        .prepare(
          `SELECT e.id, 'sale' AS source, e.sale_date AS date, e.shed_id,
                  s.code AS shed_code, e.quantity_eggs, e.rate_per_egg, e.total_amount,
                  e.buyer_name, e.payment_status, e.notes, u.name AS recorded_by_name,
                  e.edited_at, e.edited_by, eu.name AS edited_by_name,
                  COALESCE(e.edit_count, 0) AS edit_count
           FROM egg_sales e
           LEFT JOIN sheds s ON s.id = e.shed_id
           LEFT JOIN users u ON u.id = e.recorded_by
           LEFT JOIN users eu ON eu.id = e.edited_by
           ORDER BY e.sale_date DESC, e.id DESC`
        )
        .all();

  const fromLogs = farmId != null
    ? db
        .prepare(
          `SELECT l.id, 'daily_log' AS source, l.log_date AS date, l.shed_id,
                  s.code AS shed_code, l.eggs_sold AS quantity_eggs, l.sale_rate AS rate_per_egg,
                  l.sales_value AS total_amount, l.buyer_name, 'paid' AS payment_status,
                  l.notes, u.name AS recorded_by_name,
                  NULL AS edited_at, NULL AS edited_by, NULL AS edited_by_name, 0 AS edit_count
           FROM daily_logs l
           JOIN sheds s ON s.id = l.shed_id
           LEFT JOIN users u ON u.id = l.submitted_by
           WHERE l.eggs_sold > 0 AND s.farm_id = ?
           ORDER BY l.log_date DESC, l.id DESC`
        )
        .all(farmId)
    : db
        .prepare(
          `SELECT l.id, 'daily_log' AS source, l.log_date AS date, l.shed_id,
                  s.code AS shed_code, l.eggs_sold AS quantity_eggs, l.sale_rate AS rate_per_egg,
                  l.sales_value AS total_amount, l.buyer_name, 'paid' AS payment_status,
                  l.notes, u.name AS recorded_by_name,
                  NULL AS edited_at, NULL AS edited_by, NULL AS edited_by_name, 0 AS edit_count
           FROM daily_logs l
           JOIN sheds s ON s.id = l.shed_id
           LEFT JOIN users u ON u.id = l.submitted_by
           WHERE l.eggs_sold > 0
           ORDER BY l.log_date DESC, l.id DESC`
        )
        .all();

  const combined = [...standalone, ...fromLogs].sort((a, b) => b.date.localeCompare(a.date));
  const totalEggs = combined.reduce((s, r) => s + (r.quantity_eggs || 0), 0);
  const totalAmount = combined.reduce((s, r) => s + (r.total_amount || 0), 0);
  const pendingAmount = standalone
    .filter((r) => r.payment_status === 'pending')
    .reduce((s, r) => s + (r.total_amount || 0), 0);

  res.json({
    summary: {
      total_eggs_sold: totalEggs,
      total_revenue: Number(totalAmount.toFixed(2)),
      avg_rate: totalEggs > 0 ? Number((totalAmount / totalEggs).toFixed(2)) : 0,
      pending_amount: Number(pendingAmount.toFixed(2)),
    },
    sales: combined,
  });
});

app.post('/api/sales', requireAuth, requireRole('owner', 'supervisor'), (req, res) => {
  const saleDate = String(req.body?.sale_date || toLocalDateStr()).trim();
  const shedId = req.body?.shed_id ? Number(req.body.shed_id) : null;
  if (shedId && !canAccessShed(req.user, shedId)) {
    return res.status(403).json({ error: 'Not authorized for this farm.' });
  }
  const farmId =
    req.user.role === 'supervisor'
      ? req.user.farm_id
      : req.body?.farm_id
      ? Number(req.body.farm_id)
      : shedId
      ? db.prepare('SELECT farm_id FROM sheds WHERE id = ?').get(shedId)?.farm_id ?? getDefaultFarmId()
      : getDefaultFarmId();
  const quantityEggs = Math.max(0, Math.round(Number(req.body?.quantity_eggs || 0)));
  const ratePerEgg = Math.max(0, Number(req.body?.rate_per_egg || 0));
  const totalAmount = Number((quantityEggs * ratePerEgg).toFixed(2));
  const buyerName = String(req.body?.buyer_name || '').trim();
  const paymentStatus = req.body?.payment_status === 'pending' ? 'pending' : 'paid';
  const notes = String(req.body?.notes || '').trim();

  if (quantityEggs <= 0) {
    return res.status(400).json({ error: 'Quantity sold must be greater than 0.' });
  }

  const info = db
    .prepare(
      `INSERT INTO egg_sales (farm_id, sale_date, shed_id, quantity_eggs, rate_per_egg, total_amount, buyer_name, payment_status, notes, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(farmId, saleDate, shedId, quantityEggs, ratePerEgg, totalAmount, buyerName, paymentStatus, notes, req.user.id);

  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.put('/api/sales/:id', requireAuth, requireRole('owner', 'supervisor'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM egg_sales WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Sale not found.' });
  if (req.user.role === 'supervisor' && existing.farm_id !== req.user.farm_id) {
    return res.status(403).json({ error: 'Not authorized for this farm.' });
  }

  const saleDate = String(req.body?.sale_date || existing.sale_date).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(saleDate)) {
    return res.status(400).json({ error: 'Invalid date format (expected YYYY-MM-DD).' });
  }
  const hasShedId = Object.prototype.hasOwnProperty.call(req.body || {}, 'shed_id');
  const shedId = hasShedId ? (req.body.shed_id ? Number(req.body.shed_id) : null) : existing.shed_id;
  if (shedId && !canAccessShed(req.user, shedId)) {
    return res.status(403).json({ error: 'Not authorized for this farm.' });
  }
  const quantityEggs = Math.max(0, Math.round(Number(req.body?.quantity_eggs ?? existing.quantity_eggs)));
  const ratePerEgg = Math.max(0, Number(req.body?.rate_per_egg ?? existing.rate_per_egg));
  const totalAmount = Number((quantityEggs * ratePerEgg).toFixed(2));
  const buyerName = String(req.body?.buyer_name ?? existing.buyer_name ?? '').trim();
  const paymentStatus = req.body?.payment_status === 'pending' ? 'pending' : 'paid';
  const notes = String(req.body?.notes ?? existing.notes ?? '').trim();

  if (quantityEggs <= 0) {
    return res.status(400).json({ error: 'Quantity sold must be greater than 0.' });
  }

  const editedAt = new Date().toISOString();
  db.prepare(
    `UPDATE egg_sales
     SET sale_date = ?, shed_id = ?, quantity_eggs = ?, rate_per_egg = ?, total_amount = ?,
         buyer_name = ?, payment_status = ?, notes = ?,
         edited_at = ?, edited_by = ?, edit_count = COALESCE(edit_count, 0) + 1
     WHERE id = ?`
  ).run(
    saleDate,
    shedId,
    quantityEggs,
    ratePerEgg,
    totalAmount,
    buyerName,
    paymentStatus,
    notes,
    editedAt,
    req.user.id,
    id
  );

  res.json({
    ok: true,
    id,
    edited_at: editedAt,
    edited_by: req.user.id,
    edited_by_name: req.user.name,
    edit_count: (existing.edit_count || 0) + 1,
  });
});

app.patch('/api/sales/:id', requireAuth, requireRole('owner', 'supervisor'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, farm_id, payment_status FROM egg_sales WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Sale not found.' });
  if (req.user.role === 'supervisor' && existing.farm_id !== req.user.farm_id) {
    return res.status(403).json({ error: 'Not authorized for this farm.' });
  }
  const status = req.body?.payment_status === 'pending' ? 'pending' : 'paid';
  if (status !== existing.payment_status) {
    db.prepare(
      `UPDATE egg_sales
       SET payment_status = ?, edited_at = ?, edited_by = ?, edit_count = COALESCE(edit_count, 0) + 1
       WHERE id = ?`
    ).run(status, new Date().toISOString(), req.user.id, id);
  }
  res.json({ ok: true, payment_status: status });
});

app.delete('/api/sales/:id', requireAuth, requireRole('owner'), (req, res) => {
  const info = db.prepare('DELETE FROM egg_sales WHERE id = ?').run(Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'Sale not found.' });
  res.json({ deleted: true });
});

// ================= MEDICINE REGISTER =================
app.get('/api/medicines', requireAuth, requireRole('owner', 'supervisor'), (req, res) => {
  const farmId = resolveFarmId(req.user, req.query.farmId);
  const shedId = req.query.shedId && req.query.shedId !== 'all' ? Number(req.query.shedId) : null;
  const conds = [];
  const params = [];
  if (farmId != null) { conds.push('s.farm_id = ?'); params.push(farmId); }
  if (shedId) { conds.push('m.shed_id = ?'); params.push(shedId); }
  const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT m.*, s.code AS shed_code, s.name AS shed_name, u.name AS recorded_by_name
       FROM medicine_logs m
       JOIN sheds s ON s.id = m.shed_id
       LEFT JOIN users u ON u.id = m.recorded_by
       ${where}
       ORDER BY m.log_date DESC, m.id DESC`
    )
    .all(...params);

  const totalCost = rows.reduce((s, r) => s + (r.cost || 0), 0);
  res.json({ medicines: rows, total_cost: Number(totalCost.toFixed(2)) });
});

app.post('/api/medicines', requireAuth, requireRole('owner', 'supervisor'), (req, res) => {
  const shedId = Number(req.body?.shed_id);
  const logDate = String(req.body?.log_date || toLocalDateStr()).trim();
  const medicineName = String(req.body?.medicine_name || '').trim();
  const category = ['medicine', 'vitamin', 'supplement', 'dewormer', 'disinfectant'].includes(req.body?.category)
    ? req.body.category
    : 'medicine';
  const dose = String(req.body?.dose || '').trim();
  const method = String(req.body?.method || 'Drinking Water').trim();
  const durationDays = Math.max(1, Math.round(Number(req.body?.duration_days || 1)));
  const cost = Math.max(0, Number(req.body?.cost || 0));
  const reason = String(req.body?.reason || '').trim();
  const notes = String(req.body?.notes || '').trim();

  if (!shedId || !medicineName) {
    return res.status(400).json({ error: 'Shed and medicine name are required.' });
  }
  if (!canAccessShed(req.user, shedId)) {
    return res.status(403).json({ error: 'Not authorized for this farm.' });
  }

  const info = db
    .prepare(
      `INSERT INTO medicine_logs (shed_id, log_date, medicine_name, category, dose, method, duration_days, cost, reason, notes, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(shedId, logDate, medicineName, category, dose, method, durationDays, cost, reason, notes, req.user.id);

  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.put('/api/medicines/:id', requireAuth, requireRole('owner'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM medicine_logs WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Entry not found.' });

  const shedId = Number(req.body?.shed_id ?? existing.shed_id);
  const logDate = String(req.body?.log_date || existing.log_date).trim();
  const medicineName = String(req.body?.medicine_name ?? existing.medicine_name).trim();
  const category = ['medicine', 'vitamin', 'supplement', 'dewormer', 'disinfectant'].includes(req.body?.category)
    ? req.body.category
    : existing.category;
  const dose = String(req.body?.dose ?? existing.dose ?? '').trim();
  const method = String(req.body?.method ?? existing.method ?? 'Drinking Water').trim();
  const durationDays = Math.max(1, Math.round(Number(req.body?.duration_days ?? existing.duration_days ?? 1)));
  const cost = Math.max(0, Number(req.body?.cost ?? existing.cost ?? 0));
  const reason = String(req.body?.reason ?? existing.reason ?? '').trim();
  const notes = String(req.body?.notes ?? existing.notes ?? '').trim();

  if (!shedId || !medicineName) {
    return res.status(400).json({ error: 'Shed and medicine name are required.' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(logDate)) {
    return res.status(400).json({ error: 'Invalid date format (expected YYYY-MM-DD).' });
  }

  db.prepare(
    `UPDATE medicine_logs
     SET shed_id = ?, log_date = ?, medicine_name = ?, category = ?, dose = ?,
         method = ?, duration_days = ?, cost = ?, reason = ?, notes = ?
     WHERE id = ?`
  ).run(shedId, logDate, medicineName, category, dose, method, durationDays, cost, reason, notes, id);

  res.json({ ok: true, id });
});

app.delete('/api/medicines/:id', requireAuth, requireRole('owner'), (req, res) => {
  const info = db.prepare('DELETE FROM medicine_logs WHERE id = ?').run(Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'Entry not found.' });
  res.json({ deleted: true });
});

// ================= PHOTOS =================
app.post('/api/photos', requireAuth, (req, res) => {
  const entityType = String(req.body?.entity_type || '').trim();
  const entityId = Number(req.body?.entity_id);
  const photoKind = ALLOWED_PHOTO_KINDS.has(req.body?.photo_kind) ? req.body.photo_kind : 'general';
  const dataUrl = String(req.body?.data_url || '');
  const originalName = String(req.body?.original_name || '').trim().slice(0, 180);
  const caption = String(req.body?.caption || '').trim().slice(0, 240);

  if (!['daily_log', 'feed_stock'].includes(entityType) || !entityId) {
    return res.status(400).json({ error: 'Valid entity_type and entity_id are required.' });
  }

  // Authorize against target record
  if (entityType === 'daily_log') {
    const log = db.prepare('SELECT id, shed_id, status FROM daily_logs WHERE id = ?').get(entityId);
    if (!log) return res.status(404).json({ error: 'Daily log not found.' });
    if (!canAccessShed(req.user, log.shed_id)) {
      return res.status(403).json({ error: 'You cannot attach photos to this shed.' });
    }
  } else {
    const txn = db.prepare('SELECT id, farm_id FROM feed_stock_txns WHERE id = ?').get(entityId);
    if (!txn) return res.status(404).json({ error: 'Feed stock entry not found.' });
    if (!canAccessFeedTxn(req.user, entityId)) {
      return res.status(403).json({ error: 'You cannot attach photos to another farm.' });
    }
  }

  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return res.status(400).json({ error: 'Only JPEG, PNG, or WebP images are supported.' });
  }
  const mimeType = match[1];
  const ext = ALLOWED_PHOTO_MIMES.get(mimeType);
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > MAX_PHOTO_BYTES) {
    return res.status(400).json({ error: 'Photo must be non-empty and under 5 MB.' });
  }

  const fileName = `${crypto.randomUUID()}${ext}`;
  const fullPath = path.join(UPLOADS_DIR, fileName);
  fs.writeFileSync(fullPath, buffer);

  const info = db
    .prepare(
      `INSERT INTO photos (entity_type, entity_id, photo_kind, file_name, original_name, mime_type, size_bytes, caption, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(entityType, entityId, photoKind, fileName, originalName, mimeType, buffer.length, caption, req.user.id);

  const saved = db
    .prepare(
      `SELECT p.*, u.name AS uploaded_by_name
       FROM photos p
       LEFT JOIN users u ON u.id = p.uploaded_by
       WHERE p.id = ?`
    )
    .get(Number(info.lastInsertRowid));
  res.status(201).json({ photo: formatPhotoRow(saved) });
});

app.get('/api/photos/:id/file', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const photo = db.prepare('SELECT * FROM photos WHERE id = ?').get(id);
  if (!photo) return res.status(404).json({ error: 'Photo not found.' });

  if (photo.entity_type === 'daily_log') {
    const log = db.prepare('SELECT shed_id FROM daily_logs WHERE id = ?').get(photo.entity_id);
    if (!log || !canAccessShed(req.user, log.shed_id)) {
      return res.status(403).json({ error: 'Not authorized to view this photo.' });
    }
  } else if (!canAccessFeedTxn(req.user, photo.entity_id)) {
    return res.status(403).json({ error: 'Not authorized to view this photo.' });
  }

  const safeName = path.basename(photo.file_name);
  const fullPath = path.join(UPLOADS_DIR, safeName);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Photo file missing on server.' });
  }

  res.setHeader('Content-Type', photo.mime_type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.send(fs.readFileSync(fullPath));
});

app.delete('/api/photos/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const photo = db.prepare('SELECT * FROM photos WHERE id = ?').get(id);
  if (!photo) return res.status(404).json({ error: 'Photo not found.' });

  if (req.user.role === 'supervisor' && photo.entity_type === 'daily_log') {
    const log = db.prepare('SELECT shed_id FROM daily_logs WHERE id = ?').get(photo.entity_id);
    if (!log || !canAccessShed(req.user, log.shed_id)) {
      return res.status(403).json({ error: 'Not authorized to delete this photo.' });
    }
  } else if (req.user.role === 'worker') {
    if (photo.entity_type !== 'daily_log') {
      return res.status(403).json({ error: 'Not authorized to delete this photo.' });
    }
    const log = db.prepare('SELECT shed_id FROM daily_logs WHERE id = ?').get(photo.entity_id);
    if (!log || !canAccessShed(req.user, log.shed_id)) {
      return res.status(403).json({ error: 'Not authorized to delete this photo.' });
    }
  }

  db.prepare('DELETE FROM photos WHERE id = ?').run(id);
  removePhotoFile(photo.file_name);
  res.json({ deleted: true });
});

// ================= BACKUP EXPORT =================
app.get('/api/backup.json', requireAuth, requireRole('owner'), (_req, res) => {
  const backup = {
    exported_at: new Date().toISOString(),
    app: 'Beyond AgriTech',
    farms: db.prepare('SELECT * FROM farms ORDER BY id ASC').all(),
    sheds: db.prepare('SELECT * FROM sheds').all(),
    users: db.prepare('SELECT id, name, email, role, phone, farm_id, active, created_at FROM users').all(),
    shed_assignments: db.prepare('SELECT * FROM shed_assignments').all(),
    daily_logs: db.prepare('SELECT * FROM daily_logs ORDER BY log_date ASC').all(),
    vaccine_schedules: db.prepare('SELECT * FROM vaccine_schedules ORDER BY due_date ASC').all(),
    feed_stock_txns: db.prepare('SELECT * FROM feed_stock_txns ORDER BY txn_date ASC').all(),
    medicine_logs: db.prepare('SELECT * FROM medicine_logs ORDER BY log_date ASC').all(),
    egg_sales: db.prepare('SELECT * FROM egg_sales ORDER BY sale_date ASC').all(),
    feed_categories: db.prepare('SELECT * FROM feed_categories').all(),
    feed_items: db.prepare('SELECT * FROM feed_items').all(),
    daily_log_feeds: db.prepare('SELECT * FROM daily_log_feeds').all(),
    daily_rates: db.prepare('SELECT * FROM daily_rates ORDER BY rate_date ASC').all(),
    feed_item_rates: db.prepare('SELECT * FROM feed_item_rates ORDER BY rate_date ASC').all(),
    photos: db
      .prepare('SELECT id, entity_type, entity_id, photo_kind, original_name, mime_type, size_bytes, caption, uploaded_by, created_at FROM photos ORDER BY id ASC')
      .all(),
  };
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="beyond-agritech-backup-${toLocalDateStr()}.json"`);
  res.send(JSON.stringify(backup, null, 2));
});

// ================= USERS (2 ROLES: OWNER & SUPERVISOR) =================
app.get('/api/users', requireAuth, requireRole('owner'), (req, res) => {
  const users = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.phone, u.active, u.supervisor_id,
              u.farm_id, f.name AS farm_name, f.code AS farm_code,
              u.must_change_password, u.created_at, sup.name AS supervisor_name
       FROM users u
       LEFT JOIN users sup ON sup.id = u.supervisor_id
       LEFT JOIN farms f ON f.id = u.farm_id
       WHERE u.role IN ('owner', 'supervisor')
       ORDER BY CASE u.role WHEN 'owner' THEN 0 ELSE 1 END, f.name ASC, u.name ASC`
    )
    .all();

  const assignments = db.prepare('SELECT shed_id, user_id FROM shed_assignments').all();
  const shedsByUser = new Map();
  for (const a of assignments) {
    const arr = shedsByUser.get(a.user_id) || [];
    arr.push(a.shed_id);
    shedsByUser.set(a.user_id, arr);
  }
  res.json({
    users: users.map((u) => ({
      ...u,
      active: Boolean(u.active),
      must_change_password: Boolean(u.must_change_password),
      assignedShedIds: shedsByUser.get(u.id) || [],
    })),
  });
});

app.post('/api/users', requireAuth, requireRole('owner'), (req, res) => {
  const isOwner = true;
  const name = String(req.body?.name || '').trim();
  const phone = String(req.body?.phone || '').trim();
  const rawEmail = String(req.body?.email || '').trim().toLowerCase();
  const email = rawEmail || (phone ? `${phone.replace(/\D/g, '')}@farm.local` : '');
  const requestedPassword = String(req.body?.password || '').trim();
  const password = requestedPassword || generateTempPassword();
  const role = req.body?.role === 'owner' ? 'owner' : 'supervisor';
  const farmId = role === 'supervisor' ? (req.body?.farm_id ? Number(req.body.farm_id) : getDefaultFarmId()) : null;
  const mustChangePassword = req.body?.must_change_password === false ? 0 : 1;

  if (!name || !email) {
    return res.status(400).json({ error: 'Name and either email or phone number are required.' });
  }
  if (role === 'supervisor' && (!farmId || !db.prepare('SELECT id FROM farms WHERE id = ?').get(farmId))) {
    return res.status(400).json({ error: 'Please select a farm for this supervisor.' });
  }
  if (phone) {
    const dupPhone = db.prepare("SELECT id, name FROM users WHERE active = 1 AND phone = ? AND phone != ''").get(phone);
    if (dupPhone) {
      return res.status(409).json({ error: `Phone number "${phone}" is already assigned to ${dupPhone.name}. Each supervisor phone is locked to one farm.` });
    }
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }
  if (!['supervisor', 'owner'].includes(role)) {
    return res.status(400).json({ error: 'Only Supervisor or Owner accounts are supported.' });
  }

  // Supervisors can only assign sheds they oversee
  let assignedShedIds = Array.isArray(req.body?.assignedShedIds)
    ? req.body.assignedShedIds.map(Number).filter((id) => id > 0)
    : [];
  if (!isOwner) {
    assignedShedIds = assignedShedIds.filter((sid) => req.user.assignedShedIds.includes(sid));
  }

  const supervisorId =
    role === 'worker'
      ? isOwner
        ? req.body?.supervisor_id
          ? Number(req.body.supervisor_id)
          : null
        : req.user.id
      : null;

  const dup = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email);
  if (dup) {
    return res.status(409).json({ error: 'A user with this email or phone already exists.' });
  }

  const info = db
    .prepare(
      `INSERT INTO users (name, email, password_hash, role, phone, farm_id, active, supervisor_id, must_change_password)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .run(name, email, hashPassword(password), role, phone, farmId, supervisorId, mustChangePassword);
  const userId = Number(info.lastInsertRowid);
  const farmRow = farmId ? db.prepare('SELECT name, code FROM farms WHERE id = ?').get(farmId) : null;

  if (role !== 'owner') {
    const assignStmt = db.prepare('INSERT OR IGNORE INTO shed_assignments (shed_id, user_id) VALUES (?, ?)');
    for (const sid of assignedShedIds) assignStmt.run(sid, userId);
  }

  res.status(201).json({
    user: {
      id: userId,
      name,
      email,
      role,
      phone,
      farm_id: farmId,
      farm_name: farmRow?.name || null,
      farm_code: farmRow?.code || null,
      active: true,
      supervisor_id: supervisorId,
      must_change_password: Boolean(mustChangePassword),
      assignedShedIds: role === 'owner' ? [] : assignedShedIds,
    },
    temporaryPassword: password,
  });
});

app.put('/api/users/:id', requireAuth, requireRole('owner'), (req, res) => {
  const isOwner = true;
  const userId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!existing) return res.status(404).json({ error: 'User not found.' });

  const name = req.body?.name != null ? String(req.body.name).trim() : existing.name;
  const email = req.body?.email != null ? String(req.body.email).trim().toLowerCase() : existing.email;
  const role = ['supervisor', 'owner'].includes(req.body?.role) ? req.body.role : existing.role;
  const phone = req.body?.phone != null ? String(req.body.phone).trim() : existing.phone;
  const active = req.body?.active != null ? (req.body.active ? 1 : 0) : existing.active;
  const farmId =
    role === 'supervisor'
      ? req.body?.farm_id !== undefined
        ? Number(req.body.farm_id)
        : existing.farm_id ?? getDefaultFarmId()
      : null;
  if (role === 'supervisor' && (!farmId || !db.prepare('SELECT id FROM farms WHERE id = ?').get(farmId))) {
    return res.status(400).json({ error: 'Please select a valid farm for this supervisor.' });
  }
  if (active && phone) {
    const dupPhone = db
      .prepare("SELECT id, name FROM users WHERE active = 1 AND phone = ? AND phone != '' AND id != ?")
      .get(phone, userId);
    if (dupPhone) {
      return res.status(409).json({ error: `Phone number "${phone}" is already assigned to ${dupPhone.name}. Each supervisor phone is locked to one farm.` });
    }
  }
  const supervisorId =
    role === 'worker'
      ? isOwner
        ? req.body?.supervisor_id !== undefined
          ? req.body.supervisor_id
            ? Number(req.body.supervisor_id)
            : null
          : existing.supervisor_id
        : req.user.id
      : null;

  const generateReset = Boolean(req.body?.generatePassword);
  const newPassword = generateReset
    ? generateTempPassword()
    : req.body?.password
    ? String(req.body.password).trim()
    : '';

  const dup = db.prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?').get(email, userId);
  if (dup) {
    return res.status(409).json({ error: 'Email already used by another user.' });
  }

  if (newPassword) {
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    db.prepare(
      `UPDATE users
       SET name = ?, email = ?, role = ?, phone = ?, farm_id = ?, active = ?, supervisor_id = ?,
           password_hash = ?, must_change_password = 1
       WHERE id = ?`
    ).run(name, email, role, phone, farmId, active, supervisorId, hashPassword(newPassword), userId);
    // Force logout from old sessions on password reset
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  } else {
    db.prepare(
      'UPDATE users SET name = ?, email = ?, role = ?, phone = ?, farm_id = ?, active = ?, supervisor_id = ? WHERE id = ?'
    ).run(name, email, role, phone, farmId, active, supervisorId, userId);
  }

  // Also log out supervisor if moved to a different farm so new farm lock applies immediately
  if (existing.farm_id !== farmId) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  // Immediately revoke sessions if deactivated
  if (!active) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  if (Array.isArray(req.body?.assignedShedIds) && role !== 'owner') {
    let nextSheds = req.body.assignedShedIds.map(Number).filter((id) => id > 0);
    if (!isOwner) {
      nextSheds = nextSheds.filter((sid) => req.user.assignedShedIds.includes(sid));
    }
    db.prepare('DELETE FROM shed_assignments WHERE user_id = ?').run(userId);
    const assignStmt = db.prepare('INSERT OR IGNORE INTO shed_assignments (shed_id, user_id) VALUES (?, ?)');
    for (const sid of nextSheds) assignStmt.run(sid, userId);
  }

  const assignedShedIds = db
    .prepare('SELECT shed_id FROM shed_assignments WHERE user_id = ?')
    .all(userId)
    .map((r) => r.shed_id);

  const farmRow = farmId ? db.prepare('SELECT name, code FROM farms WHERE id = ?').get(farmId) : null;
  res.json({
    user: {
      id: userId,
      name,
      email,
      role,
      phone,
      farm_id: farmId,
      farm_name: farmRow?.name || null,
      farm_code: farmRow?.code || null,
      active: Boolean(active),
      supervisor_id: supervisorId,
      must_change_password: Boolean(newPassword ? true : existing.must_change_password),
      assignedShedIds,
    },
    ...(newPassword ? { temporaryPassword: newPassword } : {}),
  });
});

app.delete('/api/users/:id', requireAuth, requireRole('owner'), (req, res) => {
  const userId = Number(req.params.id);
  if (userId === req.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own logged-in account.' });
  }
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!existing) return res.status(404).json({ error: 'User not found.' });

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM shed_assignments WHERE user_id = ?').run(userId);
    db.prepare('UPDATE users SET supervisor_id = NULL WHERE supervisor_id = ?').run(userId);
    db.prepare('UPDATE daily_logs SET submitted_by = NULL WHERE submitted_by = ?').run(userId);
    db.prepare('UPDATE daily_logs SET reviewed_by = NULL WHERE reviewed_by = ?').run(userId);
    db.prepare('UPDATE vaccine_schedules SET completed_by = NULL WHERE completed_by = ?').run(userId);
    db.prepare('UPDATE feed_stock_txns SET created_by = NULL WHERE created_by = ?').run(userId);
    db.prepare('UPDATE egg_sales SET recorded_by = NULL WHERE recorded_by = ?').run(userId);
    db.prepare('UPDATE egg_sales SET edited_by = NULL WHERE edited_by = ?').run(userId);
    db.prepare('UPDATE medicine_logs SET recorded_by = NULL WHERE recorded_by = ?').run(userId);
    db.prepare('UPDATE photos SET uploaded_by = NULL WHERE uploaded_by = ?').run(userId);
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  res.json({ deleted: true });
});

// ================= STATIC BUILD =================
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Beyond AgriTech API server running on http://0.0.0.0:${PORT}`);
});
