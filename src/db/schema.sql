-- SunoNa Database Schema (v2 - based on new blueprint)
-- Run this in Supabase SQL Editor

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- USERS
-- ============================================================
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email VARCHAR(255) UNIQUE NOT NULL,
  phone VARCHAR(20) UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('seeker', 'listener', 'admin')),
  full_name VARCHAR(255) NOT NULL,
  profile_photo_url TEXT,
  is_verified BOOLEAN DEFAULT false,
  is_active BOOLEAN DEFAULT true,
  fcm_token TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- LISTENER APPLICATIONS (onboarding pipeline)
-- ============================================================
CREATE TABLE listener_applications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  -- Step 1: Application form
  bio TEXT NOT NULL,
  motivation TEXT NOT NULL,
  topics TEXT[] NOT NULL,        -- e.g. ['stress', 'relationships', 'career', 'studies']
  languages TEXT[] DEFAULT ARRAY['english'],
  -- Step 2: IQ test
  iq_test_score INTEGER,         -- out of 20
  iq_test_passed BOOLEAN DEFAULT false,
  iq_test_completed_at TIMESTAMPTZ,
  -- Step 3: KYC
  kyc_id_url TEXT,               -- uploaded ID proof
  kyc_bank_name VARCHAR(255),
  kyc_account_number VARCHAR(50),
  kyc_ifsc VARCHAR(20),
  kyc_upi_id VARCHAR(100),
  kyc_completed BOOLEAN DEFAULT false,
  -- Step 4: Listening skills test
  skills_test_score INTEGER,     -- out of 10
  skills_test_passed BOOLEAN DEFAULT false,
  skills_test_completed_at TIMESTAMPTZ,
  -- Admin review
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'iq_pending', 'kyc_pending', 'skills_pending', 'admin_review', 'approved', 'rejected')),
  admin_notes TEXT,
  reviewed_by UUID REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- LISTENER PROFILES
-- ============================================================
CREATE TABLE listener_profiles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  bio TEXT,
  topics TEXT[] DEFAULT ARRAY[]::TEXT[],
  languages TEXT[] DEFAULT ARRAY['english'],
  -- Badge / tier system
  badge_level INTEGER DEFAULT 0 CHECK (badge_level BETWEEN 0 AND 4),
  -- 0 = New, 1 = Badge1 (50 sessions), 2 = Badge2 (100), 3 = Badge3 (200+)
  sessions_completed INTEGER DEFAULT 0,
  -- Pricing (in paise: ₹500 = 50000)
  price_per_session INTEGER DEFAULT 30000,  -- default ₹300
  max_price_allowed INTEGER DEFAULT 50000,  -- ₹500 for new listener
  -- Stats
  rating DECIMAL(3,2) DEFAULT 0.00,
  total_reviews INTEGER DEFAULT 0,
  -- Status
  is_available BOOLEAN DEFAULT false,
  is_active BOOLEAN DEFAULT true,
  -- Earnings
  total_earned INTEGER DEFAULT 0,           -- in paise
  pending_payout INTEGER DEFAULT 0,         -- in paise
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- SESSIONS
-- ============================================================
CREATE TABLE sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  seeker_id UUID REFERENCES users(id),
  listener_id UUID REFERENCES users(id),
  is_trial BOOLEAN DEFAULT false,            -- free 5-min trial
  duration_minutes INTEGER DEFAULT 25,       -- 5 for trial, 25 for paid
  status VARCHAR(30) DEFAULT 'pending' CHECK (status IN (
    'pending', 'accepted', 'ongoing', 'completed', 'cancelled', 'declined'
  )),
  -- Payment
  amount INTEGER DEFAULT 0,                  -- total paid by seeker (paise), 0 for trial
  platform_fee INTEGER DEFAULT 0,            -- 20% (paise)
  listener_earning INTEGER DEFAULT 0,        -- 80% (paise)
  razorpay_order_id VARCHAR(255),
  razorpay_payment_id VARCHAR(255),
  payment_status VARCHAR(20) DEFAULT 'pending' CHECK (payment_status IN (
    'pending', 'paid', 'refunded', 'failed', 'na'
  )),
  -- Timestamps
  requested_at TIMESTAMPTZ DEFAULT NOW(),
  accepted_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- MESSAGES
-- ============================================================
CREATE TABLE messages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  session_id UUID REFERENCES sessions(id) ON DELETE CASCADE,
  sender_id UUID REFERENCES users(id),
  content TEXT NOT NULL,
  is_read BOOLEAN DEFAULT false,
  is_system BOOLEAN DEFAULT false,           -- system messages (session start/end)
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- REVIEWS
-- ============================================================
CREATE TABLE reviews (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  session_id UUID UNIQUE REFERENCES sessions(id),
  seeker_id UUID REFERENCES users(id),
  listener_id UUID REFERENCES users(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  review_text TEXT,
  is_public BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- REPORTS
-- ============================================================
CREATE TABLE reports (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  reporter_id UUID REFERENCES users(id),
  reported_id UUID REFERENCES users(id),
  session_id UUID REFERENCES sessions(id),
  reason TEXT NOT NULL,
  details TEXT,
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'actioned', 'dismissed')),
  admin_notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ
);

-- ============================================================
-- PAYOUTS
-- ============================================================
CREATE TABLE payouts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  listener_id UUID REFERENCES users(id),
  amount INTEGER NOT NULL,                   -- in paise
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  payment_reference VARCHAR(255),
  notes TEXT,
  initiated_at TIMESTAMPTZ DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

-- ============================================================
-- OTP VERIFICATION
-- ============================================================
CREATE TABLE otp_verifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  phone VARCHAR(20),
  email VARCHAR(255),
  otp_code VARCHAR(6) NOT NULL,
  purpose VARCHAR(30) DEFAULT 'login' CHECK (purpose IN ('login', 'register', 'reset')),
  is_used BOOLEAN DEFAULT false,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- INDEXES
-- ============================================================
CREATE INDEX idx_sessions_seeker ON sessions(seeker_id);
CREATE INDEX idx_sessions_listener ON sessions(listener_id);
CREATE INDEX idx_sessions_status ON sessions(status);
CREATE INDEX idx_messages_session ON messages(session_id);
CREATE INDEX idx_listener_profiles_available ON listener_profiles(is_available);
CREATE INDEX idx_listener_profiles_badge ON listener_profiles(badge_level);
CREATE INDEX idx_reports_status ON reports(status);

-- ============================================================
-- AUTO-UPDATE TIMESTAMPS
-- ============================================================
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_sessions_updated_at BEFORE UPDATE ON sessions FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_listener_profiles_updated_at BEFORE UPDATE ON listener_profiles FOR EACH ROW EXECUTE FUNCTION update_updated_at();
