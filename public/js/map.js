'use strict';

// Status → hex color
const STATUS_COLORS = {
  'New':        '#2f847c',
  'Toured':     '#386d7f',
  'Offer Prep': '#405682',
  'Offer In':   '#493f85',
  'Escrow':     '#27ae60',
  'Hold':       '#512888',
  'Pending':    '#e67e22',
  'Passed':     '#52666c',
};

function statusColor(status) {
  return STATUS_COLORS[status] || '#8b7355';
}

// Create an SVG circle marker icon
function makeIcon(color) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="9" fill="${color}" fill-opacity="0.85" stroke="#0f0e0c" stroke-width="2"/>
  </svg>`;
  return L.divIcon({
    html: svg,
    className: '',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -14],
  });
}

function formatPriceShort(n) {
  if (!n) return '—';
  if (n >= 1000000) return `$${(n / 1000000).toFixed(1)}M`;
  return `$${Math.round(n / 1000)}k`;
}

function buildPopupHtml(p) {
  const price = formatPriceShort(p.list_price);
  const badgeClass = 'badge badge-' + (p.status || 'New').replace(/\s+/g, '');
  return `
    <div class="popup-address">${p.address}</div>
    <div class="popup-price">${price}</div>
    <span class="${badgeClass}">${p.status || 'New'}</span><br>
    <a class="popup-link" href="/property/${p.id}">View details →</a>
  `;
}

// Map instance + marker registry
let _map = null;
const _markers = {}; // id → L.Marker

function initMap() {
  _map = L.map('map', {
    center: [32.7157, -117.1611], // San Diego
    zoom: 11,
    zoomControl: true,
  });

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  }).addTo(_map);

  window.addEventListener('resize', () => _map.invalidateSize());
}

function addMarker(property) {
  if (!_map || !property.lat || !property.lng) return;
  if (_markers[property.id]) removeMarker(property.id);

  const marker = L.marker([property.lat, property.lng], {
    icon: makeIcon(statusColor(property.status)),
  });

  marker.bindPopup(buildPopupHtml(property), { maxWidth: 220 });
  marker.addTo(_map);
  _markers[property.id] = marker;
}

function removeMarker(id) {
  if (_markers[id]) {
    _map.removeLayer(_markers[id]);
    delete _markers[id];
  }
}

function updateMarker(property) {
  removeMarker(property.id);
  addMarker(property);
}

function fitMarkers() {
  const markerList = Object.values(_markers);
  if (markerList.length === 0) return;
  const group = L.featureGroup(markerList);
  _map.fitBounds(group.getBounds().pad(0.2));
}
