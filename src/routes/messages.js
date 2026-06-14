const router = require('express').Router();
const pool = require('../db');
const { authenticate } = require('../middleware/auth');

const CONTACT_PATTERN = /(\+?\d[\d\s\-]{8,}\d)|(@[a-zA-Z0-9._]+)|(instagram|whatsapp|telegram|facebook|twitter|snapchat|linkedin)/i;
const CRISIS_KEYWORDS = ['suicide', 'kill myself', 'end my life', 'self harm', 'cut myself', 'want to die', 'no reason to live'];
const CRISIS_MESSAGE = `⚠️ It sounds like you may be going through something very serious. Please know you are not alone.\n\n📞 Crisis Helplines (India):\n• iCALL: 9152987821\n• Vandrevala Foundation: 1860-2662-345\n• Tele-MANAS: 14416`;

// Get messages for a session
router.get('/:session_id', authenticate, async (req, res) => {
  try {
    const { session_id } = req.params;
    const { since } = req.query; // ISO timestamp for polling

    const session = await pool.query(
      'SELECT * FROM sessions WHERE id=$1 AND (seeker_id=$2 OR listener_id=$2)',
      [session_id, req.user.id]
    );
    if (!session.rows.length) return res.status(403).json({ error: 'Not authorized' });

    let query = 'SELECT * FROM messages WHERE session_id=$1';
    const params = [session_id];
    if (since) {
      query += ' AND created_at > $2';
      params.push(since);
    }
    query += ' ORDER BY created_at ASC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Send a message
router.post('/:session_id', authenticate, async (req, res) => {
  try {
    const { session_id } = req.params;
    const { content } = req.body;
    if (!content?.trim()) return res.status(400).json({ error: 'Message required' });

    const session = await pool.query(
      'SELECT * FROM sessions WHERE id=$1 AND (seeker_id=$2 OR listener_id=$2) AND status=\'ongoing\'',
      [session_id, req.user.id]
    );
    if (!session.rows.length) return res.status(403).json({ error: 'Session not active' });

    if (CONTACT_PATTERN.test(content)) {
      return res.status(400).json({ error: 'Sharing personal contact details is not allowed.' });
    }

    const saved = await pool.query(
      'INSERT INTO messages (session_id, sender_id, content) VALUES ($1,$2,$3) RETURNING *',
      [session_id, req.user.id, content.trim()]
    );

    const msgs = [saved.rows[0]];

    const lower = content.toLowerCase();
    if (CRISIS_KEYWORDS.some(kw => lower.includes(kw))) {
      const crisis = await pool.query(
        'INSERT INTO messages (session_id, sender_id, content, is_system) VALUES ($1,$2,$3,true) RETURNING *',
        [session_id, req.user.id, CRISIS_MESSAGE]
      );
      msgs.push(crisis.rows[0]);
    }

    res.status(201).json(msgs);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
