const router = require('express').Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// Submit review after session
router.post('/', authenticate, requireRole('seeker'), async (req, res) => {
  const { session_id, rating, review_text } = req.body;
  if (!session_id || !rating) return res.status(400).json({ error: 'session_id and rating required' });
  if (rating < 1 || rating > 5) return res.status(400).json({ error: 'rating must be 1-5' });

  try {
    const session = await pool.query(
      'SELECT * FROM sessions WHERE id=$1 AND seeker_id=$2 AND status=\'completed\'',
      [session_id, req.user.id]
    );
    if (!session.rows.length) return res.status(404).json({ error: 'Completed session not found' });

    const existing = await pool.query('SELECT id FROM reviews WHERE session_id=$1', [session_id]);
    if (existing.rows.length) return res.status(409).json({ error: 'Review already submitted' });

    await pool.query(
      `INSERT INTO reviews (session_id, seeker_id, listener_id, rating, review_text)
       VALUES ($1,$2,$3,$4,$5)`,
      [session_id, req.user.id, session.rows[0].listener_id, rating, review_text || null]
    );

    // Update listener average rating
    await pool.query(
      `UPDATE listener_profiles SET
       rating = (SELECT ROUND(AVG(rating)::numeric, 2) FROM reviews WHERE listener_id=$1),
       total_reviews = (SELECT COUNT(*) FROM reviews WHERE listener_id=$1)
       WHERE user_id=$1`,
      [session.rows[0].listener_id]
    );

    res.status(201).json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
