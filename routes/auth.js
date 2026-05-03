'use strict';

const express = require('express');
const router = express.Router();

const LOGIN_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Casa — Sign In</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,600;1,9..144,400&display=swap" rel="stylesheet">
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    :root {
      --bg: #0f0e0c;
      --surface: #1a1916;
      --border: #2e2c28;
      --text: #e8e4dc;
      --muted: #7a7568;
      --accent: #8b7355;
    }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: 'DM Mono', monospace;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .login-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 3px;
      padding: 40px;
      width: 100%;
      max-width: 360px;
    }
    h1 {
      font-family: 'Fraunces', serif;
      font-size: 2rem;
      font-weight: 400;
      color: var(--text);
      margin-bottom: 8px;
      letter-spacing: -0.02em;
    }
    .subtitle {
      color: var(--muted);
      font-size: 0.8rem;
      margin-bottom: 32px;
    }
    label {
      display: block;
      font-size: 0.75rem;
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.08em;
      margin-bottom: 6px;
    }
    input {
      display: block;
      width: 100%;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 3px;
      color: var(--text);
      font-family: 'DM Mono', monospace;
      font-size: 0.875rem;
      padding: 10px 12px;
      margin-bottom: 20px;
      outline: none;
      transition: border-color 0.15s;
    }
    input:focus { border-color: var(--accent); }
    button {
      width: 100%;
      background: var(--accent);
      border: none;
      border-radius: 3px;
      color: #fff;
      font-family: 'DM Mono', monospace;
      font-size: 0.875rem;
      font-weight: 500;
      padding: 11px;
      cursor: pointer;
      transition: opacity 0.15s;
      margin-top: 4px;
    }
    button:hover { opacity: 0.85; }
    .error {
      background: rgba(192, 57, 43, 0.15);
      border: 1px solid rgba(192, 57, 43, 0.4);
      border-radius: 3px;
      color: #e74c3c;
      font-size: 0.8rem;
      padding: 10px 12px;
      margin-bottom: 20px;
    }
  </style>
</head>
<body>
  <div class="login-card">
    <h1>Casa</h1>
    <p class="subtitle">Home search dashboard</p>
    {{ERROR}}
    <form method="POST" action="/login">
      <label for="username">Username</label>
      <input type="text" id="username" name="username" autocomplete="username" required autofocus>
      <label for="password">Password</label>
      <input type="password" id="password" name="password" autocomplete="current-password" required>
      <button type="submit">Sign in</button>
    </form>
  </div>
</body>
</html>`;

router.get('/login', (req, res) => {
  if (req.session?.user) return res.redirect('/');
  res.send(LOGIN_HTML.replace('{{ERROR}}', ''));
});

router.post('/login', (req, res) => {
  const { username, password } = req.body;

  const users = [
    { username: process.env.USER1_USERNAME, password: process.env.USER1_PASSWORD },
    { username: process.env.USER2_USERNAME, password: process.env.USER2_PASSWORD },
  ].filter(u => u.username && u.password);

  const match = users.find(u => u.username === username && u.password === password);

  if (!match) {
    return res.send(
      LOGIN_HTML.replace('{{ERROR}}', '<div class="error">Invalid username or password.</div>')
    );
  }

  req.session.user = { username };
  res.redirect('/');
});

router.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

module.exports = router;
