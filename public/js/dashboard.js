'use strict';

// ── State ─────────────────────────────────────────────────────────────────────

let allProperties = [];
let sortCol = 'priority';
let sortDir = 'asc';
let sortableInstance = null;

// ── Formatters ────────────────────────────────────────────────────────────────

function fmtMoney(n) {
  if (n == null) return '—';
  return '$' + Number(n).toLocaleString();
}

function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function badgeHtml(status) {
  const cls = 'badge badge-' + (status || 'New').replace(/\s+/g, '');
  return `<span class="${cls}">${status || 'New'}</span>`;
}

function fmtDom(listing_data) {
  if (!listing_data) return '<span class="text-muted">—</span>';
  try {
    const ld = JSON.parse(listing_data);
    const dom = ld.days_on_market;
    if (dom == null) return '<span class="text-muted">—</span>';
    const cls = dom > 60 ? 'dom-long' : dom > 30 ? 'dom-stale' : 'dom-value';
    return `<span class="${cls}">${dom}d</span>`;
  } catch {
    return '<span class="text-muted">—</span>';
  }
}

// ── Load & render ─────────────────────────────────────────────────────────────

async function loadProperties() {
  try {
    const res = await fetch(`/api/properties?sort=${sortCol}&dir=${sortDir}`);
    allProperties = await res.json();
    renderTable(allProperties);
    renderMap(allProperties);
  } catch (err) {
    document.getElementById('table-container').innerHTML =
      `<div class="error-msg">Failed to load properties: ${err.message}</div>`;
  }
}

function renderMap(properties) {
  Object.keys(_markers).forEach(id => removeMarker(id));
  properties.forEach(p => addMarker(p));
  if (properties.length > 0) fitMarkers();
}

function renderTable(properties) {
  const container = document.getElementById('table-container');

  if (properties.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <p>No properties yet.</p>
        <button class="btn" onclick="openAddModal()">Add your first property</button>
      </div>`;
    return;
  }

  const thead = `
    <thead>
      <tr>
        <th style="width:28px"></th>
        <th class="sortable-th" data-col="priority">Address ${sortIcon('priority')}</th>
        <th class="sortable-th" data-col="price">List Price ${sortIcon('price')}</th>
        <th>Our Price</th>
        <th class="sortable-th" data-col="status">Status ${sortIcon('status')}</th>
        <th>DOM</th>
        <th>Inspection</th>
        <th class="sortable-th" data-col="created">Added ${sortIcon('created')}</th>
      </tr>
    </thead>`;

  const rows = properties.map(p => `
    <tr data-id="${p.id}">
      <td><span class="drag-handle" title="Drag to reorder">⠿</span></td>
      <td><a href="/property/${p.id}">${p.address}</a></td>
      <td>${fmtMoney(p.list_price)}</td>
      <td>${fmtMoney(p.our_price)}</td>
      <td>${badgeHtml(p.status)}</td>
      <td>${fmtDom(p.listing_data)}</td>
      <td>${p.inspection_done
        ? '<span class="inspection-yes">Yes</span>'
        : '<span class="inspection-no">—</span>'}</td>
      <td class="text-muted">${fmtDate(p.created_at)}</td>
    </tr>`).join('');

  container.innerHTML = `<table class="data-table" id="props-table">${thead}<tbody id="props-tbody">${rows}</tbody></table>`;

  // Sort click handlers
  container.querySelectorAll('.sortable-th').forEach(th => {
    th.addEventListener('click', () => {
      const col = th.dataset.col;
      if (sortCol === col) {
        sortDir = sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        sortCol = col;
        sortDir = col === 'priority' ? 'asc' : 'asc';
      }
      loadProperties();
    });
  });

  // Drag-to-reorder with SortableJS
  const tbody = document.getElementById('props-tbody');
  if (sortableInstance) sortableInstance.destroy();

  sortableInstance = Sortable.create(tbody, {
    animation: 150,
    handle: '.drag-handle',
    ghostClass: 'sortable-ghost',
    chosenClass: 'sortable-chosen',
    onEnd() {
      const rows = [...tbody.querySelectorAll('tr')];
      const updates = rows.map((r, i) => ({ id: parseInt(r.dataset.id), sort_order: i }));
      // Optimistically update local state
      allProperties = updates.map(u => allProperties.find(p => p.id === u.id)).filter(Boolean);
      // Persist to server
      fetch('/api/properties/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      }).catch(err => console.error('Reorder failed:', err));
    },
  });
}

function sortIcon(col) {
  if (sortCol !== col) return '<span class="sort-icon">⇅</span>';
  return `<span class="sort-icon active">${sortDir === 'asc' ? '↑' : '↓'}</span>`;
}

// ── Add Property Modal ────────────────────────────────────────────────────────

function openAddModal() {
  document.getElementById('add-modal').classList.add('open');
  document.getElementById('ap-address').focus();
}

function closeAddModal() {
  document.getElementById('add-modal').classList.remove('open');
  document.getElementById('add-property-form').reset();
  document.getElementById('add-error').style.display = 'none';
}

document.getElementById('add-property-btn').addEventListener('click', openAddModal);
document.getElementById('add-property-btn2').addEventListener('click', openAddModal);
document.getElementById('add-cancel-btn').addEventListener('click', closeAddModal);

document.getElementById('add-modal').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeAddModal();
});

document.getElementById('add-property-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('add-submit-btn');
  const errEl = document.getElementById('add-error');
  errEl.style.display = 'none';

  const address   = document.getElementById('ap-address').value.trim();
  const list_price = document.getElementById('ap-list-price').value;
  const our_price  = document.getElementById('ap-our-price').value;
  const status     = document.getElementById('ap-status').value;

  btn.disabled = true;
  btn.textContent = 'Adding…';

  try {
    const res = await fetch('/api/properties', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address, list_price: list_price || null, our_price: our_price || null, status }),
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to add property');

    allProperties.push(data);
    renderTable(allProperties);
    addMarker(data);
    closeAddModal();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Add Property';
  }
});

// ── Init ──────────────────────────────────────────────────────────────────────

fetch('/api/me')
  .then(r => r.json())
  .then(d => { document.getElementById('topbar-user').textContent = d.username; })
  .catch(() => {});

initMap();
loadProperties();
