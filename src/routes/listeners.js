const router = require('express').Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

const BADGE_MAX_PRICES = [50000, 75000, 100000, 150000]; // paise: ₹500, ₹750, ₹1000, ₹1500
const BADGE_THRESHOLDS = [0, 50, 100, 200]; // sessions needed

// Browse listeners (Seeker)
router.get('/', authenticate, async (req, res) => {
  const { topic, min_rating, max_price, badge_level, online_only } = req.query;
  try {
    let query = `
      SELECT lp.*, u.full_name, u.profile_photo_url
      FROM listener_profiles lp
      JOIN users u ON u.id = lp.user_id
      WHERE lp.is_active = true
    `;
    const params = [];
    let idx = 1;

    if (online_only === 'true') { query += ` AND lp.is_available = true`; }
    if (topic) { query += ` AND $${idx} = ANY(lp.topics)`; params.push(topic); idx++; }
    if (min_rating) { query += ` AND lp.rating >= $${idx}`; params.push(parseFloat(min_rating)); idx++; }
    if (max_price) { query += ` AND lp.price_per_session <= $${idx}`; params.push(parseInt(max_price)); idx++; }
    if (badge_level !== undefined) { query += ` AND lp.badge_level >= $${idx}`; params.push(parseInt(badge_level)); idx++; }

    query += ' ORDER BY lp.is_available DESC, lp.rating DESC, lp.sessions_completed DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get single listener profile
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT lp.*, u.full_name, u.profile_photo_url
       FROM listener_profiles lp
       JOIN users u ON u.id = lp.user_id
       WHERE lp.user_id = $1 AND lp.is_active = true`,
      [req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Listener not found' });

    const reviews = await pool.query(
      `SELECT r.rating, r.review_text, r.created_at, u.full_name as seeker_name
       FROM reviews r JOIN users u ON u.id = r.seeker_id
       WHERE r.listener_id = $1 AND r.is_public = true
       ORDER BY r.created_at DESC LIMIT 10`,
      [req.params.id]
    );

    res.json({ ...result.rows[0], reviews: reviews.rows });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Update my profile (Listener)
router.put('/profile/me', authenticate, requireRole('listener'), async (req, res) => {
  const { bio, topics, languages, is_available, price_per_session } = req.body;
  try {
    const profile = await pool.query('SELECT * FROM listener_profiles WHERE user_id=$1', [req.user.id]);
    if (!profile.rows.length) return res.status(404).json({ error: 'Profile not found' });

    const current = profile.rows[0];
    const newPrice = price_per_session || current.price_per_session;

    if (newPrice > current.max_price_allowed) {
      return res.status(400).json({
        error: `Price cannot exceed ₹${current.max_price_allowed / 100} for your badge level`
      });
    }

    const result = await pool.query(
      `UPDATE listener_profiles SET
       bio = COALESCE($1, bio),
       topics = COALESCE($2, topics),
       languages = COALESCE($3, languages),
       is_available = COALESCE($4, is_available),
       price_per_session = $5,
       updated_at = NOW()
       WHERE user_id = $6 RETURNING *`,
      [bio, topics, languages, is_available, newPrice, req.user.id]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Toggle availability
router.put('/availability', authenticate, requireRole('listener'), async (req, res) => {
  const { is_available } = req.body;
  await pool.query(
    'UPDATE listener_profiles SET is_available=$1, updated_at=NOW() WHERE user_id=$2',
    [is_available, req.user.id]
  );
  res.json({ is_available });
});

// Get my earnings dashboard
router.get('/earnings/me', authenticate, requireRole('listener'), async (req, res) => {
  try {
    const profile = await pool.query(
      'SELECT total_earned, pending_payout, sessions_completed, badge_level, max_price_allowed FROM listener_profiles WHERE user_id=$1',
      [req.user.id]
    );
    const sessions = await pool.query(
      `SELECT s.id, s.started_at, s.ended_at, s.listener_earning, s.is_trial,
       u.full_name as seeker_name
       FROM sessions s JOIN users u ON u.id = s.seeker_id
       WHERE s.listener_id=$1 AND s.status='completed'
       ORDER BY s.ended_at DESC LIMIT 20`,
      [req.user.id]
    );
    const nextBadge = BADGE_THRESHOLDS.find(t => t > (profile.rows[0]?.sessions_completed || 0));
    res.json({
      ...profile.rows[0],
      recent_sessions: sessions.rows,
      next_badge_at: nextBadge || null,
    });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
