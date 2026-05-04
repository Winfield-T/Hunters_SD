'use strict';

const express = require('express');
const router = express.Router();
const db = require('../database');

// ── Geocoding ─────────────────────────────────────────────────────────────────

async function geocode(address) {
  try {
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(address)}&format=json&limit=1`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Casa/1.0 (personal home search app)' },
    });
    const data = await res.json();
    if (data[0]) {
      return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
    }
  } catch (err) {
    console.error('Geocode error:', err.message);
  }
  return { lat: null, lng: null };
}

// ── GET /api/properties ───────────────────────────────────────────────────────

router.get('/', (req, res) => {
  const { sort = 'priority', dir = 'asc' } = req.query;
  const validSorts = ['price', 'status', 'created', 'priority'];
  const validDirs = ['asc', 'desc'];
  const safSort = validSorts.includes(sort) ? sort : 'priority';
  const safDir = validDirs.includes(dir) ? dir : 'asc';
  const properties = db.getAllProperties(safSort, safDir);
  res.json(properties);
});

// ── POST /api/properties/reorder ─────────────────────────────────────────────

router.post('/reorder', (req, res) => {
  const updates = req.body;
  if (!Array.isArray(updates)) return res.status(400).json({ error: 'Expected array' });
  db.reorderProperties(updates.map(u => ({ id: parseInt(u.id, 10), sort_order: parseInt(u.sort_order, 10) })));
  res.sendStatus(204);
});

// ── POST /api/properties ──────────────────────────────────────────────────────

router.post('/', async (req, res) => {
  const { address, list_price, our_price, status } = req.body;
  if (!address || !address.trim()) {
    return res.status(400).json({ error: 'address is required' });
  }

  const { lat, lng } = await geocode(address.trim());
  const property = db.insertProperty({
    address: address.trim(),
    lat,
    lng,
    list_price: list_price ? parseInt(list_price, 10) : null,
    our_price: our_price ? parseInt(our_price, 10) : null,
    status: status || 'New',
  });

  res.status(201).json(property);
});

// ── GET /api/properties/:id ───────────────────────────────────────────────────

router.get('/:id', (req, res) => {
  const property = db.getPropertyWithDetails(parseInt(req.params.id, 10));
  if (!property) return res.status(404).json({ error: 'Not found' });
  res.json(property);
});

// ── PATCH /api/properties/:id ─────────────────────────────────────────────────

router.patch('/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.getPropertyById(id);
  if (!existing) return res.status(404).json({ error: 'Not found' });

  const { address, list_price, our_price, status, notes } = req.body;
  const updates = {};

  if (address !== undefined) {
    updates.address = address.trim();
    if (updates.address !== existing.address) {
      const coords = await geocode(updates.address);
      updates.lat = coords.lat;
      updates.lng = coords.lng;
    }
  }
  if (list_price !== undefined) updates.list_price = list_price === '' ? null : parseInt(list_price, 10);
  if (our_price !== undefined) updates.our_price = our_price === '' ? null : parseInt(our_price, 10);
  if (status !== undefined) updates.status = status;
  if (notes !== undefined) updates.notes = notes;

  const updated = db.updateProperty(id, updates);
  res.json(updated);
});

// ── DELETE /api/properties/:id ────────────────────────────────────────────────

router.delete('/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.getPropertyById(id);
  if (!existing) return res.status(404).json({ error: 'Not found' });

  const fs = require('fs');
  const path = require('path');
  const UPLOADS_PATH = process.env.UPLOADS_PATH || './uploads';

  const filenames = db.deleteProperty(id);
  for (const filename of filenames) {
    try {
      fs.unlinkSync(path.join(UPLOADS_PATH, filename));
    } catch (e) {
      // File may already be gone — ignore
    }
  }

  res.sendStatus(204);
});

// ── POST /api/properties/:id/unit-details ─────────────────────────────────────

router.post('/:id/unit-details', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.getPropertyById(id);
  if (!existing) return res.status(404).json({ error: 'Not found' });

  const { label, value } = req.body;
  if (!label || !label.trim()) return res.status(400).json({ error: 'label is required' });
  if (!value || !value.trim()) return res.status(400).json({ error: 'value is required' });

  const row = db.insertUnitDetail(id, label.trim(), value.trim());
  res.status(201).json(row);
});

// ── DELETE /api/properties/:id/unit-details/:detailId ─────────────────────────

router.delete('/:id/unit-details/:detailId', (req, res) => {
  db.deleteUnitDetail(parseInt(req.params.detailId, 10));
  res.sendStatus(204);
});

module.exports = router;
