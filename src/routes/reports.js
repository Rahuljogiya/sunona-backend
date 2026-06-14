const router = require('express').Router();
const pool = require('../db');
const { authenticate } = require('../middleware/auth');

// Report a user
router.post('/', authenticate, async (req, res) => {
  const { reported_id, session_id, reason, details } = req.body;
  if (!reported_id || !reason) return res.status(400).json({ error: 'reported_id and reason required' });
  try {
    await pool.query(
      'INSERT INTO reports (reporter_id, reported_id, session_id, reason, details) VALUES ($1,$2,$3,$4,$5)',
      [req.user.id, reported_id, session_id || null, reason, details || null]
    );
    res.status(201).json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
