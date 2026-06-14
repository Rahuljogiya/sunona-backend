const jwt = require('jsonwebtoken');
const pool = require('../db');

const CRISIS_KEYWORDS = ['suicide', 'kill myself', 'end my life', 'self harm', 'cut myself', 'want to die', 'no reason to live'];
const CRISIS_MESSAGE = `⚠️ It sounds like you may be going through something very serious. Please know you are not alone.\n\n📞 Crisis Helplines (India):\n• iCALL: 9152987821\n• Vandrevala Foundation: 1860-2662-345\n• Tele-MANAS: 14416\n\nSunoNa Listeners are trained peers, not therapists. If you are in danger, please contact a crisis line immediately.`;

const CONTACT_PATTERN = /(\+?\d[\d\s\-]{8,}\d)|(@[a-zA-Z0-9._]+)|(instagram|whatsapp|telegram|facebook|twitter|snapchat|linkedin)/i;

module.exports = function setupChat(io) {
  io.use((socket, next) => {
    const token = socket.handshake.auth.token;
    if (!token) return next(new Error('Unauthorized'));
    try {
      socket.user = jwt.verify(token, process.env.JWT_SECRET);
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    socket.on('join_session', async ({ session_id }) => {
      const result = await pool.query(
        'SELECT * FROM sessions WHERE id=$1 AND (seeker_id=$2 OR listener_id=$2) AND status IN (\'accepted\',\'ongoing\')',
        [session_id, socket.user.id]
      );
      if (!result.rows.length) return socket.emit('error', 'Session not found or not accessible');
      socket.join(`session_${session_id}`);
      socket.emit('joined', { session_id });

      // Load chat history
      const messages = await pool.query(
        'SELECT * FROM messages WHERE session_id=$1 ORDER BY created_at ASC',
        [session_id]
      );
      socket.emit('history', messages.rows);
    });

    socket.on('send_message', async ({ session_id, content }) => {
      if (!content?.trim()) return;

      const session = await pool.query(
        'SELECT * FROM sessions WHERE id=$1 AND status=\'ongoing\'',
        [session_id]
      );
      if (!session.rows.length) return socket.emit('error', 'Session not active');

      // Block contact sharing
      if (CONTACT_PATTERN.test(content)) {
        return socket.emit('blocked', { reason: 'Sharing personal contact details is not allowed for your safety.' });
      }

      const saved = await pool.query(
        'INSERT INTO messages (session_id, sender_id, content) VALUES ($1,$2,$3) RETURNING *',
        [session_id, socket.user.id, content.trim()]
      );
      io.to(`session_${session_id}`).emit('message', saved.rows[0]);

      // Crisis detection
      const lower = content.toLowerCase();
      if (CRISIS_KEYWORDS.some(kw => lower.includes(kw))) {
        const crisis = await pool.query(
          'INSERT INTO messages (session_id, sender_id, content, is_system) VALUES ($1,$2,$3,true) RETURNING *',
          [session_id, socket.user.id, CRISIS_MESSAGE]
        );
        io.to(`session_${session_id}`).emit('message', crisis.rows[0]);
      }
    });

    socket.on('session_ended', async ({ session_id }) => {
      await pool.query(
        'UPDATE sessions SET status=\'completed\', ended_at=NOW() WHERE id=$1',
        [session_id]
      );
      io.to(`session_${session_id}`).emit('session_ended', { session_id });
    });

    socket.on('disconnect', () => {});
  });
};
