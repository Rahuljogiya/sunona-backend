const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const pool = require('../db');

// In-memory reset tokens (expires in 15 min)
const resetTokens = new Map();

function generateToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role, email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: '30d' }
  );
}

// Register
router.post('/register', async (req, res) => {
  const { full_name, email, phone, password, role } = req.body;
  if (!full_name || !email || !password || !role) {
    return res.status(400).json({ error: 'full_name, email, password, role are required' });
  }
  if (!['seeker', 'listener'].includes(role)) {
    return res.status(400).json({ error: 'role must be seeker or listener' });
  }
  try {
    const exists = await pool.query('SELECT id FROM users WHERE email=$1', [email]);
    if (exists.rows.length) return res.status(409).json({ error: 'Email already registered' });

    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      `INSERT INTO users (full_name, email, phone, password_hash, role)
       VALUES ($1,$2,$3,$4,$5) RETURNING id, full_name, email, phone, role, is_verified, created_at`,
      [full_name, email, phone || null, hash, role]
    );
    const user = result.rows[0];
    res.status(201).json({ token: generateToken(user), user });
  } catch (err) {
    if (err.code === '23505') {
      const field = err.constraint?.includes('phone') ? 'Phone number' : 'Email';
      return res.status(409).json({ error: `${field} already registered` });
    }
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'email and password required' });
  try {
    const result = await pool.query(
      'SELECT * FROM users WHERE email=$1 AND is_active=true',
      [email]
    );
    if (!result.rows.length) return res.status(401).json({ error: 'Invalid credentials' });

    const user = result.rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

    const { password_hash, ...safeUser } = user;
    res.json({ token: generateToken(user), user: safeUser });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get current user
router.get('/me', require('../middleware/auth').authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, full_name, email, phone, role, profile_photo_url, is_verified, created_at FROM users WHERE id=$1',
      [req.user.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'User not found' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Request password reset (verify email + phone)
router.post('/forgot-password', async (req, res) => {
  const { email, phone } = req.body;
  if (!email || !phone) return res.status(400).json({ error: 'email and phone required' });
  try {
    const result = await pool.query(
      'SELECT id FROM users WHERE email=$1 AND phone=$2 AND is_active=true',
      [email.toLowerCase().trim(), phone.trim()]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'No account found with this email and phone combination' });
    const token = crypto.randomBytes(32).toString('hex');
    resetTokens.set(token, { userId: result.rows[0].id, expires: Date.now() + 15 * 60 * 1000 });
    res.json({ token });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Reset password with token
router.post('/reset-password', async (req, res) => {
  const { token, new_password } = req.body;
  if (!token || !new_password) return res.status(400).json({ error: 'token and new_password required' });
  const data = resetTokens.get(token);
  if (!data || data.expires < Date.now()) return res.status(400).json({ error: 'Invalid or expired reset token' });
  try {
    const hash = await bcrypt.hash(new_password, 10);
    await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2', [hash, data.userId]);
    resetTokens.delete(token);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Update FCM token (for push notifications)
router.put('/fcm-token', require('../middleware/auth').authenticate, async (req, res) => {
  const { fcm_token } = req.body;
  await pool.query('UPDATE users SET fcm_token=$1 WHERE id=$2', [fcm_token, req.user.id]);
  res.json({ success: true });
});

module.exports = router;
