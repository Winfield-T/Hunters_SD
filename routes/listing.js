'use strict';

const express = require('express');
const router = express.Router();
const db = require('../database');

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';

function extractJson(text) {
  // Strip markdown fences first
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();

  // If it starts with { or [ it's clean JSON
  if (text.startsWith('{') || text.startsWith('[')) return text;

  // Otherwise find the first { or [ and last matching } or ]
  const objStart = text.indexOf('{');
  const arrStart = text.indexOf('[');

  if (objStart === -1 && arrStart === -1) return text;

  const isObj = objStart !== -1 && (arrStart === -1 || objStart < arrStart);
  const start = isObj ? objStart : arrStart;
  const endChar = isObj ? '}' : ']';
  const end = text.lastIndexOf(endChar);

  if (end === -1) return text;
  return text.slice(start, end + 1);
}

async function callClaude(messages, system, tools = null) {
  const body = {
    model: 'claude-sonnet-4-6',
    max_tokens: 4096,
    system,
    messages,
  };
  if (tools) body.tools = tools;

  const res = await fetch(ANTHROPIC_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      ...(tools ? { 'anthropic-beta': 'web-search-2025-03-05' } : {}),
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Claude API error ${res.status}: ${err}`);
  }

  return res.json();
}

function extractTextFromResponse(response) {
  // Collect all text content blocks (may come after tool_use blocks)
  const texts = (response.content || [])
    .filter(b => b.type === 'text')
    .map(b => b.text)
    .join('');
  return texts;
}

// ── POST /api/properties/:id/fetch-listing ────────────────────────────────────

const LISTING_SYSTEM = `You are a real estate data extractor. Use web search to find the listing for the provided URL or address.

Return ONLY valid JSON with NO markdown or backticks:
{
  "address": "full address",
  "price": 850000,
  "beds": 3,
  "baths": 2,
  "sqft": 1450,
  "lot_sqft": 6000,
  "year_built": 1962,
  "property_type": "Single Family",
  "hoa_monthly": null,
  "days_on_market": 12,
  "price_per_sqft": 587,
  "listing_agent": "Jane Smith, Compass",
  "description": "full listing description text",
  "features": ["Central AC", "2-car garage", "Updated kitchen"],
  "school_district": "San Diego Unified",
  "walk_score": 72,
  "adu": false,
  "adu_details": null,
  "garage": true,
  "garage_details": "2-car attached",
  "solar": false,
  "solar_details": null,
  "photo_url": "https://example.com/photo.jpg",
  "source_url": "url you found the listing at"
}

Field instructions:
- price_per_sqft: calculate as price/sqft, or extract directly from listing if shown
- adu: true if listing mentions ADU, guest house, or second unit; false otherwise
- adu_details: description of the ADU if present (size, type, permitted status), otherwise null
- garage: true if listing mentions any garage or carport; false otherwise
- garage_details: garage description (e.g. "2-car attached garage"), otherwise null
- solar: true if listing mentions solar panels; false otherwise
- solar_details: solar details if present (e.g. "leased 6.2kW system", "owned 4kW"), otherwise null
- photo_url: the first/primary listing photo URL (a direct image URL ending in .jpg/.png/.webp); null if not found

If a field is not found, use null. Return ONLY the JSON.`;

router.post('/:id/fetch-listing', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const property = db.getPropertyById(id);
  if (!property) return res.status(404).json({ error: 'Not found' });

  const { url, address } = req.body;
  if (!url && !address) {
    return res.status(400).json({ error: 'url or address is required' });
  }

  const userContent = url
    ? `Find and extract listing data for this URL: ${url}`
    : `Find and extract listing data for this property: ${address}`;

  try {
    const response = await callClaude(
      [{ role: 'user', content: userContent }],
      LISTING_SYSTEM,
      [{ type: 'web_search_20250305', name: 'web_search' }],
    );

    const text = extractTextFromResponse(response);
    if (!text) throw new Error('No text content in Claude response');

    const parsed = JSON.parse(extractJson(text));
    const updates = { listing_data: JSON.stringify(parsed) };
    if (parsed.price) updates.list_price = parsed.price;
    db.updateProperty(id, updates);
    res.json(parsed);
  } catch (err) {
    console.error('fetch-listing error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/properties/:id/checklist ───────────────────────────────────────

const CHECKLIST_SYSTEM = `You are a home buyer advisor. Given a property listing, generate a practical buyer's checklist of questions to ask the seller's agent, inspector, or to research independently.

Return ONLY a JSON array with NO markdown or backticks:
[
  { "category": "Structural", "question": "When was the roof last replaced?" },
  { "category": "Legal", "question": "Are there any open permits?" }
]

Categories to cover: Structural, Systems (HVAC/plumbing/electrical), Legal & Title, HOA (if applicable), Neighborhood, Financial, History & Disclosures, Inspection Follow-up.

Generate 20-35 questions tailored to the specific property details provided. Return ONLY the JSON array.`;

router.post('/:id/checklist', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const property = db.getPropertyById(id);
  if (!property) return res.status(404).json({ error: 'Not found' });

  const listingData = property.listing_data ? JSON.parse(property.listing_data) : null;
  const context = {
    address: property.address,
    list_price: property.list_price,
    notes: property.notes,
    ...(listingData || {}),
  };

  try {
    const response = await callClaude(
      [{ role: 'user', content: `Generate a buyer checklist for this property:\n${JSON.stringify(context, null, 2)}` }],
      CHECKLIST_SYSTEM,
    );

    const text = extractTextFromResponse(response);
    if (!text) throw new Error('No text content in Claude response');

    const parsed = JSON.parse(extractJson(text));
    res.json(parsed);
  } catch (err) {
    console.error('checklist error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
