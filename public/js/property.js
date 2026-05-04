'use strict';

// ── Property ID from URL ──────────────────────────────────────────────────────

const PROP_ID = (() => {
  const parts = location.pathname.split('/');
  return parseInt(parts[parts.length - 1], 10);
})();

// ── State ─────────────────────────────────────────────────────────────────────

let property = null;
let fetchedListingData = null;
let activeFilter = 'all';

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtMoney(n) {
  if (n == null || n === '') return '';
  return '$' + Number(n).toLocaleString();
}

function hashStr(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return Math.abs(h).toString(36);
}

function escHtml(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function api(method, path, body) {
  const opts = { method, headers: {} };
  if (body && !(body instanceof FormData)) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  } else if (body) {
    opts.body = body;
  }
  const res = await fetch(`/api/properties/${PROP_ID}${path}`, opts);
  const data = res.status === 204 ? null : await res.json();
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data;
}

// ── Load property ─────────────────────────────────────────────────────────────

async function loadProperty() {
  try {
    property = await api('GET', '');
    render();
  } catch (err) {
    document.body.innerHTML = `<div class="error-msg" style="margin:40px auto;max-width:400px">
      Failed to load property: ${err.message}</div>`;
  }
}

function render() {
  document.title = `Casa — ${property.address}`;

  // Address + meta
  document.getElementById('prop-address').textContent = property.address;

  // Subtext: price + beds/baths if listing_data available
  const ld = property.listing_data ? (() => { try { return JSON.parse(property.listing_data); } catch { return null; } })() : null;
  if (ld) {
    const parts = [];
    if (ld.price) parts.push(fmtMoney(ld.price));
    if (ld.beds)  parts.push(`${ld.beds}bd`);
    if (ld.baths) parts.push(`${ld.baths}ba`);
    if (ld.sqft)  parts.push(`${Number(ld.sqft).toLocaleString()} sqft`);
    document.getElementById('prop-subtext').textContent = parts.join(' · ');
  }

  // Photo
  if (ld?.photo_url) {
    const photoWrap = document.getElementById('prop-photo-wrap');
    document.getElementById('prop-photo').src = ld.photo_url;
    photoWrap.style.display = '';
  }

  // Show header + tabs
  document.getElementById('prop-header').style.display = '';
  document.getElementById('tab-bar').style.display = '';

  // Status
  const statusSel = document.getElementById('status-select');
  statusSel.value = property.status;
  statusSel.style.display = '';

  document.getElementById('delete-btn').style.display = '';

  // Show "Search listing" button only when address is known
  document.getElementById('fetch-address-btn').style.display = '';

  // Pricing
  document.getElementById('list-price-input').value = property.list_price || '';
  document.getElementById('our-price-input').value = property.our_price || '';
  updatePriceDiff();

  // Notes
  document.getElementById('notes-input').value = property.notes || '';

  // Listing data
  renderListingInfo();

  // Unit details
  renderUnitDetails();

  // Inspection (only when that tab is active — render lazily)
  renderInspectionArea();
}

// ── Tabs ──────────────────────────────────────────────────────────────────────

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
    btn.classList.add('active');
    document.getElementById('tab-' + btn.dataset.tab).classList.remove('hidden');
  });
});

// ── Status ────────────────────────────────────────────────────────────────────

document.getElementById('status-select').addEventListener('change', async (e) => {
  try {
    await api('PATCH', '', { status: e.target.value });
    property.status = e.target.value;
  } catch (err) {
    e.target.value = property.status;
    alert('Failed to update status: ' + err.message);
  }
});

// ── Delete ────────────────────────────────────────────────────────────────────

document.getElementById('delete-btn').addEventListener('click', async () => {
  if (!confirm(`Delete "${property.address}"? This cannot be undone.`)) return;
  try {
    await api('DELETE', '');
    location.href = '/';
  } catch (err) {
    alert('Failed to delete: ' + err.message);
  }
});

// ── Pricing ───────────────────────────────────────────────────────────────────

function updatePriceDiff() {
  const list = parseInt(document.getElementById('list-price-input').value, 10) || 0;
  const our  = parseInt(document.getElementById('our-price-input').value, 10) || 0;
  const el = document.getElementById('price-diff');
  if (!list || !our) { el.textContent = ''; return; }
  const diff = our - list;
  const pct = ((diff / list) * 100).toFixed(1);
  const sign = diff > 0 ? '+' : '';
  el.textContent = `${sign}${fmtMoney(diff)} (${sign}${pct}%)`;
  el.className = 'price-diff ' + (diff <= 0 ? 'below' : 'above');
}

async function savePrice() {
  const list_price = document.getElementById('list-price-input').value || null;
  const our_price  = document.getElementById('our-price-input').value || null;
  try {
    await api('PATCH', '', { list_price, our_price });
    property.list_price = list_price ? parseInt(list_price, 10) : null;
    property.our_price  = our_price  ? parseInt(our_price, 10)  : null;
  } catch (err) {
    console.error('Price save failed:', err.message);
  }
}

document.getElementById('list-price-input').addEventListener('input', updatePriceDiff);
document.getElementById('our-price-input').addEventListener('input', updatePriceDiff);
document.getElementById('list-price-input').addEventListener('blur', savePrice);
document.getElementById('our-price-input').addEventListener('blur', savePrice);

// ── Notes ─────────────────────────────────────────────────────────────────────

let notesTimer = null;

document.getElementById('notes-input').addEventListener('input', () => {
  clearTimeout(notesTimer);
  document.getElementById('notes-save-status').textContent = 'Unsaved…';
  notesTimer = setTimeout(saveNotes, 800);
});

async function saveNotes() {
  const notes = document.getElementById('notes-input').value;
  try {
    await api('PATCH', '', { notes });
    property.notes = notes;
    const now = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    document.getElementById('notes-save-status').textContent = `Saved at ${now}`;
  } catch (err) {
    document.getElementById('notes-save-status').textContent = 'Save failed';
  }
}

// ── Unit Details ──────────────────────────────────────────────────────────────

function renderUnitDetails() {
  const list = document.getElementById('unit-details-list');
  if (!property.unit_details || property.unit_details.length === 0) {
    list.innerHTML = '<p class="text-muted" style="font-size:0.82rem">No details added yet.</p>';
    return;
  }
  list.innerHTML = property.unit_details.map(d => `
    <div class="unit-detail-row" data-id="${d.id}">
      <span class="unit-detail-label">${escHtml(d.label)}</span>
      <span>${escHtml(d.value)}</span>
      <button class="delete-detail-btn" data-id="${d.id}" title="Remove">×</button>
    </div>
  `).join('');

  list.querySelectorAll('.delete-detail-btn').forEach(btn => {
    btn.addEventListener('click', deleteUnitDetail);
  });
}

async function deleteUnitDetail(e) {
  const id = e.currentTarget.dataset.id;
  try {
    await api('DELETE', `/unit-details/${id}`);
    property.unit_details = property.unit_details.filter(d => d.id != id);
    renderUnitDetails();
  } catch (err) {
    alert('Failed to delete detail: ' + err.message);
  }
}

document.getElementById('add-detail-btn').addEventListener('click', async () => {
  const label = document.getElementById('new-detail-label').value.trim();
  const value = document.getElementById('new-detail-value').value.trim();
  const errEl = document.getElementById('detail-error');
  errEl.style.display = 'none';

  if (!label || !value) {
    errEl.textContent = 'Both label and value are required.';
    errEl.style.display = 'block';
    return;
  }

  try {
    const row = await api('POST', '/unit-details', { label, value });
    property.unit_details = [...(property.unit_details || []), row];
    renderUnitDetails();
    document.getElementById('new-detail-label').value = '';
    document.getElementById('new-detail-value').value = '';
  } catch (err) {
    errEl.textContent = err.message;
    errEl.style.display = 'block';
  }
});

// ── Listing Info ──────────────────────────────────────────────────────────────

function renderListingInfo() {
  const container = document.getElementById('listing-content');
  const ld = property.listing_data ? (() => { try { return JSON.parse(property.listing_data); } catch { return null; } })() : null;

  if (!ld) {
    container.innerHTML = '<p class="text-muted" style="font-size:0.82rem">No listing data yet.</p>';
    return;
  }

  // Highlight chips: ADU, Garage, Solar
  const chips = [];
  if (ld.adu != null)    chips.push(`<span class="highlight-chip ${ld.adu ? 'yes' : 'no'}">ADU: ${ld.adu ? 'Yes' : 'No'}</span>`);
  if (ld.garage != null) chips.push(`<span class="highlight-chip ${ld.garage ? 'yes' : 'no'}">Garage: ${ld.garage ? 'Yes' : 'No'}</span>`);
  if (ld.solar != null)  chips.push(`<span class="highlight-chip ${ld.solar ? 'warn' : 'no'}">Solar: ${ld.solar ? 'Yes' : 'No'}</span>`);
  if (ld.days_on_market != null) chips.push(`<span class="highlight-chip">${ld.days_on_market} days on market</span>`);
  if (ld.price_per_sqft) chips.push(`<span class="highlight-chip">$${ld.price_per_sqft}/sqft</span>`);

  const highlightsHtml = chips.length
    ? `<div class="listing-highlights">${chips.join('')}</div>`
    : '';

  const FIELD_LABELS = {
    address:       'Address',
    price:         'Price',
    beds:          'Beds',
    baths:         'Baths',
    sqft:          'Sq Ft',
    lot_sqft:      'Lot Sq Ft',
    year_built:    'Year Built',
    property_type: 'Type',
    hoa_monthly:   'HOA/mo',
    listing_agent: 'Agent',
    school_district: 'School District',
    walk_score:    'Walk Score',
    adu_details:   'ADU Details',
    garage_details:'Garage',
    solar_details: 'Solar Details',
    source_url:    'Source',
  };

  const rows = Object.entries(FIELD_LABELS)
    .filter(([k]) => ld[k] != null && ld[k] !== '')
    .map(([k, label]) => {
      let val = ld[k];
      if (k === 'price') val = fmtMoney(val);
      else if (k === 'hoa_monthly') val = val === 0 ? 'None' : `${fmtMoney(val)}/mo`;
      else if (k === 'source_url') val = `<a href="${escHtml(val)}" target="_blank" rel="noopener">${escHtml(val)}</a>`;
      else val = escHtml(String(val));
      return `<span class="kv-k">${label}</span><span>${val}</span>`;
    }).join('');

  const featureHtml = ld.features?.length
    ? `<div class="listing-features">${ld.features.map(f => `<span class="feature-tag">${escHtml(f)}</span>`).join('')}</div>`
    : '';

  const descHtml = ld.description
    ? `<div class="listing-description">${escHtml(ld.description)}</div>`
    : '';

  container.innerHTML = `
    ${highlightsHtml}
    <div class="listing-kv">${rows}</div>
    ${featureHtml}
    ${descHtml}
  `;
}

// ── Listing fetch — address button ────────────────────────────────────────────

document.getElementById('fetch-address-btn').addEventListener('click', async () => {
  const btn = document.getElementById('fetch-address-btn');
  const status = document.getElementById('fetch-inline-status');
  btn.disabled = true;
  btn.textContent = 'Searching…';
  status.textContent = 'Searching for listing…';
  status.style.display = 'block';

  try {
    const data = await api('POST', '/fetch-listing', { address: property.address });
    property.listing_data = JSON.stringify(data);
    if (data.price) {
      property.list_price = data.price;
      document.getElementById('list-price-input').value = data.price;
      updatePriceDiff();
    }
    if (data.photo_url) {
      document.getElementById('prop-photo').src = data.photo_url;
      document.getElementById('prop-photo-wrap').style.display = '';
    }
    // Update subtext
    const parts = [];
    if (data.price) parts.push(fmtMoney(data.price));
    if (data.beds)  parts.push(`${data.beds}bd`);
    if (data.baths) parts.push(`${data.baths}ba`);
    if (data.sqft)  parts.push(`${Number(data.sqft).toLocaleString()} sqft`);
    document.getElementById('prop-subtext').textContent = parts.join(' · ');

    renderListingInfo();
    status.style.display = 'none';
  } catch (err) {
    status.textContent = `Error: ${err.message}`;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Search listing';
  }
});

// ── Listing fetch — URL modal ─────────────────────────────────────────────────

document.getElementById('fetch-url-btn').addEventListener('click', () => {
  document.getElementById('fetch-modal').classList.add('open');
  document.getElementById('listing-url-input').focus();
  document.getElementById('listing-preview').style.display = 'none';
  document.getElementById('fetch-save-btn').style.display = 'none';
  document.getElementById('fetch-go-btn').style.display = '';
  document.getElementById('fetch-error').style.display = 'none';
  fetchedListingData = null;
});

document.getElementById('fetch-cancel-btn').addEventListener('click', () => {
  document.getElementById('fetch-modal').classList.remove('open');
  document.getElementById('listing-url-input').value = '';
});

document.getElementById('fetch-modal').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) document.getElementById('fetch-cancel-btn').click();
});

document.getElementById('fetch-go-btn').addEventListener('click', async () => {
  const url = document.getElementById('listing-url-input').value.trim();
  const errEl = document.getElementById('fetch-error');
  errEl.style.display = 'none';
  if (!url) return;

  const btn = document.getElementById('fetch-go-btn');
  btn.disabled = true;
  btn.textContent = 'Searching…';

  try {
    const data = await api('POST', '/fetch-listing', { url });
    fetchedListingData = data;

    const preview = document.getElementById('listing-preview');
    preview.innerHTML = `<pre style="white-space:pre-wrap;word-break:break-all;font-size:0.72rem">${escHtml(JSON.stringify(data, null, 2))}</pre>`;
    preview.style.display = 'block';
    document.getElementById('fetch-save-btn').style.display = '';
    btn.style.display = 'none';
  } catch (err) {
    errEl.textContent = err.message;
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Search';
  }
});

document.getElementById('fetch-save-btn').addEventListener('click', () => {
  if (!fetchedListingData) return;
  property.listing_data = JSON.stringify(fetchedListingData);
  if (fetchedListingData.price) {
    property.list_price = fetchedListingData.price;
    document.getElementById('list-price-input').value = fetchedListingData.price;
    updatePriceDiff();
  }
  if (fetchedListingData.photo_url) {
    document.getElementById('prop-photo').src = fetchedListingData.photo_url;
    document.getElementById('prop-photo-wrap').style.display = '';
  }
  renderListingInfo();
  document.getElementById('fetch-modal').classList.remove('open');
  document.getElementById('listing-url-input').value = '';
  fetchedListingData = null;
});

// ── Buyer Checklist ───────────────────────────────────────────────────────────

document.getElementById('generate-checklist-btn').addEventListener('click', generateChecklist);

async function generateChecklist() {
  const container = document.getElementById('checklist-content');
  container.innerHTML = '<div class="loading">Generating checklist with Claude…</div>';

  try {
    const items = await api('POST', '/checklist');
    renderChecklist(items);
  } catch (err) {
    container.innerHTML = `
      <div class="error-msg">${err.message}</div>
      <button class="btn btn-ghost btn-sm" style="margin-top:10px" onclick="generateChecklist()">Retry</button>`;
  }
}

function renderChecklist(items) {
  const container = document.getElementById('checklist-content');

  const groups = {};
  items.forEach(item => {
    const cat = item.category || 'General';
    if (!groups[cat]) groups[cat] = [];
    groups[cat].push(item.question);
  });

  const html = Object.entries(groups).map(([cat, questions]) => {
    const qs = questions.map(q => {
      const key = `casa_check_${PROP_ID}_${hashStr(q)}`;
      const checked = localStorage.getItem(key) === '1';
      const id = `chk_${hashStr(q)}`;
      return `
        <div class="checklist-item${checked ? ' checked' : ''}" data-key="${key}">
          <input type="checkbox" id="${id}" ${checked ? 'checked' : ''}>
          <label for="${id}">${escHtml(q)}</label>
        </div>`;
    }).join('');
    return `<div class="checklist-group">
      <div class="checklist-group-title">${escHtml(cat)}</div>
      ${qs}
    </div>`;
  }).join('');

  container.innerHTML = `
    ${html}
    <button class="btn btn-ghost btn-sm" onclick="generateChecklist()" style="margin-top:8px">Regenerate</button>
  `;

  container.querySelectorAll('.checklist-item').forEach(row => {
    const cb = row.querySelector('input[type="checkbox"]');
    cb.addEventListener('change', () => {
      localStorage.setItem(row.dataset.key, cb.checked ? '1' : '0');
      row.classList.toggle('checked', cb.checked);
    });
  });
}

// ── Inspection ────────────────────────────────────────────────────────────────

function renderInspectionArea() {
  const container = document.getElementById('inspection-content');

  if (!property.inspections || property.inspections.length === 0) {
    renderUploadZone(container);
    return;
  }

  const latest = property.inspections[0];
  if (latest.has_analysis) {
    loadAndRenderInspection(latest.id, container);
  } else {
    renderUploadZone(container);
  }
}

function renderUploadZone(container) {
  container.innerHTML = `
    <div class="upload-zone" id="upload-zone">
      <p>Drop a PDF inspection report here</p>
      <p class="upload-hint">or click to browse</p>
    </div>
    <div id="upload-progress" style="display:none" class="upload-progress"></div>
  `;

  const zone = document.getElementById('upload-zone');
  const pdfInput = document.getElementById('pdf-input');

  zone.addEventListener('click', () => pdfInput.click());
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('drag-over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('drag-over');
    const file = e.dataTransfer.files[0];
    if (file) uploadInspection(file, container);
  });

  pdfInput.addEventListener('change', () => {
    if (pdfInput.files[0]) uploadInspection(pdfInput.files[0], container);
    pdfInput.value = '';
  });
}

async function uploadInspection(file, container) {
  const progress = document.getElementById('upload-progress');
  const zone = document.getElementById('upload-zone');
  zone.style.display = 'none';
  progress.style.display = 'block';
  progress.textContent = 'Analyzing with Claude… (this may take 30–60 seconds)';

  const fd = new FormData();
  fd.append('pdf', file);

  try {
    const res = await fetch(`/api/properties/${PROP_ID}/inspection`, { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    property.inspection_done = 1;
    property.inspections = [{ id: data.id, original_name: data.original_name, created_at: data.created_at, has_analysis: 1 }];
    renderInspectionResults(container, data.analysis, data.original_name);
  } catch (err) {
    zone.style.display = '';
    progress.style.display = 'none';
    container.insertAdjacentHTML('beforeend', `<div class="error-msg" style="margin-top:10px">${err.message}</div>`);
  }
}

async function loadAndRenderInspection(inspectionId, container) {
  container.innerHTML = '<div class="loading">Loading inspection…</div>';
  try {
    const data = await api('GET', `/inspection/${inspectionId}`);
    renderInspectionResults(container, data.analysis, data.original_name);
  } catch (err) {
    container.innerHTML = `<div class="error-msg">${err.message}</div>`;
  }
}

function renderInspectionResults(container, analysis, filename) {
  if (!analysis) {
    container.innerHTML = '<p class="text-muted" style="font-size:0.82rem">Analysis not available.</p>';
    return;
  }

  const { summary, issues, property_address, inspection_date } = analysis;
  let showAll = false;
  const SHOW_LIMIT = 10;

  function buildHtml() {
    const filtered = filterIssues(issues, activeFilter);
    const visible = showAll ? filtered : filtered.slice(0, SHOW_LIMIT);
    const hasMore = filtered.length > SHOW_LIMIT;

    const rows = visible.map((issue, i) => `
      <tr>
        <td class="text-muted">${i + 1}</td>
        <td><span class="issue-category-badge cat-${issue.category}">${issue.category}</span></td>
        <td>${escHtml(issue.description)}</td>
        <td class="text-muted">${escHtml(issue.location || '—')}</td>
        <td class="sev-${issue.severity}">${issue.severity}</td>
        <td style="font-size:0.78rem">${escHtml(issue.recommendation || '—')}</td>
      </tr>`).join('');

    return `
      <div class="inspection-results">
        ${property_address ? `<p style="font-size:0.82rem;color:var(--muted);margin-bottom:8px">${escHtml(property_address)}${inspection_date ? ` · ${escHtml(inspection_date)}` : ''}</p>` : ''}
        <div class="totals-bar">
          <div class="totals-item"><span class="t-label">Total</span><span class="t-value t-total">${summary.total_issues}</span></div>
          <div class="totals-item"><span class="t-label">Safety</span><span class="t-value t-safety">${summary.safety_issues}</span></div>
          <div class="totals-item"><span class="t-label">Structural</span><span class="t-value t-structural">${summary.structural_issues}</span></div>
          <div class="totals-item"><span class="t-label">Maintenance</span><span class="t-value t-maintenance">${summary.maintenance_issues}</span></div>
          <div class="totals-item"><span class="t-label">VA</span><span class="t-value t-va">${summary.va_issues}</span></div>
        </div>
        <div class="filter-bar" id="inspection-filters">
          <button class="filter-btn${activeFilter==='all'?' active':''}" data-filter="all">All</button>
          <button class="filter-btn${activeFilter==='va'?' active':''}" data-filter="va">VA Only</button>
          <button class="filter-btn${activeFilter==='safety'?' active':''}" data-filter="safety">Safety</button>
          <button class="filter-btn${activeFilter==='structural'?' active':''}" data-filter="structural">Structural</button>
          <button class="filter-btn${activeFilter==='maintenance'?' active':''}" data-filter="maintenance">Maintenance</button>
        </div>
        <div class="issues-table-wrap">
          <table class="data-table">
            <thead><tr><th>#</th><th>Category</th><th>Description</th><th>Location</th><th>Severity</th><th>Recommendation</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        ${!showAll && hasMore
          ? `<button class="btn btn-ghost btn-sm show-more-btn" id="show-more-btn">Show all ${filtered.length} issues</button>`
          : (hasMore ? `<button class="btn btn-ghost btn-sm show-more-btn" id="show-more-btn">Show fewer</button>` : '')}
        <div class="disclaimer">
          This analysis is AI-generated. Always consult a licensed home inspector and review the original report.
        </div>
        <div style="margin-top:14px">
          <button class="btn btn-ghost btn-sm" id="replace-inspection-btn">Replace inspection</button>
        </div>
      </div>`;
  }

  function attach() {
    document.querySelectorAll('#inspection-filters .filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        activeFilter = btn.dataset.filter;
        container.innerHTML = buildHtml();
        attach();
      });
    });

    const showMoreBtn = document.getElementById('show-more-btn');
    if (showMoreBtn) {
      showMoreBtn.addEventListener('click', () => {
        showAll = !showAll;
        container.innerHTML = buildHtml();
        attach();
      });
    }

    const replaceBtn = document.getElementById('replace-inspection-btn');
    if (replaceBtn) {
      replaceBtn.addEventListener('click', async () => {
        if (!confirm('Delete this inspection and upload a new one?')) return;
        try {
          const inspectionId = property.inspections[0].id;
          await api('DELETE', `/inspection/${inspectionId}`);
          property.inspection_done = 0;
          property.inspections = [];
          activeFilter = 'all';
          renderUploadZone(container);
        } catch (err) {
          alert('Failed to delete inspection: ' + err.message);
        }
      });
    }
  }

  container.innerHTML = buildHtml();
  attach();
}

function filterIssues(issues, filter) {
  if (filter === 'all') return issues;
  if (filter === 'va') return issues.filter(i => i.va_relevant);
  const cat = filter.charAt(0).toUpperCase() + filter.slice(1);
  return issues.filter(i => i.category === cat);
}

// ── Init ──────────────────────────────────────────────────────────────────────

loadProperty();
