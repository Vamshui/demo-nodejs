const crypto = require('node:crypto');

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [saltHex, hashHex] = stored.split(':');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// The signing secret lives in the DB so tokens survive server restarts.
function getSecret(db) {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'token_secret'").get();
  if (row) return row.value;
  const secret = crypto.randomBytes(32).toString('hex');
  db.prepare("INSERT INTO settings (key, value) VALUES ('token_secret', ?)").run(secret);
  return secret;
}

function createAuth(db) {
  const secret = getSecret(db);
  const sign = (body) => crypto.createHmac('sha256', secret).update(body).digest('base64url');

  function issueToken(user) {
    const body = Buffer.from(JSON.stringify({ id: user.id, exp: Date.now() + TOKEN_TTL_MS })).toString('base64url');
    return `${body}.${sign(body)}`;
  }

  function readToken(token) {
    const [body, signature] = String(token).split('.');
    if (!body || !signature) return null;
    const expected = Buffer.from(sign(body));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
    try {
      const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
      return payload.exp > Date.now() ? payload : null;
    } catch {
      return null;
    }
  }

  function requireAuth(req, res, next) {
    const header = req.headers.authorization || '';
    const payload = header.startsWith('Bearer ') ? readToken(header.slice(7)) : null;
    const user = payload && db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(payload.id);
    if (!user) return next(new HttpError(401, 'Please log in'));
    req.user = user;
    next();
  }

  return { issueToken, requireAuth };
}

module.exports = { HttpError, hashPassword, verifyPassword, createAuth };
