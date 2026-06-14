const router = require('express').Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

const guard = [authenticate, requireRole('admin')];

// All listener applications
router.get('/applications', ...guard, async (req, res) => {
  const { status } = req.query;
  let query = `
    SELECT la.*, u.full_name, u.email, u.phone
    FROM listener_applications la JOIN users u ON u.id = la.user_id
  `;
  const params = [];
  if (status) { query += ' WHERE la.status=$1'; params.push(status); }
  query += ' ORDER BY la.submitted_at DESC';
  const result = await pool.query(query, params);
  res.json(result.rows);
});

// Approve/reject application
router.put('/applications/:id', ...guard, async (req, res) => {
  const { action, admin_notes } = req.body; // action: 'approve' | 'reject'
  if (!['approve', 'reject'].includes(action)) {
    return res.status(400).json({ error: 'action must be approve or reject' });
  }
  try {
    const app = await pool.query('SELECT * FROM listener_applications WHERE id=$1', [req.params.id]);
    if (!app.rows.length) return res.status(404).json({ error: 'Application not found' });

    const newStatus = action === 'approve' ? 'approved' : 'rejected';
    await pool.query(
      `UPDATE listener_applications SET status=$1, admin_notes=$2,
       reviewed_by=$3, reviewed_at=NOW() WHERE id=$4`,
      [newStatus, admin_notes || null, req.user.id, req.params.id]
    );

    if (action === 'approve') {
      const { user_id, bio, topics, languages } = app.rows[0];
      // Create listener profile
      await pool.query(
        `INSERT INTO listener_profiles (user_id, bio, topics, languages)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (user_id) DO UPDATE SET bio=$2, topics=$3, languages=$4, is_active=true`,
        [user_id, bio, topics, languages]
      );
      // Mark user as verified
      await pool.query('UPDATE users SET is_verified=true WHERE id=$1', [user_id]);
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// All reports
router.get('/reports', ...guard, async (req, res) => {
  const result = await pool.query(
    `SELECT r.*,
     u1.full_name as reporter_name, u2.full_name as reported_name
     FROM reports r
     JOIN users u1 ON u1.id = r.reporter_id
     JOIN users u2 ON u2.id = r.reported_id
     ORDER BY r.created_at DESC`
  );
  res.json(result.rows);
});

// Action on report
router.put('/reports/:id', ...guard, async (req, res) => {
  const { status, admin_notes } = req.body;
  await pool.query(
    'UPDATE reports SET status=$1, admin_notes=$2, reviewed_at=NOW() WHERE id=$3',
    [status, admin_notes, req.params.id]
  );
  res.json({ success: true });
});

// All payout requests
router.get('/payouts', ...guard, async (req, res) => {
  const result = await pool.query(
    `SELECT p.*, u.full_name, u.email,
     la.kyc_bank_name, la.kyc_account_number, la.kyc_ifsc, la.kyc_upi_id
     FROM payouts p JOIN users u ON u.id = p.listener_id
     LEFT JOIN listener_applications la ON la.user_id = p.listener_id AND la.status='approved'
     ORDER BY p.initiated_at DESC`
  );
  res.json(result.rows);
});

// Process payout
router.put('/payouts/:id', ...guard, async (req, res) => {
  const { status, payment_reference } = req.body;
  await pool.query(
    `UPDATE payouts SET status=$1, payment_reference=$2,
     completed_at=CASE WHEN $1='completed' THEN NOW() ELSE NULL END
     WHERE id=$3`,
    [status, payment_reference || null, req.params.id]
  );
  res.json({ success: true });
});

// Ban user
router.put('/users/:id/ban', ...guard, async (req, res) => {
  await pool.query('UPDATE users SET is_active=false WHERE id=$1', [req.params.id]);
  await pool.query('UPDATE listener_profiles SET is_active=false WHERE user_id=$1', [req.params.id]);
  res.json({ success: true });
});

// Analytics
router.get('/analytics', ...guard, async (req, res) => {
  const [users, sessions, revenue] = await Promise.all([
    pool.query('SELECT role, COUNT(*) FROM users WHERE is_active=true GROUP BY role'),
    pool.query(`SELECT status, COUNT(*) FROM sessions GROUP BY status`),
    pool.query(`SELECT SUM(platform_fee) as total_revenue FROM sessions WHERE payment_status='paid'`),
  ]);
  res.json({
    users: users.rows,
    sessions: sessions.rows,
    total_revenue: revenue.rows[0].total_revenue || 0,
  });
});

module.exports = router;
