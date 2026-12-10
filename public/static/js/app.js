let currentUser = null;
let allIncidents = [];

const ROLE_LABELS = {
  CSU_NSRC_ADMIN: "CSU NSRC Admin",
  CDRRMO_PERSONNEL: "Butuan CDRRMO",
  BARANGAY_OFFICIAL: "Brgy. Ampayon DRRM"
};

document.addEventListener("DOMContentLoaded", () => {
  checkSession();
  setupEventListeners();
  setupItemModalOptions();
  setupAmpayonHazardMap();
});

function setupItemModalOptions() {
  const categorySelect = document.getElementById("itemCategorySelect");
  const itemNameInput = document.getElementById("itemNameInput");
  const itemNameOptions = document.getElementById("itemNameOptions");
  const itemUnitSelect = document.getElementById("itemUnitSelect");
  if (!categorySelect || !itemNameInput || !itemNameOptions || !itemUnitSelect) return;

  const CATALOG = {
    "Food Supply": [
      { name: "Ready-to-Eat Food Packs", unit: "Packs" },
      { name: "Canned Goods Assortment (Sardines / Corned Beef)", unit: "Boxes" },
      { name: "Instant Noodles / Cup Noodles", unit: "Boxes" },
      { name: "Rice (25kg / 50kg Sack)", unit: "Sacks" },
      { name: "High-Energy Biscuits / Crackers", unit: "Packs" }
    ],
    "Water & Hydration": [
      { name: "Bottled Drinking Water (6L)", unit: "Gallons" },
      { name: "Bottled Drinking Water (500mL)", unit: "Bottles" },
      { name: "Oral Rehydration Salts (ORS)", unit: "Boxes" },
      { name: "Water Purification Tablets", unit: "Boxes" }
    ],
    "Hygiene": [
      { name: "Hygiene & Sanitation Kits", unit: "Kits" },
      { name: "Bath & Laundry Soap Bars", unit: "Packs" },
      { name: "Sanitary Napkins / Feminine Care Packs", unit: "Packs" },
      { name: "Toothbrush & Toothpaste Sets", unit: "Sets" },
      { name: "Alcohol / Hand Sanitizer (500mL)", unit: "Bottles" }
    ],
    "Medical": [
      { name: "Basic First Aid Kits", unit: "Kits" },
      { name: "Paracetamol / Fever & Pain Relief", unit: "Boxes" },
      { name: "Antiseptic & Wound Dressing Supplies", unit: "Kits" },
      { name: "Surgical Face Masks", unit: "Boxes" },
      { name: "Doxycycline / Flood-Exposure Prophylaxis", unit: "Boxes" }
    ],
    "Shelter & Bedding": [
      { name: "Sleeping Mats & Blankets", unit: "Sets" },
      { name: "Modular Evacuation Tents", unit: "Sets" },
      { name: "Emergency Raincoats / Ponchos", unit: "Pieces" },
      { name: "Flashlights / Rechargeable Emergency Lamps", unit: "Pieces" },
      { name: "Tarpaulin / Heavy-Duty Plastic Sheeting", unit: "Pieces" }
    ]
  };

  function populateSuggestions(selectedCategory) {
    itemNameOptions.innerHTML = "";
    const list = selectedCategory && CATALOG[selectedCategory]
      ? CATALOG[selectedCategory]
      : Object.values(CATALOG).flat();

    list.forEach((entry) => {
      const opt = document.createElement("option");
      opt.value = entry.name;
      itemNameOptions.appendChild(opt);
    });
  }

  categorySelect.addEventListener("change", () => {
    populateSuggestions(categorySelect.value);
  });

  itemNameInput.addEventListener("input", () => {
    const val = itemNameInput.value.trim().toLowerCase();
    for (const [cat, items] of Object.entries(CATALOG)) {
      const match = items.find((i) => i.name.toLowerCase() === val);
      if (match) {
        categorySelect.value = cat;
        itemUnitSelect.value = match.unit;
        populateSuggestions(cat);
        break;
      }
    }
  });

  window.prepareItemModal = function () {
    document.getElementById("itemForm").reset();
    populateSuggestions("");
  };

  populateSuggestions("");
}

function setupEventListeners() {
  document.querySelectorAll(".quick-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.getElementById("username").value = btn.dataset.user;
      document.getElementById("password").value = btn.dataset.pass;
      document.getElementById("loginForm").dispatchEvent(new Event("submit"));
    });
  });

  document.getElementById("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("loginError");
    errEl.textContent = "";

    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: document.getElementById("username").value,
        password: document.getElementById("password").value
      })
    });

    const data = await res.json();
    if (!res.ok) {
      errEl.textContent = data.error || "Login failed.";
      return;
    }
    checkSession();
  });

  document.getElementById("logoutBtn").addEventListener("click", async () => {
    await fetch("/api/logout", { method: "POST" });
    currentUser = null;
    document.getElementById("appView").classList.add("hidden");
    document.getElementById("loginView").classList.remove("hidden");
  });

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(btn.dataset.tab).classList.add("active");
      if (btn.dataset.tab === "mapTab" && window.renderAmpayonRadarMap) {
        window.renderAmpayonRadarMap();
      }
    });
  });

  ["filterIncident", "filterLocation", "filterStatus"].forEach((id) => {
    document.getElementById(id).addEventListener("change", loadNeeds);
  });

  document.getElementById("openNeedModalBtn").addEventListener("click", () => openModal("modalNeed"));
  document.getElementById("openItemModalBtn").addEventListener("click", () => openModal("modalItem"));
  document.getElementById("openIncidentModalBtn").addEventListener("click", () => openModal("modalIncident"));

  document.getElementById("needForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const payload = Object.fromEntries(formData.entries());

    const res = await fetch("/api/needs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      e.target.reset();
      closeModal("modalNeed");
      await loadIncidents();
      await loadNeeds();
    }
  });

  document.getElementById("itemForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const payload = Object.fromEntries(formData.entries());

    const res = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      e.target.reset();
      closeModal("modalItem");
      loadInventory();
    }
  });

  document.getElementById("adjustForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const itemId = document.getElementById("adjustItemId").value;
    const actionType = document.getElementById("adjustActionType").value;
    const amount = document.getElementById("adjustAmount").value;
    const remarks = document.getElementById("adjustRemarks").value;

    const res = await fetch(`/api/inventory/${itemId}/adjust`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action_type: actionType, amount, remarks })
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "Unable to update stock.");
      return;
    }
    e.target.reset();
    closeModal("modalAdjust");
    loadInventory();
  });

  document.getElementById("incidentForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const payload = Object.fromEntries(formData.entries());

    if (!payload.latitude || !payload.longitude) {
      payload.latitude = "8.9562";
      payload.longitude = "125.5982";
    }

    const res = await fetch("/api/incidents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      const created = await res.json();
      e.target.reset();
      closeModal("modalIncident");
      await loadIncidents();
      if (window.renderAmpayonRadarMap) {
        window.renderAmpayonRadarMap(`pin-inc-${created.incident_id}`);
      }
    }
  });
}

async function checkSession() {
  const res = await fetch("/api/session");
  const data = await res.json();
  if (!data.authenticated) return;

  currentUser = data;
  document.getElementById("loginView").classList.add("hidden");
  document.getElementById("appView").classList.remove("hidden");

  document.getElementById("currentUserName").textContent = data.full_name;
  document.getElementById("currentUserRole").textContent = ROLE_LABELS[data.role] || data.role;

  const isAdmin = data.role === "CSU_NSRC_ADMIN";
  document.querySelectorAll(".admin-only").forEach((el) => {
    el.classList.toggle("hidden", !isAdmin);
  });

  await loadIncidents();
  await loadNeeds();
  await loadInventory();
}

async function loadIncidents() {
  const res = await fetch("/api/incidents");
  allIncidents = await res.json();

  const filterSelect = document.getElementById("filterIncident");
  const modalSelect = document.getElementById("needIncidentSelect");
  const currentFilter = filterSelect.value || "ALL";

  filterSelect.innerHTML = `<option value="ALL">All Calamities / Incidents</option>`;
  modalSelect.innerHTML = "";

  allIncidents.forEach((inc) => {
    const label = `${inc.title} (${inc.status})`;
    filterSelect.innerHTML += `<option value="${inc.incident_id}">${escapeHtml(label)}</option>`;
    modalSelect.innerHTML += `<option value="${inc.incident_id}">${escapeHtml(label)}</option>`;
  });
  filterSelect.value = currentFilter;

  const isAdmin = currentUser?.role === "CSU_NSRC_ADMIN";
  const grid = document.getElementById("incidentsGrid");
  grid.innerHTML = allIncidents
    .map(
      (inc) => `
    <div class="incident-card">
      <div>
        <div class="panel-header" style="margin-bottom:0.35rem;">
          <span class="badge ${inc.status === "Active" ? "badge-critical" : "badge-fulfilled"}">${inc.status}</span>
          <span class="text-sm text-muted">${escapeHtml(inc.hazard_type)}</span>
        </div>
        <h3>${escapeHtml(inc.title)}</h3>
        <p class="text-sm text-muted">${escapeHtml(inc.incident_date || "Date not specified")}</p>
        ${inc.location ? `<div class="inc-loc-tag">Location: ${escapeHtml(inc.location)}</div>` : ""}
      </div>
      <div class="incident-stats">
        <span class="badge badge-info">${inc.student_count || 0} Affected Students</span>
        <span class="badge badge-pending">${inc.pending_count || 0} Pending</span>
        <span class="badge badge-fulfilled">${inc.fulfilled_count || 0} Assisted</span>
      </div>
      <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
        <button class="btn btn-outline btn-sm" onclick="focusIncidentOnMap(${inc.incident_id})">View on Map</button>
        ${
          isAdmin
            ? `<button class="btn btn-outline btn-sm" onclick="toggleIncident(${inc.incident_id}, '${
                inc.status === "Active" ? "Closed" : "Active"
              }')">Mark as ${inc.status === "Active" ? "Closed" : "Active"}</button>`
            : ""
        }
      </div>
    </div>
  `
    )
    .join("");

  if (window.renderAmpayonRadarMap) {
    window.renderAmpayonRadarMap();
  }
}

window.focusIncidentOnMap = function (incidentId) {
  const mapTabBtn = document.querySelector('.tab-btn[data-tab="mapTab"]');
  if (mapTabBtn) mapTabBtn.click();
  if (window.renderAmpayonRadarMap) {
    window.renderAmpayonRadarMap(`pin-inc-${incidentId}`);
  }
};

async function toggleIncident(id, newStatus) {
  await fetch(`/api/incidents/${id}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: newStatus })
  });
  loadIncidents();
}

async function loadNeeds() {
  const inc = document.getElementById("filterIncident").value || "ALL";
  const loc = document.getElementById("filterLocation").value || "ALL";
  const stat = document.getElementById("filterStatus").value || "ALL";

  const params = new URLSearchParams({ incident_id: inc, location_type: loc, status: stat });
  const res = await fetch(`/api/needs?${params.toString()}`);
  const needs = await res.json();

  document.getElementById("kpiTotal").textContent = needs.length;
  document.getElementById("kpiPending").textContent = needs.filter((n) => n.status === "Pending").length;
  document.getElementById("kpiProgress").textContent = needs.filter((n) => n.status === "In Progress").length;
  document.getElementById("kpiFulfilled").textContent = needs.filter((n) => n.status === "Fulfilled").length;

  const isAdmin = currentUser?.role === "CSU_NSRC_ADMIN";
  const tbody = document.getElementById("needsTableBody");

  if (!needs.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:2rem;" class="text-muted">No affected student records match the selected filters.</td></tr>`;
    return;
  }

  tbody.innerHTML = needs
    .map((n) => {
      const urgClass =
        n.urgency === "Critical" ? "badge-critical" : n.urgency === "High" ? "badge-high" : "badge-moderate";
      const statClass =
        n.status === "Fulfilled" ? "badge-fulfilled" : n.status === "In Progress" ? "badge-progress" : "badge-pending";

      return `
      <tr>
        <td>
          <strong>${escapeHtml(n.student_name)}</strong><br/>
          <span class="text-sm text-muted">${escapeHtml(n.student_id_number || "No ID")} · ${escapeHtml(n.college || "CSU")}</span><br/>
          <span class="text-sm text-muted">Tel: ${escapeHtml(n.contact_number || "N/A")}</span>
        </td>
        <td>
          <span class="badge badge-info">${escapeHtml(n.location_type)}</span><br/>
          <span class="text-sm">${escapeHtml(n.specific_location)}</span>
        </td>
        <td>
          <strong>${escapeHtml(n.incident_title)}</strong><br/>
          <span class="text-sm text-muted">${escapeHtml(n.hazard_type)}</span>
        </td>
        <td>
          <strong>${escapeHtml(n.need_category)}</strong><br/>
          <span class="text-sm">${escapeHtml(n.need_details)}</span>
        </td>
        <td><span class="badge ${urgClass}">${escapeHtml(n.urgency)}</span></td>
        <td>
          <span class="badge ${statClass}">${escapeHtml(n.status)}</span>
          ${n.fulfilled_by ? `<div class="text-sm text-muted" style="margin-top:0.25rem;">By: ${escapeHtml(n.fulfilled_by)}</div>` : ""}
        </td>
        <td>
          <div style="display:flex; flex-direction:column; gap:0.35rem;">
            ${
              n.status !== "In Progress" && n.status !== "Fulfilled"
                ? `<button class="btn btn-warning btn-sm" onclick="updateNeedStatus(${n.need_id}, 'In Progress')">Respond / Dispatch</button>`
                : ""
            }
            ${
              n.status !== "Fulfilled"
                ? `<button class="btn btn-success btn-sm" onclick="updateNeedStatus(${n.need_id}, 'Fulfilled')">Mark Assisted</button>`
                : ""
            }
            ${
              isAdmin
                ? `<button class="btn btn-danger btn-sm" onclick="deleteNeed(${n.need_id})">Delete</button>`
                : ""
            }
          </div>
        </td>
      </tr>
    `;
    })
    .join("");
}

async function updateNeedStatus(id, status) {
  await fetch(`/api/needs/${id}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status })
  });
  await loadIncidents();
  await loadNeeds();
}

async function deleteNeed(id) {
  if (!confirm("Remove this student record?")) return;
  await fetch(`/api/needs/${id}`, { method: "DELETE" });
  await loadIncidents();
  await loadNeeds();
}

async function loadInventory() {
  const res = await fetch("/api/inventory");
  const data = await res.json();
  const isAdmin = currentUser?.role === "CSU_NSRC_ADMIN";

  const tbody = document.getElementById("inventoryTableBody");
  tbody.innerHTML = data.items
    .map((item) => {
      const isLow = item.quantity <= item.reorder_level;
      return `
      <tr>
        <td><strong>${escapeHtml(item.item_name)}</strong></td>
        <td>${escapeHtml(item.category)}</td>
        <td><strong>${item.quantity}</strong> ${escapeHtml(item.unit)}</td>
        <td>${item.reorder_level} ${escapeHtml(item.unit)}</td>
        <td>
          <span class="badge ${isLow ? "badge-critical" : "badge-fulfilled"}">
            ${isLow ? "Low Stock" : "Sufficient"}
          </span>
        </td>
        ${
          isAdmin
            ? `<td>
                <button class="btn btn-outline btn-sm" onclick="openAdjustModal(${item.item_id}, '${escapeHtml(item.item_name)}', 'RESTOCK')">+ Restock</button>
                <button class="btn btn-primary btn-sm" onclick="openAdjustModal(${item.item_id}, '${escapeHtml(item.item_name)}', 'DISPATCH')">- Dispatch</button>
              </td>`
            : ""
        }
      </tr>
    `;
    })
    .join("");

  const logsBody = document.getElementById("inventoryLogsBody");
  logsBody.innerHTML = data.logs
    .map(
      (log) => `
    <tr>
      <td class="text-sm text-muted">${escapeHtml(log.logged_at)}</td>
      <td><strong>${escapeHtml(log.item_name)}</strong></td>
      <td><span class="badge ${log.action_type === "DISPATCH" ? "badge-high" : "badge-fulfilled"}">${escapeHtml(log.action_type)}</span></td>
      <td><strong>${log.quantity_change > 0 ? "+" + log.quantity_change : log.quantity_change}</strong> ${escapeHtml(log.unit)}</td>
      <td class="text-sm">${escapeHtml(log.remarks || "")}</td>
      <td class="text-sm">${escapeHtml(log.performed_by || "")}</td>
    </tr>
  `
    )
    .join("");
}

function openAdjustModal(itemId, itemName, actionType) {
  document.getElementById("adjustItemId").value = itemId;
  document.getElementById("adjustActionType").value = actionType;
  document.getElementById("adjustModalTitle").textContent =
    actionType === "DISPATCH" ? `Dispatch Relief: ${itemName}` : `Restock Supply: ${itemName}`;
  openModal("modalAdjust");
}

function openModal(id) {
  if (id === "modalItem" && window.prepareItemModal) window.prepareItemModal();
  document.getElementById(id).classList.remove("hidden");
  if (id === "modalIncident" && window.initIncidentLocationPicker) {
    window.initIncidentLocationPicker();
  }
}

function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
}

function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function setupAmpayonHazardMap() {
  const AMPAYON_CENTER = [8.9562, 125.5982];
  let map = null;
  let markersLayer = null;
  let activeFilter = "ALL";
  let selectedPinId = null;

  const OFF_CAMPUS_FALLBACK_COORDS = [
    [8.9558, 125.6002],
    [8.9596, 125.6018],
    [8.9522, 125.5956],
    [8.9612, 125.5995]
  ];

  const CAMPUS_PINS = [
    {
      id: "pin-csu-dorm",
      kind: "campus",
      badgeText: "Campus Zone",
      title: "CSU Main Campus Dormitories & Student Center",
      subtitle: "On-Campus Evacuation & Relief Staging · Km 7, Brgy. Ampayon",
      date: "CSU NSRC Command Post",
      coords: [8.9568, 125.5968],
      radiusMeters: 95,
      affectedCount: 0,
      colleges: "On-Campus Residents",
      notes: "Primary CSU NSRC staging point and on-campus student shelter."
    }
  ];

  function buildPins() {
    const pins = [...CAMPUS_PINS];

    (allIncidents || []).forEach((inc, idx) => {
      const hasExactCoords =
        inc.latitude != null &&
        inc.longitude != null &&
        !Number.isNaN(Number(inc.latitude)) &&
        !Number.isNaN(Number(inc.longitude));

      const exactCoords = hasExactCoords
        ? [Number(inc.latitude), Number(inc.longitude)]
        : OFF_CAMPUS_FALLBACK_COORDS[idx % OFF_CAMPUS_FALLBACK_COORDS.length];

      const isRecent = inc.status === "Active";

      pins.push({
        id: `pin-inc-${inc.incident_id}`,
        kind: isRecent ? "recent" : "past",
        badgeText: isRecent ? "Active" : "Past",
        title: inc.title,
        subtitle: inc.location || `${inc.hazard_type} · Brgy. Ampayon, Butuan City`,
        date: inc.incident_date || "Recorded Event",
        coords: exactCoords,
        radiusMeters: 90,
        affectedCount: inc.student_count || 0,
        colleges: "CSU NSRC Monitored",
        notes: `${inc.hazard_type} incident pinned at ${inc.location || "Brgy. Ampayon"}.`
      });
    });

    return pins;
  }

  function createRadarIcon(kind) {
    const cls = kind === "recent" ? "active" : kind === "past" ? "past" : "campus";
    return L.divIcon({
      className: "",
      html: `<div class="radar-beacon ${cls}"><span class="pulse-ring"></span><span class="core-dot"></span></div>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12]
    });
  }

  function ensureMap() {
    if (map || typeof L === "undefined") return;
    const container = document.getElementById("ampayonRadarMap");
    if (!container) return;

    map = L.map("ampayonRadarMap").setView(AMPAYON_CENTER, 15);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19
    }).addTo(map);
    markersLayer = L.layerGroup().addTo(map);
  }

  function renderPinsAndList() {
    const allPins = buildPins();
    const visiblePins =
      activeFilter === "ALL" ? allPins : allPins.filter((p) => p.kind === activeFilter);

    const badge = document.getElementById("mapPinCountBadge");
    if (badge) badge.textContent = `${visiblePins.length} Pin${visiblePins.length === 1 ? "" : "s"}`;

    const listEl = document.getElementById("mapIncidentList");
    if (listEl) {
      listEl.innerHTML = visiblePins
        .map((p) => {
          const badgeCls =
            p.kind === "recent" ? "badge-critical" : p.kind === "past" ? "badge-moderate" : "badge-info";
          return `
            <div class="map-pin-item ${selectedPinId === p.id ? "selected" : ""}" data-pin-id="${p.id}">
              <div class="map-pin-top">
                <strong>${escapeHtml(p.title)}</strong>
                <span class="badge ${badgeCls}">${escapeHtml(p.badgeText)}</span>
              </div>
              <div class="text-sm text-muted">${escapeHtml(p.subtitle)}</div>
              <div class="text-sm text-muted" style="margin-top:0.25rem;">${escapeHtml(p.date)}</div>
            </div>
          `;
        })
        .join("");

      listEl.querySelectorAll(".map-pin-item").forEach((el) => {
        el.addEventListener("click", () => {
          const pin = visiblePins.find((x) => x.id === el.dataset.pinId);
          if (!pin || !map) return;
          selectedPinId = pin.id;
          renderPinsAndList();
          map.flyTo(pin.coords, 17, { duration: 0.65 });
        });
      });
    }

    if (!map || !markersLayer) return;
    markersLayer.clearLayers();

    visiblePins.forEach((p) => {
      const ringColor = p.kind === "recent" ? "#dc2626" : p.kind === "past" ? "#2563eb" : "#114b2f";
      L.circle(p.coords, {
        radius: p.radiusMeters,
        color: ringColor,
        weight: 1.5,
        fillColor: ringColor,
        fillOpacity: 0.12
      }).addTo(markersLayer);

      const marker = L.marker(p.coords, { icon: createRadarIcon(p.kind) }).addTo(markersLayer);
      marker.bindPopup(`
        <div style="min-width:200px;">
          <strong>${escapeHtml(p.title)}</strong><br/>
          <span style="font-size:12px; color:#43544b;">${escapeHtml(p.subtitle)}</span><br/>
          <span style="font-size:11px; color:#687a70;">${escapeHtml(p.date)}</span>
          <p style="font-size:12px; margin-top:6px;">${escapeHtml(p.notes)}</p>
        </div>
      `);

      if (selectedPinId === p.id) {
        marker.openPopup();
      }
    });
  }

  document.querySelectorAll(".map-filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".map-filter-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeFilter = btn.dataset.mapFilter;
      renderPinsAndList();
    });
  });

  const resetBtn = document.getElementById("resetMapViewBtn");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      selectedPinId = null;
      renderPinsAndList();
      if (map) map.flyTo(AMPAYON_CENTER, 15, { duration: 0.6 });
    });
  }

  // --- Modal Location Picker Map ---
  let pickerMap = null;
  let pickerMarker = null;

  function setPickerCoords(lat, lng, labelText) {
    const latInput = document.getElementById("incLatitude");
    const lngInput = document.getElementById("incLongitude");
    const locInput = document.getElementById("incLocationInput");
    const display = document.getElementById("incCoordsDisplay");

    if (latInput) latInput.value = Number(lat).toFixed(6);
    if (lngInput) lngInput.value = Number(lng).toFixed(6);
    if (labelText && locInput) locInput.value = labelText;
    if (display) {
      display.textContent = `Pinned Coordinates: ${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`;
    }

    if (pickerMap) {
      if (!pickerMarker) {
        pickerMarker = L.marker([lat, lng], { draggable: true }).addTo(pickerMap);
        pickerMarker.on("dragend", (ev) => {
          const pos = ev.target.getLatLng();
          setPickerCoords(pos.lat, pos.lng);
        });
      } else {
        pickerMarker.setLatLng([lat, lng]);
      }
      pickerMap.setView([lat, lng], 16);
    }
  }

  window.initIncidentLocationPicker = function () {
    const latInput = document.getElementById("incLatitude");
    const lngInput = document.getElementById("incLongitude");
    const display = document.getElementById("incCoordsDisplay");
    if (latInput) latInput.value = "";
    if (lngInput) lngInput.value = "";
    if (display) display.textContent = "Click anywhere on the map or pick a sector to drop the exact pin.";

    if (typeof L === "undefined") return;
    if (!pickerMap) {
      pickerMap = L.map("incidentLocationPickerMap").setView(AMPAYON_CENTER, 15);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap",
        maxZoom: 19
      }).addTo(pickerMap);

      pickerMap.on("click", (e) => {
        setPickerCoords(e.latlng.lat, e.latlng.lng);
      });
    } else if (pickerMarker) {
      pickerMap.removeLayer(pickerMarker);
      pickerMarker = null;
      pickerMap.setView(AMPAYON_CENTER, 15);
    }

    setTimeout(() => pickerMap.invalidateSize(), 120);
  };

  document.querySelectorAll(".inc-preset-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      setPickerCoords(Number(chip.dataset.lat), Number(chip.dataset.lng), chip.dataset.loc);
    });
  });

  const geocodeBtn = document.getElementById("incGeocodeBtn");
  if (geocodeBtn) {
    geocodeBtn.addEventListener("click", async () => {
      const q = (document.getElementById("incLocationInput")?.value || "").trim();
      if (!q) return;
      geocodeBtn.disabled = true;
      geocodeBtn.textContent = "Locating...";
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q + ", Ampayon, Butuan City, Philippines")}`
        );
        const results = await res.json();
        if (results && results.length > 0) {
          setPickerCoords(Number(results[0].lat), Number(results[0].lon));
        } else {
          alert("Location not found automatically. Please click directly on the map below to drop the pin.");
        }
      } catch (_) {
        alert("Unable to look up address. Please click directly on the map below to drop the pin.");
      } finally {
        geocodeBtn.disabled = false;
        geocodeBtn.textContent = "Find on Map";
      }
    });
  }

  window.renderAmpayonRadarMap = function (focusPinId) {
    ensureMap();
    if (focusPinId) selectedPinId = focusPinId;
    renderPinsAndList();
    if (map) {
      setTimeout(() => {
        map.invalidateSize();
        if (focusPinId) {
          const target = buildPins().find((p) => p.id === focusPinId);
          if (target) map.flyTo(target.coords, 17, { duration: 0.7 });
        }
      }, 120);
    }
  };
}
