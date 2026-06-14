const router = require('express').Router();
const pool = require('../db');
const Razorpay = require('razorpay');
const crypto = require('crypto');
const { authenticate, requireRole } = require('../middleware/auth');

let razorpay = null;
try {
  razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
} catch (e) { /* Razorpay not configured */ }

// Check if seeker is eligible for free trial
router.get('/trial-eligible', authenticate, requireRole('seeker'), async (req, res) => {
  const result = await pool.query(
    'SELECT id FROM sessions WHERE seeker_id=$1 AND is_trial=true LIMIT 1',
    [req.user.id]
  );
  res.json({ eligible: result.rows.length === 0 });
});

// Request a session (creates Razorpay order for paid, or free trial)
router.post('/request', authenticate, requireRole('seeker'), async (req, res) => {
  const { listener_id, is_trial } = req.body;
  if (!listener_id) return res.status(400).json({ error: 'listener_id required' });

  try {
    const listenerResult = await pool.query(
      'SELECT * FROM listener_profiles WHERE user_id=$1 AND is_active=true AND is_available=true',
      [listener_id]
    );
    if (!listenerResult.rows.length) {
      return res.status(400).json({ error: 'Listener not available' });
    }
    const listener = listenerResult.rows[0];

    // Trial check
    if (is_trial) {
      const trialUsed = await pool.query(
        'SELECT id FROM sessions WHERE seeker_id=$1 AND is_trial=true LIMIT 1',
        [req.user.id]
      );
      if (trialUsed.rows.length) {
        return res.status(400).json({ error: 'Free trial already used' });
      }
    }

    const amount = is_trial ? 0 : listener.price_per_session;
    const platform_fee = is_trial ? 0 : Math.round(amount * 0.20);
    const listener_earning = is_trial ? 0 : amount - platform_fee;
    const duration = is_trial ? 5 : 25;

    let razorpay_order_id = null;

    if (!is_trial && amount > 0 && razorpay) {
      const order = await razorpay.orders.create({
        amount,
        currency: 'INR',
        receipt: `sunona_${Date.now()}`,
        notes: { seeker_id: req.user.id, listener_id },
      });
      razorpay_order_id = order.id;
    }

    const session = await pool.query(
      `INSERT INTO sessions
       (seeker_id, listener_id, is_trial, duration_minutes, amount, platform_fee,
        listener_earning, razorpay_order_id, payment_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [req.user.id, listener_id, !!is_trial, duration, amount, platform_fee,
       listener_earning, razorpay_order_id, is_trial ? 'na' : 'pending']
    );

    res.status(201).json({
      session: session.rows[0],
      razorpay_order_id,
      razorpay_key: process.env.RAZORPAY_KEY_ID,
      amount,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Verify Razorpay payment and start session
router.post('/payment/verify', authenticate, requireRole('seeker'), async (req, res) => {
  const { session_id, razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
  try {
    const expected = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    if (expected !== razorpay_signature) {
      return res.status(400).json({ error: 'Payment verification failed' });
    }

    await pool.query(
      `UPDATE sessions SET razorpay_payment_id=$1, payment_status='paid', status='accepted'
       WHERE id=$2 AND seeker_id=$3`,
      [razorpay_payment_id, session_id, req.user.id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Listener accepts/declines session request
router.put('/:id/respond', authenticate, requireRole('listener'), async (req, res) => {
  const { accept } = req.body;
  try {
    const session = await pool.query(
      'SELECT * FROM sessions WHERE id=$1 AND listener_id=$2',
      [req.params.id, req.user.id]
    );
    if (!session.rows.length) return res.status(404).json({ error: 'Session not found' });

    if (session.rows[0].is_trial || session.rows[0].payment_status === 'paid') {
      const status = accept ? 'accepted' : 'declined';
      await pool.query(
        'UPDATE sessions SET status=$1, accepted_at=CASE WHEN $1=\'accepted\' THEN NOW() ELSE NULL END WHERE id=$2',
        [status, req.params.id]
      );
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Start session (both parties connected)
router.put('/:id/start', authenticate, async (req, res) => {
  await pool.query(
    'UPDATE sessions SET status=\'ongoing\', started_at=NOW() WHERE id=$1',
    [req.params.id]
  );
  res.json({ success: true });
});

// End session
router.put('/:id/end', authenticate, async (req, res) => {
  try {
    const session = await pool.query('SELECT * FROM sessions WHERE id=$1', [req.params.id]);
    if (!session.rows.length) return res.status(404).json({ error: 'Session not found' });

    await pool.query(
      'UPDATE sessions SET status=\'completed\', ended_at=NOW() WHERE id=$1',
      [req.params.id]
    );

    const s = session.rows[0];
    if (!s.is_trial && s.listener_earning > 0) {
      await pool.query(
        `UPDATE listener_profiles SET
         sessions_completed = sessions_completed + 1,
         total_earned = total_earned + $1,
         pending_payout = pending_payout + $1
         WHERE user_id = $2`,
        [s.listener_earning, s.listener_id]
      );

      // Check badge upgrade
      const profile = await pool.query(
        'SELECT sessions_completed, badge_level FROM listener_profiles WHERE user_id=$1',
        [s.listener_id]
      );
      const { sessions_completed, badge_level } = profile.rows[0];
      const BADGE_THRESHOLDS = [0, 50, 100, 200];
      const BADGE_MAX_PRICES = [50000, 75000, 100000, 150000];
      const newBadge = BADGE_THRESHOLDS.reduce((acc, t, i) => sessions_completed >= t ? i : acc, 0);
      if (newBadge > badge_level) {
        await pool.query(
          'UPDATE listener_profiles SET badge_level=$1, max_price_allowed=$2 WHERE user_id=$3',
          [newBadge, BADGE_MAX_PRICES[newBadge], s.listener_id]
        );
      }
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Session history
router.get('/history', authenticate, async (req, res) => {
  const isListener = req.user.role === 'listener';
  const field = isListener ? 'listener_id' : 'seeker_id';
  const otherField = isListener ? 'seeker_id' : 'listener_id';
  const result = await pool.query(
    `SELECT s.*, u.full_name as other_name, u.profile_photo_url as other_photo
     FROM sessions s JOIN users u ON u.id = s.${otherField}
     WHERE s.${field} = $1 AND s.status IN ('completed','cancelled')
     ORDER BY s.created_at DESC`,
    [req.user.id]
  );
  res.json(result.rows);
});

// Get pending/active session requests (Listener)
router.get('/pending', authenticate, requireRole('listener'), async (req, res) => {
  const result = await pool.query(
    `SELECT s.*, u.full_name as seeker_name, u.profile_photo_url as seeker_photo
     FROM sessions s JOIN users u ON u.id = s.seeker_id
     WHERE s.listener_id=$1 AND s.status IN ('pending','accepted','ongoing')
     ORDER BY s.created_at DESC`,
    [req.user.id]
  );
  res.json(result.rows);
});

module.exports = router;
