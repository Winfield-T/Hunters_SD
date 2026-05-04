'use strict';

const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || './casa.db';

let db;

function getDb() {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
  }
  return db;
}

function initDb() {
  const db = getDb();

  db.exec(`
    CREATE TABLE IF NOT EXISTS properties (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      address         TEXT NOT NULL,
      lat             REAL,
      lng             REAL,
      list_price      INTEGER,
      our_price       INTEGER,
      status          TEXT DEFAULT 'New',
      inspection_done INTEGER DEFAULT 0,
      listing_data    TEXT,
      notes           TEXT,
      created_at      TEXT DEFAULT (datetime('now')),
      updated_at      TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS unit_details (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE,
      label       TEXT NOT NULL,
      value       TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS inspections (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id   INTEGER REFERENCES properties(id) ON DELETE CASCADE,
      filename      TEXT NOT NULL,
      original_name TEXT NOT NULL,
      analysis      TEXT,
      created_at    TEXT DEFAULT (datetime('now'))
    );

    CREATE TRIGGER IF NOT EXISTS update_properties_updated_at
    AFTER UPDATE ON properties
    BEGIN
      UPDATE properties SET updated_at = datetime('now') WHERE id = NEW.id;
    END;
  `);

  // Add sort_order column if it doesn't exist yet (safe migration)
  try {
    db.exec(`ALTER TABLE properties ADD COLUMN sort_order INTEGER DEFAULT 0`);
  } catch (_) {
    // Column already exists — ignore
  }
}

// ── Properties ────────────────────────────────────────────────────────────────

const SORT_COLS = {
  price:    'list_price',
  status:   'status',
  created:  'created_at',
  priority: 'sort_order',
};

function getAllProperties(sort = 'priority', dir = 'asc') {
  const col = SORT_COLS[sort] || 'sort_order';
  const order = dir === 'asc' ? 'ASC' : 'DESC';
  return getDb()
    .prepare(`SELECT id, address, lat, lng, list_price, our_price, status, inspection_done,
                     created_at, sort_order, listing_data
              FROM properties ORDER BY ${col} ${order}`)
    .all();
}

function reorderProperties(updates) {
  const db = getDb();
  const stmt = db.prepare('UPDATE properties SET sort_order = ? WHERE id = ?');
  const txn = db.transaction((rows) => {
    for (const { id, sort_order } of rows) {
      stmt.run(sort_order, id);
    }
  });
  txn(updates);
}

function getPropertyById(id) {
  return getDb()
    .prepare('SELECT * FROM properties WHERE id = ?')
    .get(id);
}

function getPropertyWithDetails(id) {
  const db = getDb();
  const property = db.prepare('SELECT * FROM properties WHERE id = ?').get(id);
  if (!property) return null;

  const unitDetails = db
    .prepare('SELECT * FROM unit_details WHERE property_id = ? ORDER BY id ASC')
    .all(id);

  const inspections = db
    .prepare(`SELECT id, original_name, created_at,
                     CASE WHEN analysis IS NOT NULL THEN 1 ELSE 0 END as has_analysis
              FROM inspections WHERE property_id = ? ORDER BY created_at DESC`)
    .all(id);

  return { ...property, unit_details: unitDetails, inspections };
}

function insertProperty({ address, lat, lng, list_price, our_price, status }) {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO properties (address, lat, lng, list_price, our_price, status)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    address,
    lat ?? null,
    lng ?? null,
    list_price ?? null,
    our_price ?? null,
    status || 'New',
  );
  return getPropertyById(result.lastInsertRowid);
}

function updateProperty(id, fields) {
  const allowed = ['address', 'lat', 'lng', 'list_price', 'our_price', 'status', 'notes', 'listing_data'];
  const updates = [];
  const values = [];

  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) {
      updates.push(`${key} = ?`);
      values.push(fields[key]);
    }
  }

  if (updates.length === 0) return getPropertyById(id);

  values.push(id);
  getDb()
    .prepare(`UPDATE properties SET ${updates.join(', ')} WHERE id = ?`)
    .run(...values);

  return getPropertyById(id);
}

function deleteProperty(id) {
  const db = getDb();
  // Collect filenames before cascade delete
  const files = db
    .prepare('SELECT filename FROM inspections WHERE property_id = ?')
    .all(id)
    .map(r => r.filename);

  db.prepare('DELETE FROM properties WHERE id = ?').run(id);
  return files;
}

// ── Unit Details ──────────────────────────────────────────────────────────────

function insertUnitDetail(property_id, label, value) {
  const db = getDb();
  const result = db
    .prepare('INSERT INTO unit_details (property_id, label, value) VALUES (?, ?, ?)')
    .run(property_id, label, value);
  return db.prepare('SELECT * FROM unit_details WHERE id = ?').get(result.lastInsertRowid);
}

function deleteUnitDetail(id) {
  getDb().prepare('DELETE FROM unit_details WHERE id = ?').run(id);
}

// ── Inspections ───────────────────────────────────────────────────────────────

function insertInspection(property_id, filename, original_name, analysis) {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO inspections (property_id, filename, original_name, analysis)
    VALUES (?, ?, ?, ?)
  `).run(property_id, filename, original_name, analysis);
  return db.prepare('SELECT * FROM inspections WHERE id = ?').get(result.lastInsertRowid);
}

function getInspection(id) {
  return getDb().prepare('SELECT * FROM inspections WHERE id = ?').get(id);
}

function deleteInspection(id) {
  const db = getDb();
  const row = db.prepare('SELECT filename, property_id FROM inspections WHERE id = ?').get(id);
  if (!row) return null;
  db.prepare('DELETE FROM inspections WHERE id = ?').run(id);
  return row;
}

function setInspectionDone(property_id, val) {
  getDb()
    .prepare('UPDATE properties SET inspection_done = ? WHERE id = ?')
    .run(val, property_id);
}

function countInspections(property_id) {
  return getDb()
    .prepare('SELECT COUNT(*) as cnt FROM inspections WHERE property_id = ?')
    .get(property_id).cnt;
}

module.exports = {
  initDb,
  getAllProperties,
  reorderProperties,
  getPropertyById,
  getPropertyWithDetails,
  insertProperty,
  updateProperty,
  deleteProperty,
  insertUnitDetail,
  deleteUnitDetail,
  insertInspection,
  getInspection,
  deleteInspection,
  setInspectionDone,
  countInspections,
};
