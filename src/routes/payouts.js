const router = require('express').Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

const MIN_PAYOUT = 50000; // ₹500 in paise

// Request payout (Listener)
router.post('/request', authenticate, requireRole('listener'), async (req, res) => {
  try {
    const profile = await pool.query(
      'SELECT pending_payout FROM listener_profiles WHERE user_id=$1',
      [req.user.id]
    );
    if (!profile.rows.length) return res.status(404).json({ error: 'Profile not found' });
    const { pending_payout } = profile.rows[0];

    if (pending_payout < MIN_PAYOUT) {
      return res.status(400).json({
        error: `Minimum payout is ₹500. You have ₹${pending_payout / 100} pending.`
      });
    }

    await pool.query(
      'INSERT INTO payouts (listener_id, amount) VALUES ($1,$2)',
      [req.user.id, pending_payout]
    );
    await pool.query(
      'UPDATE listener_profiles SET pending_payout=0 WHERE user_id=$1',
      [req.user.id]
    );
    res.status(201).json({ success: true, amount: pending_payout });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Payout history (Listener)
router.get('/history', authenticate, requireRole('listener'), async (req, res) => {
  const result = await pool.query(
    'SELECT * FROM payouts WHERE listener_id=$1 ORDER BY initiated_at DESC',
    [req.user.id]
  );
  res.json(result.rows);
});

module.exports = router;
