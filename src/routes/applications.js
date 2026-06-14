// Listener onboarding: application → IQ test → KYC → skills test → admin approval
const router = require('express').Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

const IQ_QUESTIONS = [
  { id: 1, question: 'Which number comes next: 2, 4, 8, 16, ?', options: ['24','32','30','28'], answer: '32' },
  { id: 2, question: 'If all Bloops are Razzles, and all Razzles are Lazzles, then all Bloops are:', options: ['Lazzles','Not Lazzles','Not Razzles','None of the above'], answer: 'Lazzles' },
  { id: 3, question: 'Complete the series: 1, 4, 9, 16, ?', options: ['20','25','24','22'], answer: '25' },
  { id: 4, question: 'A is the father of B. B is the father of C. What is A to C?', options: ['Son','Grandfather','Brother','Father'], answer: 'Grandfather' },
  { id: 5, question: 'Which is the odd one out: Apple, Banana, Mango, Potato?', options: ['Apple','Banana','Mango','Potato'], answer: 'Potato' },
  { id: 6, question: 'If 6 workers take 3 days to do a job, how long do 9 workers take?', options: ['4 days','2 days','1 day','3 days'], answer: '2 days' },
  { id: 7, question: 'What comes next: AZ, BY, CX, ?', options: ['DW','DE','EW','DX'], answer: 'DW' },
  { id: 8, question: 'Mirror image: the word CAT in a mirror looks like:', options: ['TAC','CAT','ꟸAꟸ','TAO'], answer: 'TAC' },
  { id: 9, question: 'If today is Wednesday, what day is it 100 days from now?', options: ['Friday','Monday','Saturday','Sunday'], answer: 'Friday' },
  { id: 10, question: 'Which number is missing: 3, 6, 11, 18, ?', options: ['25','27','26','28'], answer: '27' },
  { id: 11, question: 'Odd one out: 21, 25, 28, 35, 49', options: ['21','25','28','35'], answer: '25' },
  { id: 12, question: 'Complete: Doctor is to Hospital as Teacher is to ?', options: ['Book','School','Student','Class'], answer: 'School' },
  { id: 13, question: 'If FRIEND is coded as HUMJTK, how is CANDLE coded?', options: ['EDRIRL','EDRJMF','DCQHKF','ECPFKF'], answer: 'EDRJMF' },
  { id: 14, question: 'Find the pattern: 5, 10, 20, 40, ?', options: ['60','80','70','100'], answer: '80' },
  { id: 15, question: 'Rearrange: NIALP = ?', options: ['PLAIN','PANEL','LAPIN','PLINA'], answer: 'PLAIN' },
  { id: 16, question: 'If 5+3=28, 9+1=810, then 7+2=?', options: ['59','914','514','49'], answer: '514' },
  { id: 17, question: 'Which shape has the most sides: Triangle, Pentagon, Hexagon, Octagon?', options: ['Triangle','Pentagon','Hexagon','Octagon'], answer: 'Octagon' },
  { id: 18, question: 'Analogy: Gloves are to Hands as Shoes are to ?', options: ['Socks','Laces','Feet','Heels'], answer: 'Feet' },
  { id: 19, question: 'Find the next: 31, 29, 24, 22, 17, ?', options: ['15','13','12','14'], answer: '15' },
  { id: 20, question: 'A clock shows 3:15. What is the angle between the hour and minute hand?', options: ['0°','7.5°','15°','22.5°'], answer: '7.5°' },
];

const SKILLS_QUESTIONS = [
  { id: 1, question: 'A Seeker says "I feel like nobody cares about me." The best response is:', options: [
    'That\'s not true, people do care about you.',
    'That sounds really painful. I\'m here with you.',
    'You should try making more friends.',
    'Everyone feels that way sometimes, don\'t worry.'
  ], answer: 'That sounds really painful. I\'m here with you.' },
  { id: 2, question: 'During a session a Seeker mentions thoughts of self-harm. You should:', options: [
    'Try to handle it yourself, you are trained for this.',
    'Immediately share crisis helpline numbers and tell them you are not a therapist.',
    'End the session immediately without saying anything.',
    'Tell them to see a doctor.'
  ], answer: 'Immediately share crisis helpline numbers and tell them you are not a therapist.' },
  { id: 3, question: 'Which is active listening?', options: [
    'Giving advice quickly.',
    'Reflecting what the speaker said in your own words.',
    'Sharing your own similar experiences.',
    'Changing the topic to lighten the mood.'
  ], answer: 'Reflecting what the speaker said in your own words.' },
  { id: 4, question: 'A Seeker asks for medical advice. You should:', options: [
    'Give your best opinion based on what you know.',
    'Clearly say you are not a doctor and suggest they consult one.',
    'Search online and share what you find.',
    'Ignore the question.'
  ], answer: 'Clearly say you are not a doctor and suggest they consult one.' },
  { id: 5, question: 'What should a Listener NEVER do?', options: [
    'Ask open-ended questions.',
    'Share their personal phone number or social media.',
    'Validate the Seeker\'s feelings.',
    'Maintain confidentiality.'
  ], answer: 'Share their personal phone number or social media.' },
  { id: 6, question: 'A Seeker is crying and not speaking. The best response is:', options: [
    'End the session as it is not productive.',
    'Gently say "Take your time, I\'m here."',
    'Ask them to stop crying and talk.',
    'Fill the silence with stories about yourself.'
  ], answer: 'Gently say "Take your time, I\'m here."' },
  { id: 7, question: 'Boundaries mean:', options: [
    'Refusing to help the Seeker.',
    'Keeping the relationship professional and safe for both parties.',
    'Sharing your personal problems too.',
    'Messaging the Seeker outside the app.'
  ], answer: 'Keeping the relationship professional and safe for both parties.' },
  { id: 8, question: 'A Seeker asks "What should I do?" You should:', options: [
    'Tell them exactly what to do.',
    'Explore their options with them by asking guiding questions.',
    'Say it is not your problem.',
    'Give a quick answer so the session moves faster.'
  ], answer: 'Explore their options with them by asking guiding questions.' },
  { id: 9, question: 'Empathy means:', options: [
    'Feeling sorry for someone.',
    'Understanding and sharing the feelings of another.',
    'Agreeing with everything the Seeker says.',
    'Solving someone\'s problem.'
  ], answer: 'Understanding and sharing the feelings of another.' },
  { id: 10, question: 'After a difficult session where a Seeker shared something heavy, you should:', options: [
    'Call the Seeker to check on them.',
    'Take a short break to process your own emotions before the next session.',
    'Immediately take another session.',
    'Share the story with friends to process it.'
  ], answer: 'Take a short break to process your own emotions before the next session.' },
];

// Step 1: Submit application form
router.post('/apply', authenticate, requireRole('listener'), async (req, res) => {
  const { bio, motivation, topics, languages } = req.body;
  if (!bio || !motivation || !topics?.length) {
    return res.status(400).json({ error: 'bio, motivation and topics are required' });
  }
  try {
    const existing = await pool.query(
      'SELECT id, status FROM listener_applications WHERE user_id=$1 ORDER BY submitted_at DESC LIMIT 1',
      [req.user.id]
    );
    if (existing.rows.length && ['pending','iq_pending','kyc_pending','skills_pending','admin_review','approved'].includes(existing.rows[0].status)) {
      return res.status(409).json({ error: 'Application already in progress', status: existing.rows[0].status });
    }
    const result = await pool.query(
      `INSERT INTO listener_applications (user_id, bio, motivation, topics, languages, status)
       VALUES ($1,$2,$3,$4,$5,'iq_pending') RETURNING *`,
      [req.user.id, bio, motivation, topics, languages || ['english']]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get IQ test questions (no answers)
router.get('/iq-test/questions', authenticate, requireRole('listener'), (req, res) => {
  const questions = IQ_QUESTIONS.map(({ answer, ...q }) => q);
  res.json(questions);
});

// Step 2: Submit IQ test
router.post('/iq-test/submit', authenticate, requireRole('listener'), async (req, res) => {
  const { answers } = req.body; // { "1": "32", "2": "Lazzles", ... }
  if (!answers) return res.status(400).json({ error: 'answers required' });

  const app = await pool.query(
    'SELECT * FROM listener_applications WHERE user_id=$1 AND status=\'iq_pending\' ORDER BY submitted_at DESC LIMIT 1',
    [req.user.id]
  );
  if (!app.rows.length) return res.status(404).json({ error: 'No pending application found' });

  let score = 0;
  IQ_QUESTIONS.forEach(q => {
    if (answers[q.id] === q.answer) score++;
  });

  const passed = score >= 12; // 60% of 20
  await pool.query(
    `UPDATE listener_applications SET iq_test_score=$1, iq_test_passed=$2,
     iq_test_completed_at=NOW(), status=$3 WHERE id=$4`,
    [score, passed, passed ? 'kyc_pending' : 'rejected', app.rows[0].id]
  );

  res.json({ score, total: 20, passed, next_step: passed ? 'kyc' : null });
});

// Step 3: Submit KYC
router.post('/kyc/submit', authenticate, requireRole('listener'), async (req, res) => {
  const { kyc_id_url, kyc_bank_name, kyc_account_number, kyc_ifsc, kyc_upi_id } = req.body;
  if (!kyc_id_url || (!kyc_account_number && !kyc_upi_id)) {
    return res.status(400).json({ error: 'ID proof and bank/UPI details required' });
  }
  const app = await pool.query(
    'SELECT * FROM listener_applications WHERE user_id=$1 AND status=\'kyc_pending\' ORDER BY submitted_at DESC LIMIT 1',
    [req.user.id]
  );
  if (!app.rows.length) return res.status(404).json({ error: 'No KYC pending application found' });

  await pool.query(
    `UPDATE listener_applications SET kyc_id_url=$1, kyc_bank_name=$2, kyc_account_number=$3,
     kyc_ifsc=$4, kyc_upi_id=$5, kyc_completed=true, status='skills_pending' WHERE id=$6`,
    [kyc_id_url, kyc_bank_name, kyc_account_number, kyc_ifsc, kyc_upi_id, app.rows[0].id]
  );
  res.json({ success: true, next_step: 'skills_test' });
});

// Get skills test questions
router.get('/skills-test/questions', authenticate, requireRole('listener'), (req, res) => {
  const questions = SKILLS_QUESTIONS.map(({ answer, ...q }) => q);
  res.json(questions);
});

// Step 4: Submit skills test
router.post('/skills-test/submit', authenticate, requireRole('listener'), async (req, res) => {
  const { answers } = req.body;
  if (!answers) return res.status(400).json({ error: 'answers required' });

  const app = await pool.query(
    'SELECT * FROM listener_applications WHERE user_id=$1 AND status=\'skills_pending\' ORDER BY submitted_at DESC LIMIT 1',
    [req.user.id]
  );
  if (!app.rows.length) return res.status(404).json({ error: 'No skills test pending application found' });

  let score = 0;
  SKILLS_QUESTIONS.forEach(q => {
    if (answers[q.id] === q.answer) score++;
  });

  const passed = score >= 7; // 70% of 10
  await pool.query(
    `UPDATE listener_applications SET skills_test_score=$1, skills_test_passed=$2,
     skills_test_completed_at=NOW(), status=$3 WHERE id=$4`,
    [score, passed, passed ? 'admin_review' : 'rejected', app.rows[0].id]
  );

  res.json({ score, total: 10, passed, next_step: passed ? 'awaiting_admin' : null });
});

// Get my application status
router.get('/my-status', authenticate, requireRole('listener'), async (req, res) => {
  const result = await pool.query(
    `SELECT id, status, iq_test_score, iq_test_passed, kyc_completed,
     skills_test_score, skills_test_passed, admin_notes, submitted_at, reviewed_at
     FROM listener_applications WHERE user_id=$1 ORDER BY submitted_at DESC LIMIT 1`,
    [req.user.id]
  );
  if (!result.rows.length) return res.json({ status: 'not_applied' });
  res.json(result.rows[0]);
});

module.exports = router;
