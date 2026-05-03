'use strict';

require('dotenv').config();

const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs');

const { initDb } = require('./database');

// Ensure uploads directory exists
const UPLOADS_PATH = process.env.UPLOADS_PATH || './uploads';
fs.mkdirSync(UPLOADS_PATH, { recursive: true });

// Init database
initDb();

const app = express();

// ── Middleware ────────────────────────────────────────────────────────────────

app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  },
}));

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// ── Auth middleware ───────────────────────────────────────────────────────────

function requireAuth(req, res, next) {
  if (req.session?.user) return next();
  if (req.path.startsWith('/api/')) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  return res.redirect('/login');
}

// ── Routes ────────────────────────────────────────────────────────────────────

// Auth routes (no auth required)
const authRouter = require('./routes/auth');
app.use('/', authRouter);

// All routes below require auth
app.use(requireAuth);

// Page routes
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

app.get('/property/:id', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'property.html'));
});

// Current user
app.get('/api/me', (req, res) => res.json({ username: req.session.user.username }));

// API routes
const propertiesRouter = require('./routes/properties');
const listingRouter = require('./routes/listing');
const inspectionRouter = require('./routes/inspection');

app.use('/api/properties', propertiesRouter);
app.use('/api/properties', listingRouter);
app.use('/api/properties', inspectionRouter);

// ── Start ─────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Casa running at http://localhost:${PORT}`);
});
