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

// The signing secret lives in the DB so tokens survive restarts and work across API instances.
async function getSecret(db) {
  const secret = crypto.randomBytes(32).toString('hex');
  const [row] = await db.query(
    `INSERT INTO settings (key, value) VALUES ('token_secret', $1)
     ON CONFLICT (key) DO UPDATE SET value = settings.value
     RETURNING value`,
    [secret]
  );
  return row.value;
}

async function createAuth(db) {
  const secret = await getSecret(db);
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

  async function requireAuth(req, res, next) {
    try {
      const header = req.headers.authorization || '';
      const payload = header.startsWith('Bearer ') ? readToken(header.slice(7)) : null;
      const [user] = payload ? await db.query('SELECT id, name, email FROM users WHERE id = $1', [payload.id]) : [];
      if (!user) throw new HttpError(401, 'Please log in');
      req.user = user;
      next();
    } catch (err) {
      next(err);
    }
  }

  return { issueToken, requireAuth };
}

module.exports = { HttpError, hashPassword, verifyPassword, createAuth };
