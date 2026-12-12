const crypto = require('crypto');

const TOKEN_SECRET = process.env.TASKFLOW_SECRET || 'taskflow_da2_kanban_secret_2026';
const PASSWORD_SALT = 'taskflow_pw_salt_2026';
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Generate a unique prefixed identifier. */
function generateId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

/** Hash plaintext password using salted SHA-256. */
function hashPassword(password) {
  return crypto
    .createHash('sha256')
    .update(`${PASSWORD_SALT}:${String(password)}`)
    .digest('hex');
}

/** Verify plaintext password against stored SHA-256 hash safely. */
function verifyPassword(password, storedHash) {
  const computed = Buffer.from(hashPassword(password), 'utf8');
  const expected = Buffer.from(String(storedHash || ''), 'utf8');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

/** Sign a stateless HMAC-SHA256 Bearer token for the given user ID. */
function signToken(userId) {
  const payload = {
    sub: userId,
    exp: Date.now() + TOKEN_TTL_MS
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

/** Verify HMAC-SHA256 Bearer token and return userId if valid and unexpired. */
function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.sub || !payload.exp || Date.now() > payload.exp) return null;
    return payload.sub;
  } catch {
    return null;
  }
}

/** Strip sensitive fields from a user object before sending to clients. */
function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, ...safe } = user;
  return safe;
}

module.exports = {
  generateId,
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  sanitizeUser
};
