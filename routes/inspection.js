'use strict';

const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('../database');

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';

// ── Multer config ─────────────────────────────────────────────────────────────

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dest = process.env.UPLOADS_PATH || './uploads';
    fs.mkdirSync(dest, { recursive: true });
    cb(null, dest);
  },
  filename: (req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${req.params.id}_${Date.now()}_${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf') return cb(null, true);
    cb(new Error('Only PDF files are allowed'));
  },
});

// ── Claude helper ─────────────────────────────────────────────────────────────

const INSPECTION_SYSTEM = `You are a home inspection analyzer. Carefully analyze this inspection report PDF and extract all issues, deficiencies, and items requiring attention.

Return ONLY valid JSON with NO markdown or backticks:
{
  "property_address": "address from report or null",
  "inspection_date": "date from report or null",
  "summary": {
    "total_issues": 0,
    "va_issues": 0,
    "safety_issues": 0,
    "structural_issues": 0,
    "maintenance_issues": 0
  },
  "issues": [
    {
      "id": 1,
      "category": "Safety",
      "description": "Detailed description of the issue",
      "location": "Where in the home",
      "severity": "High",
      "va_relevant": false,
      "recommendation": "What should be done"
    }
  ]
}

Category values: "Safety", "Structural", "Maintenance", "VA"
Severity values: "High", "Medium", "Low"
va_relevant: true if this issue would typically fail a VA loan appraisal

Extract EVERY issue mentioned. Do not summarize or skip items. Return ONLY the JSON.`;

async function analyzeWithClaude(base64Pdf) {
  const res = await fetch(ANTHROPIC_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 8192,
      system: INSPECTION_SYSTEM,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'document',
              source: {
                type: 'base64',
                media_type: 'application/pdf',
                data: base64Pdf,
              },
            },
            {
              type: 'text',
              text: 'Analyze this home inspection report and extract all issues as specified.',
            },
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Claude API error ${res.status}: ${err}`);
  }

  const data = await res.json();
  const text = (data.content || [])
    .filter(b => b.type === 'text')
    .map(b => b.text)
    .join('');

  if (!text) throw new Error('No text content in Claude response');

  let stripped = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
  if (!stripped.startsWith('{') && !stripped.startsWith('[')) {
    const s = stripped.indexOf('{') !== -1 ? stripped.indexOf('{') : stripped.indexOf('[');
    const e = stripped.lastIndexOf('}') !== -1 ? stripped.lastIndexOf('}') : stripped.lastIndexOf(']');
    if (s !== -1 && e !== -1) stripped = stripped.slice(s, e + 1);
  }
  return JSON.parse(stripped);
}

// ── POST /api/properties/:id/inspection ───────────────────────────────────────

router.post('/:id/inspection', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const property = db.getPropertyById(id);
  if (!property) return res.status(404).json({ error: 'Not found' });

  upload.single('pdf')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'No PDF uploaded' });

    try {
      const fileBuffer = fs.readFileSync(req.file.path);
      const base64Pdf = fileBuffer.toString('base64');

      const analysis = await analyzeWithClaude(base64Pdf);
      const analysisJson = JSON.stringify(analysis);

      const record = db.insertInspection(
        id,
        req.file.filename,
        req.file.originalname,
        analysisJson,
      );
      db.setInspectionDone(id, 1);

      res.status(201).json({
        ...record,
        analysis,
      });
    } catch (err) {
      // Clean up uploaded file on analysis failure
      try { fs.unlinkSync(req.file.path); } catch (_) {}
      console.error('Inspection analysis error:', err.message);
      res.status(500).json({ error: err.message });
    }
  });
});

// ── GET /api/properties/:id/inspection/:inspectionId ─────────────────────────

router.get('/:id/inspection/:inspectionId', (req, res) => {
  const record = db.getInspection(parseInt(req.params.inspectionId, 10));
  if (!record || record.property_id !== parseInt(req.params.id, 10)) {
    return res.status(404).json({ error: 'Not found' });
  }

  res.json({
    ...record,
    analysis: record.analysis ? JSON.parse(record.analysis) : null,
  });
});

// ── DELETE /api/properties/:id/inspection/:inspectionId ───────────────────────

router.delete('/:id/inspection/:inspectionId', (req, res) => {
  const propertyId = parseInt(req.params.id, 10);
  const inspectionId = parseInt(req.params.inspectionId, 10);

  const row = db.deleteInspection(inspectionId);
  if (!row) return res.status(404).json({ error: 'Not found' });

  // Delete file from disk
  const UPLOADS_PATH = process.env.UPLOADS_PATH || './uploads';
  try {
    fs.unlinkSync(path.join(UPLOADS_PATH, row.filename));
  } catch (_) {}

  // If no inspections remain, mark property inspection_done = 0
  const remaining = db.countInspections(propertyId);
  if (remaining === 0) db.setInspectionDone(propertyId, 0);

  res.sendStatus(204);
});

module.exports = router;
