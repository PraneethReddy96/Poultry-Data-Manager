import crypto from 'node:crypto';

export const SESSION_COOKIE = 'fl_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function generateSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

export function extractSessionToken(req) {
  const authHeader = req.headers?.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookies = parseCookies(req.headers?.cookie);
  return cookies[SESSION_COOKIE] || null;
}

function shouldUseSecureCookie(req) {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  return Boolean(req?.secure || req?.headers?.['x-forwarded-proto'] === 'https');
}

export function setSessionCookie(res, token, req) {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const secure = shouldUseSecureCookie(req);
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res, req) {
  const secure = shouldUseSecureCookie(req);
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function getSessionExpiryIso() {
  return new Date(Date.now() + SESSION_TTL_MS).toISOString();
}

export function createAuthMiddleware(db) {
  return function requireAuth(req, res, next) {
    const token = extractSessionToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const tokenHash = hashToken(token);
    const session = db
      .prepare(
        `SELECT s.token_hash, s.expires_at, u.id, u.name, u.email, u.role, u.phone, u.active,
                u.supervisor_id, u.must_change_password, u.farm_id,
                f.name AS farm_name, f.code AS farm_code
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN farms f ON f.id = u.farm_id
         WHERE s.token_hash = ?`
      )
      .get(tokenHash);

    if (!session || !session.active || new Date(session.expires_at).getTime() <= Date.now()) {
      if (session) {
        db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      }
      clearSessionCookie(res, req);
      return res.status(401).json({ error: 'Session expired. Please log in again.' });
    }

    const assignedSheds = db
      .prepare('SELECT shed_id FROM shed_assignments WHERE user_id = ?')
      .all(session.id)
      .map((r) => r.shed_id);

    req.user = {
      id: session.id,
      name: session.name,
      email: session.email,
      role: session.role,
      phone: session.phone || '',
      active: Boolean(session.active),
      supervisor_id: session.supervisor_id ?? null,
      must_change_password: Boolean(session.must_change_password),
      farm_id: session.farm_id ?? null,
      farm_name: session.farm_name || null,
      farm_code: session.farm_code || null,
      assignedShedIds: assignedSheds,
    };
    req.sessionTokenHash = tokenHash;
    next();
  };
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission for this action.' });
    }
    next();
  };
}
