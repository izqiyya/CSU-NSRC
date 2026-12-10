let currentUser = null;
let activeIncidentId = null;
let allIncidents = [];
let currentAdminView = "summary";
let selectedCollegeCode = null;
let dashboardData = {
  college_stats: [],
  students: [],
  evacuation_centers: [],
  inventory: [],
  partners: [],
  transactions: []
};

function getHtmlSeedInventory() {
  const rows = document.querySelectorAll("#inventoryTableBody tr[data-default-item]");
  return Array.from(rows).map((tr) => {
    const qty = Number(tr.dataset.qty || 0);
    return {
      item_id: Number(tr.dataset.itemId),
      item_name: tr.dataset.itemName,
      category: tr.dataset.category,
      unit: tr.dataset.unit,
      reorder_threshold: Number(tr.dataset.threshold || 10),
      quantity_on_hand: qty,
      date_arrived: tr.dataset.arrived || null,
      expiration_date: tr.dataset.exp || null,
      total_received: qty,
      total_released: 0,
      last_received_at: null,
      last_released_at: null,
      _isHtmlSeed: true
    };
  });
}
const htmlSeedInventory = getHtmlSeedInventory();

function getHtmlSeedStudents() {
  const rows = document.querySelectorAll("#htmlSeedStudents tbody tr");
  return Array.from(rows).map((tr) => ({
    record_id: Number(tr.dataset.recordId),
    incident_title: tr.dataset.incidentTitle || "",
    submitted_at: tr.dataset.submittedAt || "",
    college_code: tr.dataset.collegeCode || "",
    student_id: tr.dataset.studentId || "",
    full_name: tr.dataset.fullName || "",
    program: tr.dataset.program || "",
    address: tr.dataset.address || "",
    boarding_house: tr.dataset.boardingHouse || "",
    contact_number: tr.dataset.contact || "",
    impact_type: tr.dataset.impact || "",
    current_status: tr.dataset.status || "Submitted",
    center_name: tr.dataset.shelter || "",
    assigned_center_id: tr.dataset.shelter ? 1 : null,
    relief_status: tr.dataset.reliefStatus || "None",
    relief_item: tr.dataset.reliefItem || "",
    relief_detail: tr.dataset.reliefDetail || "No relief requested",
    _isHtmlSeed: true
  }));
}
const htmlSeedStudents = getHtmlSeedStudents();

function parseUtcDate(isoStr) {
  if (!isoStr) return new Date(NaN);
  if (isoStr instanceof Date) return isoStr;
  let str = String(isoStr).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(str)) {
    str = str.replace(" ", "T");
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(str)) {
    str += "Z";
  }
  return new Date(str);
}

function toPhtYmd(isoStr) {
  if (!isoStr) return "";
  const d = parseUtcDate(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr).slice(0, 10);
  const pht = new Date(d.getTime() + 8 * 3600000);
  return pht.toISOString().slice(0, 10);
}

function formatPhtTimestamp(isoStr) {
  if (!isoStr) return "\u2014";
  const d = parseUtcDate(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleString("en-US", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  }) + " PHT";
}

function getHtmlSeedStudentsForIncident(incidentId) {
  const inc = allIncidents.find((i) => i.incident_id === incidentId);
  if (!inc) return [];
  const target = inc.title.trim().toLowerCase();
  return htmlSeedStudents.filter((s) => s.incident_title.trim().toLowerCase() === target);
}

function getAllUnifiedRecords() {
  const records = htmlSeedStudents.map((s) => {
    const matchedInc = allIncidents.find((i) => i.title.trim().toLowerCase() === s.incident_title.trim().toLowerCase());
    return {
      ...s,
      incident_id: matchedInc ? matchedInc.incident_id : 0,
      incident_title: matchedInc ? matchedInc.title : s.incident_title,
      submitted_ymd: toPhtYmd(s.submitted_at)
    };
  });

  const seenKeys = new Set(records.map((r) => `${r.incident_title.toLowerCase()}|${r.student_id.toUpperCase()}`));
  const activeInc = allIncidents.find((i) => i.incident_id === activeIncidentId);

  (dashboardData.students || []).forEach((s) => {
    const incTitle = activeInc ? activeInc.title : "Active Event";
    const key = `${incTitle.toLowerCase()}|${String(s.student_id).toUpperCase()}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    const createdIso = s.created_at || s.updated_at || new Date().toISOString();
    const relStatus = s.relief_status || (s.impact_type === "Needs Relief" ? "Requested" : "None");
    records.push({
      ...s,
      incident_id: activeIncidentId || 0,
      incident_title: incTitle,
      submitted_at: createdIso,
      submitted_ymd: toPhtYmd(createdIso),
      relief_status: relStatus,
      relief_item: s.relief_item || (relStatus !== "None" ? "Family Food Pack (Rice, Canned Goods, Noodles)" : ""),
      relief_detail: s.relief_detail || (relStatus !== "None" ? `${s.impact_type} (${relStatus})` : "No relief requested")
    });
  });

  return records.sort((a, b) => Date.parse(b.submitted_at || 0) - Date.parse(a.submitted_at || 0));
}

let pollTimer = null;


// --- Authentication ---
async function checkSession() {
  try {
    const res = await fetch("/api/session");
    const data = await res.json();
    if (data.authenticated) {
      currentUser = data.user;
      await showApp();
    } else {
      document.getElementById("loginForm").reset();
      document.getElementById("loginForm").classList.remove("hidden");
      document.getElementById("registerForm").classList.add("hidden");
      document.getElementById("loginScreen").classList.remove("hidden");
      document.getElementById("adminShell").classList.add("hidden");
      document.getElementById("collegeShell").classList.add("hidden");
    }
  } catch (err) {
    console.error("Session check error:", err);
  }
}


document.getElementById("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = document.getElementById("loginUsername").value;
  const account_username = document.getElementById("loginAccountUsername").value.trim();
  const password = document.getElementById("loginPassword").value;
  const errBox = document.getElementById("loginError");
  const okBox = document.getElementById("loginSuccess");
  errBox.classList.add("hidden");
  okBox.classList.add("hidden");

  try {
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, account_username, password })
    });
    const data = await res.json();
    if (!res.ok) {
      errBox.textContent = data.error || "Login failed.";
      errBox.classList.remove("hidden");
      return;
    }
    await checkSession();
  } catch (err) {
    errBox.textContent = "Unable to connect to the server. Make sure python app.py is running.";
    errBox.classList.remove("hidden");
  }
});


async function logout() {
  clearInterval(pollTimer);
  if (window.stopMessagePolling) window.stopMessagePolling();
  await fetch("/api/logout", { method: "POST" });
  currentUser = null;
  checkSession();
}


// --- Portal Routing ---
async function showApp() {
  document.getElementById("loginScreen").classList.add("hidden");
  const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";


  document.getElementById("adminShell").classList.toggle("hidden", !isAdmin);
  document.getElementById("collegeShell").classList.toggle("hidden", isAdmin);


  if (!isAdmin) {
    document.getElementById("colPortalTitle").textContent = `${currentUser.username} — ${currentUser.college_code}`;
    document.getElementById("colPortalSubtitle").textContent = currentUser.college_name;
  } else {
    switchAdminView("summary");
  }


  await loadIncidents();
  clearInterval(pollTimer);
  pollTimer = setInterval(refreshDashboard, 15000);
  if (window.initAccountUi) window.initAccountUi();
}


// --- Admin Left Sidebar View Switcher ---
function switchAdminView(viewName) {
  currentAdminView = viewName;
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });


  const isCollegeView = viewName.startsWith("college-");
  document.getElementById("adminView-summary").classList.toggle("hidden", viewName !== "summary");
  document.getElementById("adminView-hazard-map").classList.toggle("hidden", viewName !== "hazard-map");
  document.getElementById("adminView-college").classList.toggle("hidden", !isCollegeView);
  document.getElementById("adminView-evacuation").classList.toggle("hidden", viewName !== "evacuation");
  document.getElementById("adminView-donations").classList.toggle("hidden", viewName !== "donations");
  document.getElementById("adminView-relief").classList.toggle("hidden", viewName !== "relief");
  document.getElementById("adminView-incidents").classList.toggle("hidden", viewName !== "incidents");


  if (viewName === "hazard-map" && window.renderAmpayonRadarMap) {
    window.renderAmpayonRadarMap();
  }
  if (isCollegeView) {
    selectedCollegeCode = viewName.replace("college-", "");
    renderSpecificCollegeView();
  }
}


// --- Incidents Loader ---
async function loadIncidents() {
  const res = await fetch("/api/incidents");
  if (!res.ok) return;
  const rawIncidents = await res.json();
  allIncidents = rawIncidents.map((inc) => {
    const seedCount = htmlSeedStudents.filter(
      (s) => s.incident_title.trim().toLowerCase() === inc.title.trim().toLowerCase()
    ).length;
    return {
      ...inc,
      student_count: Number(inc.student_count || 0) + seedCount
    };
  });


  const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";
  const select = document.getElementById(isAdmin ? "adminIncidentSelect" : "colIncidentSelect");
  const badge = document.getElementById(isAdmin ? "adminIncidentBadge" : "colIncidentBadge");


  if (allIncidents.length === 0) {
    activeIncidentId = null;
    select.innerHTML = `<option value="">-- No Incident Recorded Yet --</option>`;
    badge.textContent = "No Event";
    badge.className = "badge badge-closed";
    await refreshDashboard();
    return;
  }


  select.innerHTML = allIncidents
    .map((inc) => `<option value="${inc.incident_id}">${inc.title} (${inc.hazard_type})</option>`)
    .join("");


  if (!activeIncidentId || !allIncidents.some((i) => i.incident_id === activeIncidentId)) {
    activeIncidentId = allIncidents[0].incident_id;
  }
  select.value = activeIncidentId;


  const chosen = allIncidents.find((i) => i.incident_id === activeIncidentId);
  if (chosen) {
    badge.textContent = chosen.status;
    badge.className = `badge ${chosen.status === "Active" ? "badge-active" : "badge-closed"}`;
  }


  select.onchange = async () => {
    activeIncidentId = Number(select.value);
    const inc = allIncidents.find((i) => i.incident_id === activeIncidentId);
    if (inc) {
      badge.textContent = inc.status;
      badge.className = `badge ${inc.status === "Active" ? "badge-active" : "badge-closed"}`;
    }
    await refreshDashboard();
  };


  await refreshDashboard();
}


async function selectIncidentFromTable(incidentId) {
  activeIncidentId = incidentId;
  await loadIncidents();
  switchAdminView("summary");
}


async function closeIncidentById(incidentId) {
  if (!confirm("Mark this incident as Closed?")) return;
  const res = await fetch(`/api/incidents/${incidentId}/close`, { method: "PATCH" });
  if (res.ok) {
    await loadIncidents();
  }
}


// --- Refresh Dashboard Data ---
async function refreshDashboard() {
  const res = await fetch(`/api/dashboard/${activeIncidentId || 0}`);
  if (!res.ok) return;
  dashboardData = await res.json();

  // Merge HTML-seeded inventory items
  const dbItems = dashboardData.inventory || [];
  const dbAllNames = new Set(dbItems.map((i) => i.item_name.trim().toLowerCase()));
  const extraHtmlItems = htmlSeedInventory.filter(
    (i) => !dbAllNames.has(i.item_name.trim().toLowerCase())
  );
  dashboardData.inventory = [...extraHtmlItems, ...dbItems];

  // Merge HTML-seeded student records for the selected incident
  const dbStudents = dashboardData.students || [];
  const dbStudentIds = new Set(dbStudents.map((s) => String(s.student_id).toUpperCase()));
  let seedForEvent = getHtmlSeedStudentsForIncident(activeIncidentId);
  if (currentUser && currentUser.role !== "CSU_NSRC_ADMIN" && currentUser.college_code) {
    seedForEvent = seedForEvent.filter((s) => s.college_code === currentUser.college_code);
  }
  const extraSeedStudents = seedForEvent.filter((s) => !dbStudentIds.has(String(s.student_id).toUpperCase()));
  dashboardData.students = [...dbStudents, ...extraSeedStudents];

  // Recompute per-college stats so Summary Across All 7 CSU Colleges always reflects merged records
  if (Array.isArray(dashboardData.college_stats)) {
    dashboardData.college_stats = dashboardData.college_stats.map((c) => {
      const colStudents = dashboardData.students.filter((s) => s.college_code === c.college_code);
      return {
        ...c,
        total_affected: colStudents.length,
        submitted: colStudents.filter((s) => s.current_status === "Submitted").length,
        in_progress: colStudents.filter((s) => ["Received / Verified", "Action in Progress"].includes(s.current_status)).length,
        sheltered: colStudents.filter((s) => s.current_status === "Assisted / Sheltered").length,
        resolved: colStudents.filter((s) => s.current_status === "Resolved").length
      };
    });
  }


  if (currentUser.role === "CSU_NSRC_ADMIN") {
    renderAdminPortal();
  } else {
    renderCollegePortal();
  }
}


// =========================================================================
// RENDER: CSU NSRC CENTRAL ADMIN PORTAL
// =========================================================================
function renderAdminPortal() {
  document.getElementById("navBadgeAll").textContent = dashboardData.students.length;
  dashboardData.college_stats.forEach((c) => {
    const el = document.getElementById(`navBadge-${c.college_code}`);
    if (el) el.textContent = c.total_affected;
  });
  document.getElementById("navBadgeEvac").textContent = dashboardData.evacuation_centers.length;
  const incomingTx = dashboardData.transactions.filter((t) => t.tx_type === "IN");
  document.getElementById("navBadgeDonations").textContent = incomingTx.length;
  document.getElementById("navBadgeRelief").textContent = dashboardData.inventory.length;
  document.getElementById("navBadgeIncidents").textContent = allIncidents.length;
  const mapBadge = document.getElementById("navBadgeMap");
  if (mapBadge && window.getAmpayonMapPins) {
    mapBadge.textContent = window.getAmpayonMapPins().length;
  }


  const stats = dashboardData.college_stats;
  const totalAffected = stats.reduce((a, b) => a + b.total_affected, 0);
  const dbReleased = dashboardData.transactions
    .filter((t) => t.tx_type === "OUT")
    .reduce((a, b) => a + (b.quantity || 0), 0);
  const seedReleased = dashboardData.students.filter((s) => s._isHtmlSeed && s.relief_status === "Released").length;
  const totalReleased = dbReleased + seedReleased;
  const totalReliefRequests = dashboardData.students.filter(
    (s) => s.impact_type === "Needs Relief" || (s.relief_status && s.relief_status !== "None")
  ).length;
  const totalIncidents = allIncidents.length;
  const totalResolved = stats.reduce((a, b) => a + b.resolved, 0);


  document.getElementById("kpiTotal").textContent = totalAffected;
  document.getElementById("kpiReliefGoods").textContent = `${totalReleased} / ${totalReliefRequests}`;
  document.getElementById("kpiIncidents").textContent = totalIncidents;
  document.getElementById("kpiResolved").textContent = totalResolved;


  document.getElementById("collegeCardsGrid").innerHTML = stats
    .map(
      (c) => `
      <div class="college-box" onclick="switchAdminView('college-${c.college_code}')">
        <strong>${c.college_code}</strong>
        <small>${c.college_name}</small>
        <div class="count">${c.total_affected}</div>
        <span class="text-sm text-muted">${c.resolved} resolved · ${c.submitted} pending</span>
      </div>`
    )
    .join("");


  document.getElementById("stuCollegeId").innerHTML = stats
    .map((c) => `<option value="${c.college_id}">${c.college_code} — ${c.college_name}</option>`)
    .join("");


  renderSummaryStudentsTable();
  if (currentAdminView.startsWith("college-")) {
    renderSpecificCollegeView();
  }
  renderEvacuationRecordsView();
  renderDonationRecordsView();
  renderReliefGoodsView();
  renderIncidentsRecordsView();
  if (window.refreshIncidentSummary) window.refreshIncidentSummary();
  if (window.refreshRecordFilter) window.refreshRecordFilter();
}


function renderSummaryStudentsTable() {
  const tbody = document.getElementById("summaryStudentsBody");
  const query = document.getElementById("searchSummaryStudent").value.toLowerCase();


  const filtered = dashboardData.students.filter(
    (s) =>
      s.student_id.toLowerCase().includes(query) ||
      s.full_name.toLowerCase().includes(query) ||
      s.program.toLowerCase().includes(query) ||
      s.college_code.toLowerCase().includes(query) ||
      s.address.toLowerCase().includes(query) ||
      (s.boarding_house || "").toLowerCase().includes(query)
  );


  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="11" class="text-muted">No affected student records recorded yet.</td></tr>`;
    return;
  }


  tbody.innerHTML = filtered
    .map((s) => {
      const badgeKey = s.current_status.split(" ")[0];
      return `
      <tr>
        <td><strong>${s.college_code}</strong></td>
        <td><code>${s.student_id}</code></td>
        <td><strong>${s.full_name}</strong></td>
        <td>${s.program}</td>
        <td>${s.address}</td>
        <td>${s.boarding_house || "—"}</td>
        <td>${s.contact_number || "—"}</td>
        <td>${s.impact_type}</td>
        <td><span class="badge badge-${badgeKey}">${s.current_status}</span></td>
        <td>${s.center_name || "—"}</td>
        <td>
          <button class="btn btn-outline btn-sm" onclick="openCaseModal(${s.record_id})">Update Action</button>
        </td>
      </tr>`;
    })
    .join("");
}


function renderSpecificCollegeView() {
  if (!selectedCollegeCode) return;
  const colInfo = dashboardData.college_stats.find((c) => c.college_code === selectedCollegeCode);
  if (colInfo) {
    document.getElementById("specificCollegeTitle").textContent = `${colInfo.college_code} — ${colInfo.college_name}`;
    document.getElementById("colKpiTotal").textContent = colInfo.total_affected;
    document.getElementById("colKpiPending").textContent = colInfo.submitted;
    document.getElementById("colKpiActioned").textContent = colInfo.in_progress + colInfo.sheltered;
    document.getElementById("colKpiResolved").textContent = colInfo.resolved;
  }
  renderSpecificCollegeTable();
}


function renderSpecificCollegeTable() {
  const tbody = document.getElementById("specificCollegeBody");
  const query = document.getElementById("searchCollegeStudent").value.toLowerCase();


  const filtered = dashboardData.students.filter(
    (s) =>
      s.college_code === selectedCollegeCode &&
      (s.student_id.toLowerCase().includes(query) ||
        s.full_name.toLowerCase().includes(query) ||
        s.program.toLowerCase().includes(query) ||
        s.address.toLowerCase().includes(query) ||
        (s.boarding_house || "").toLowerCase().includes(query))
  );


  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="10" class="text-muted">No records submitted under ${selectedCollegeCode} yet.</td></tr>`;
    return;
  }


  tbody.innerHTML = filtered
    .map((s) => {
      const badgeKey = s.current_status.split(" ")[0];
      return `
      <tr>
        <td><code>${s.student_id}</code></td>
        <td><strong>${s.full_name}</strong></td>
        <td>${s.program}</td>
        <td>${s.address}</td>
        <td>${s.boarding_house || "—"}</td>
        <td>${s.contact_number || "—"}</td>
        <td>${s.impact_type}</td>
        <td><span class="badge badge-${badgeKey}">${s.current_status}</span></td>
        <td>${s.center_name || "—"}</td>
        <td>
          <button class="btn btn-outline btn-sm" onclick="openCaseModal(${s.record_id})">Update Action</button>
        </td>
      </tr>`;
    })
    .join("");
}


function renderEvacuationRecordsView() {
  const container = document.getElementById("centersList");
  if (dashboardData.evacuation_centers.length === 0) {
    container.innerHTML = `<p class="text-sm text-muted">No evacuation centers recorded yet. Click "+ Add Evacuation Center" to input one.</p>`;
  } else {
    container.innerHTML = dashboardData.evacuation_centers
      .map((c) => {
        const pct = Math.min(100, Math.round((c.current_occupancy / c.max_capacity) * 100));
        const avail = c.max_capacity - c.current_occupancy;
        return `
        <div class="center-item">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>${c.name}</strong>
            <span class="badge ${c.status === "Open" ? "badge-active" : "badge-Submitted"}">${c.status} (${avail} slots left)</span>
          </div>
          <div class="text-sm text-muted">${c.location} · ${c.amenities || "No amenities listed"}</div>
          <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
          <div style="display:flex;justify-content:space-between;align-items:center;" class="text-sm">
            <span>Occupancy: <strong>${c.current_occupancy} / ${c.max_capacity}</strong></span>
            <div>
              <button class="btn btn-ghost btn-sm" onclick="adjustOccupancy(${c.center_id}, -1)">-1</button>
              <button class="btn btn-ghost btn-sm" onclick="adjustOccupancy(${c.center_id}, 1)">+1</button>
            </div>
          </div>
        </div>`;
      })
      .join("");
  }


  const shelteredBody = document.getElementById("shelteredStudentsBody");
  const sheltered = dashboardData.students.filter((s) => s.assigned_center_id || s.center_name);
  if (sheltered.length === 0) {
    shelteredBody.innerHTML = `<tr><td colspan="8" class="text-muted">No students assigned to evacuation centers yet.</td></tr>`;
  } else {
    shelteredBody.innerHTML = sheltered
      .map(
        (s) => `
        <tr>
          <td><strong>${s.center_name}</strong></td>
          <td>${s.college_code}</td>
          <td><code>${s.student_id}</code></td>
          <td><strong>${s.full_name}</strong></td>
          <td>${s.program}</td>
          <td>${s.contact_number || "—"}</td>
          <td><span class="badge badge-Assisted">${s.current_status}</span></td>
          <td><button class="btn btn-outline btn-sm" onclick="openCaseModal(${s.record_id})">Update</button></td>
        </tr>`
      )
      .join("");
  }
}


function renderDonationRecordsView() {
  const partnersBody = document.getElementById("partnersTableBody");
  if (dashboardData.partners.length === 0) {
    partnersBody.innerHTML = `<tr><td colspan="4" class="text-muted">No partner institutions registered yet.</td></tr>`;
  } else {
    partnersBody.innerHTML = dashboardData.partners
      .map(
        (p) => `
        <tr>
          <td><strong>${p.institution_name}</strong></td>
          <td>${p.partner_type}</td>
          <td>${p.contact_person || "—"}</td>
          <td>${p.contact_details || "—"}</td>
        </tr>`
      )
      .join("");
  }


  const inBody = document.getElementById("incomingDonationsBody");
  const incoming = dashboardData.transactions.filter((t) => t.tx_type === "IN");
  if (incoming.length === 0) {
    inBody.innerHTML = `<tr><td colspan="5" class="text-muted">No external donations recorded for this incident yet.</td></tr>`;
  } else {
    inBody.innerHTML = incoming
      .map(
        (t) => `
        <tr>
          <td><strong>${t.institution_name || "Direct / Walk-in Donor"}</strong></td>
          <td>${t.item_name}</td>
          <td><span class="badge badge-active">+${t.quantity} ${t.unit}</span></td>
          <td>${t.source_or_recipient}</td>
          <td>${t.recorded_by_name}</td>
        </tr>`
      )
      .join("");
  }
}


function renderReliefGoodsView() {
  if (window.renderAdminReliefInventory) {
    window.renderAdminReliefInventory();
  }


  const outBody = document.getElementById("outgoingReleasesBody");
  const outgoing = dashboardData.transactions.filter((t) => t.tx_type === "OUT");
  if (outgoing.length === 0) {
    outBody.innerHTML = `<tr><td colspan="4" class="text-muted">No relief goods released for this incident yet.</td></tr>`;
  } else {
    outBody.innerHTML = outgoing
      .map(
        (t) => `
        <tr>
          <td><strong>${t.item_name}</strong></td>
          <td><span class="badge badge-Submitted">-${t.quantity} ${t.unit}</span></td>
          <td>${t.source_or_recipient}</td>
          <td>${t.recorded_by_name}</td>
        </tr>`
      )
      .join("");
  }
}


function renderIncidentsRecordsView() {
  const tbody = document.getElementById("incidentsTableBody");
  if (allIncidents.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-muted">No calamity or incident events recorded yet. Click "+ Record New Incident" to create one.</td></tr>`;
    return;
  }


  tbody.innerHTML = allIncidents
    .map(
      (inc) => `
      <tr>
        <td><strong>${inc.title}</strong></td>
        <td>${inc.hazard_type}</td>
        <td>${inc.incident_date || "—"}</td>
        <td><strong>${inc.student_count}</strong></td>
        <td><span class="badge ${inc.status === "Active" ? "badge-active" : "badge-closed"}">${inc.status}</span></td>
        <td>
          <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" onclick="selectIncidentFromTable(${inc.incident_id})">View Dashboard</button>
            <button class="btn btn-gold btn-sm" onclick="exportAftermathReport(${inc.incident_id})">Export CSV</button>
            ${
              inc.status === "Active"
                ? `<button class="btn btn-ghost btn-sm" onclick="closeIncidentById(${inc.incident_id})">Close Event</button>`
                : ""
            }
          </div>
        </td>
      </tr>`
    )
    .join("");
}


// =========================================================================
// RENDER: COLLEGE FOCAL PORTAL (NO MENU BAR — SUBMIT & UPDATE ONLY)
// =========================================================================
function renderCollegePortal() {
  const students = dashboardData.students;
  const totalAffected = students.length;
  const dbReleased = dashboardData.transactions
    .filter((t) => t.tx_type === "OUT")
    .reduce((a, b) => a + (b.quantity || 0), 0);
  const seedReleased = students.filter((s) => s._isHtmlSeed && s.relief_status === "Released").length;
  const totalReleased = dbReleased + seedReleased;
  const collegeRequests = students.filter(
    (s) => s.impact_type === "Needs Relief" || (s.relief_status && s.relief_status !== "None")
  ).length;
  const evacuatedCount = students.filter((s) => s.assigned_center_id || s.center_name || s.current_status === "Assisted / Sheltered").length;
  const totalResolved = students.filter((s) => s.current_status === "Resolved").length;


  document.getElementById("myColTotal").textContent = totalAffected;
  document.getElementById("myColReliefGoods").textContent = `${totalReleased} / ${collegeRequests}`;
  document.getElementById("myColEvacuation").textContent = evacuatedCount;
  document.getElementById("myColResolved").textContent = totalResolved;


  renderCollegePortalTable();
  if (window.renderCollegeInventory) window.renderCollegeInventory();
  if (window.refreshIncidentSummary) window.refreshIncidentSummary();
}


function renderCollegePortalTable() {
  const tbody = document.getElementById("myCollegeRecordsBody");
  const query = document.getElementById("searchMyCollegeRecords").value.toLowerCase();


  const filtered = dashboardData.students.filter(
    (s) =>
      s.student_id.toLowerCase().includes(query) ||
      s.full_name.toLowerCase().includes(query) ||
      s.program.toLowerCase().includes(query) ||
      s.address.toLowerCase().includes(query) ||
      (s.boarding_house || "").toLowerCase().includes(query)
  );


  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="10" class="text-muted">No submitted records for ${currentUser.college_code} under this event yet.</td></tr>`;
    return;
  }


  tbody.innerHTML = filtered
    .map((s) => {
      const badgeKey = s.current_status.split(" ")[0];
      return `
      <tr>
        <td><code>${s.student_id}</code></td>
        <td><strong>${s.full_name}</strong></td>
        <td>${s.program}</td>
        <td>${s.address}</td>
        <td>${s.boarding_house || "—"}</td>
        <td>${s.contact_number || "—"}</td>
        <td>${s.impact_type}</td>
        <td><span class="badge badge-${badgeKey}">${s.current_status}</span></td>
        <td>${s.center_name || "—"}</td>
        <td>
          <div style="display:flex;gap:0.35rem;flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" onclick="openEditStudentModal(${s.record_id})">Update Data</button>
            <button class="btn btn-outline btn-sm" onclick="openCaseModal(${s.record_id})">NSRC Logs</button>
          </div>
        </td>
      </tr>`;
    })
    .join("");
}


// =========================================================================
// KPI CARD CLICK DRILL-DOWN MODALS (COLLEGE & ADMIN)
// =========================================================================
function openCollegeKpiModal(type) {
  const titleEl = document.getElementById("kpiModalTitle");
  const bodyEl = document.getElementById("kpiModalBody");
  const students = dashboardData.students;
  const activeInc = allIncidents.find((i) => i.incident_id === activeIncidentId);
  const incLabel = activeInc ? `${activeInc.title} (${activeInc.hazard_type})` : "Selected Event";


  if (type === "students") {
    titleEl.textContent = `${currentUser.college_code} — Affected Students (Name & ID Number)`;
    if (students.length === 0) {
      bodyEl.innerHTML = `<p class="text-muted text-sm">No affected students recorded for ${currentUser.college_code} yet.</p>`;
    } else {
      bodyEl.innerHTML = `
        <div class="table-responsive">
          <table>
            <thead>
              <tr>
                <th>Student ID</th>
                <th>Full Name</th>
                <th>Program</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${students
                .map(
                  (s) => `
                  <tr>
                    <td><code>${s.student_id}</code></td>
                    <td><strong>${s.full_name}</strong></td>
                    <td>${s.program}</td>
                    <td>${s.current_status}</td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>`;
    }
  } else if (type === "relief") {
    titleEl.textContent = `${currentUser.college_code} — Relief Goods, Requests & Releases`;
    const reqStudents = students.filter((s) => s.impact_type === "Needs Relief" || (s.relief_status && s.relief_status !== "None"));
    const releases = dashboardData.transactions.filter((t) => t.tx_type === "OUT");
    const items = dashboardData.inventory;


    bodyEl.innerHTML = `
      <h4 class="sub-heading" style="margin-top:0;">Available Relief Goods Stock</h4>
      <div class="table-responsive" style="margin-bottom:1rem;">
        <table>
          <thead><tr><th>Item</th><th>Category</th><th>Available Stock</th></tr></thead>
          <tbody>
            ${
              items.length === 0
                ? `<tr><td colspan="3" class="text-muted">No relief items recorded in NSRC inventory yet.</td></tr>`
                : items.map((i) => `<tr><td><strong>${i.item_name}</strong></td><td>${i.category}</td><td>${i.quantity_on_hand} ${i.unit}</td></tr>`).join("")
            }
          </tbody>
        </table>
      </div>


      <h4 class="sub-heading">${currentUser.college_code} Relief Requests (${reqStudents.length})</h4>
      <div class="table-responsive" style="margin-bottom:1rem;">
        <table>
          <thead><tr><th>Student ID</th><th>Full Name</th><th>Relief Allocation</th><th>Status</th></tr></thead>
          <tbody>
            ${
              reqStudents.length === 0
                ? `<tr><td colspan="4" class="text-muted">No relief requests from ${currentUser.college_code} yet.</td></tr>`
                : reqStudents.map((s) => `<tr><td><code>${s.student_id}</code></td><td><strong>${s.full_name}</strong></td><td>${s.relief_detail || s.impact_type}</td><td>${s.current_status}</td></tr>`).join("")
            }
          </tbody>
        </table>
      </div>


      <h4 class="sub-heading">Relief Goods Released (${releases.length})</h4>
      <div class="table-responsive">
        <table>
          <thead><tr><th>Relief Item</th><th>Quantity Released</th><th>Recipient</th></tr></thead>
          <tbody>
            ${
              releases.length === 0
                ? `<tr><td colspan="3" class="text-muted">No additional warehouse transactions recorded yet.</td></tr>`
                : releases.map((r) => `<tr><td><strong>${r.item_name}</strong></td><td>${r.quantity} ${r.unit}</td><td>${r.source_or_recipient}</td></tr>`).join("")
            }
          </tbody>
        </table>
      </div>`;
  } else if (type === "evacuation") {
    titleEl.textContent = `${currentUser.college_code} — Evacuation Centers & Sheltered Students`;
    const centers = dashboardData.evacuation_centers;
    const shelteredStudents = students.filter((s) => s.assigned_center_id || s.center_name || s.current_status === "Assisted / Sheltered");


    bodyEl.innerHTML = `
      <h4 class="sub-heading" style="margin-top:0;">Evacuation Centers &amp; Student Counts</h4>
      <div class="table-responsive" style="margin-bottom:1rem;">
        <table>
          <thead><tr><th>Evacuation Center</th><th>Location</th><th>${currentUser.college_code} Students</th><th>Total Occupancy</th><th>Status</th></tr></thead>
          <tbody>
            ${
              centers.length === 0
                ? `<tr><td colspan="5" class="text-muted">No evacuation centers recorded yet.</td></tr>`
                : centers
                    .map((c) => {
                      const myCount = students.filter((s) => s.assigned_center_id === c.center_id || s.center_name === c.name).length;
                      return `<tr>
                        <td><strong>${c.name}</strong></td>
                        <td>${c.location}</td>
                        <td><strong>${myCount}</strong></td>
                        <td>${c.current_occupancy} / ${c.max_capacity}</td>
                        <td>${c.status}</td>
                      </tr>`;
                    })
                    .join("")
            }
          </tbody>
        </table>
      </div>


      <h4 class="sub-heading">Sheltered Students from ${currentUser.college_code} (${shelteredStudents.length})</h4>
      <div class="table-responsive">
        <table>
          <thead><tr><th>Student ID</th><th>Full Name</th><th>Assigned Evacuation Center</th></tr></thead>
          <tbody>
            ${
              shelteredStudents.length === 0
                ? `<tr><td colspan="3" class="text-muted">No students from ${currentUser.college_code} assigned to an evacuation center yet.</td></tr>`
                : shelteredStudents.map((s) => `<tr><td><code>${s.student_id}</code></td><td><strong>${s.full_name}</strong></td><td>${s.center_name || "Sheltered"}</td></tr>`).join("")
            }
          </tbody>
        </table>
      </div>`;
  } else if (type === "resolved") {
    titleEl.textContent = `${currentUser.college_code} — Resolved Reports`;
    const resolvedList = students.filter((s) => s.current_status === "Resolved");
    if (resolvedList.length === 0) {
      bodyEl.innerHTML = `<p class="text-muted text-sm">No resolved student reports for ${currentUser.college_code} yet.</p>`;
    } else {
      bodyEl.innerHTML = `
        <div class="table-responsive">
          <table>
            <thead>
              <tr>
                <th>Student ID</th>
                <th>Full Name</th>
                <th>Incident / Event</th>
                <th>Impact Reported</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${resolvedList
                .map(
                  (s) => `
                  <tr>
                    <td><code>${s.student_id}</code></td>
                    <td><strong>${s.full_name}</strong></td>
                    <td>${incLabel}</td>
                    <td>${s.impact_type}</td>
                    <td><span class="badge badge-Resolved">Resolved</span></td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>`;
    }
  }


  openModal("modalKpiDetail");
}


function openAdminKpiModal(type) {
  const titleEl = document.getElementById("kpiModalTitle");
  const bodyEl = document.getElementById("kpiModalBody");
  const students = dashboardData.students;
  const activeInc = allIncidents.find((i) => i.incident_id === activeIncidentId);
  const incLabel = activeInc ? `${activeInc.title} (${activeInc.hazard_type})` : "Selected Event";


  if (type === "students") {
    titleEl.textContent = "All Affected Students (Name, ID, College & Program)";
    if (students.length === 0) {
      bodyEl.innerHTML = `<p class="text-muted text-sm">No affected students recorded yet.</p>`;
    } else {
      bodyEl.innerHTML = `
        <div class="table-responsive">
          <table>
            <thead>
              <tr>
                <th>Student ID</th>
                <th>Full Name</th>
                <th>College</th>
                <th>Program</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${students
                .map(
                  (s) => `
                  <tr>
                    <td><code>${s.student_id}</code></td>
                    <td><strong>${s.full_name}</strong></td>
                    <td><strong>${s.college_code}</strong></td>
                    <td>${s.program}</td>
                    <td>${s.current_status}</td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>`;
    }
  } else if (type === "relief") {
    titleEl.textContent = "Relief Goods — Released Over Requests";
    const reqStudents = students.filter((s) => s.impact_type === "Needs Relief" || (s.relief_status && s.relief_status !== "None"));
    const releases = dashboardData.transactions.filter((t) => t.tx_type === "OUT");
    const seedReleased = students.filter((s) => s._isHtmlSeed && s.relief_status === "Released").length;
    const totalReleasedQty = releases.reduce((a, b) => a + (b.quantity || 0), 0) + seedReleased;


    bodyEl.innerHTML = `
      <div class="summary-box">
        <strong>Summary Ratio:</strong> ${totalReleasedQty} released / ${reqStudents.length} student relief requests
      </div>
      <h4 class="sub-heading">Students Requesting / Receiving Relief (${reqStudents.length})</h4>
      <div class="table-responsive">
        <table>
          <thead><tr><th>College</th><th>Student ID</th><th>Full Name</th><th>Relief Allocation</th><th>Status</th></tr></thead>
          <tbody>
            ${
              reqStudents.length === 0
                ? `<tr><td colspan="5" class="text-muted">No students requesting relief yet.</td></tr>`
                : reqStudents.map((s) => `<tr><td><strong>${s.college_code}</strong></td><td><code>${s.student_id}</code></td><td><strong>${s.full_name}</strong></td><td>${s.relief_detail || s.impact_type}</td><td>${s.current_status}</td></tr>`).join("")
            }
          </tbody>
        </table>
      </div>`;
  } else if (type === "incidents") {
    titleEl.textContent = "Recorded Calamities & Incidents";
    if (allIncidents.length === 0) {
      bodyEl.innerHTML = `<p class="text-muted text-sm">No incidents recorded yet.</p>`;
    } else {
      bodyEl.innerHTML = `
        <div class="table-responsive">
          <table>
            <thead><tr><th>Incident Title</th><th>Hazard Type</th><th>Affected Students</th><th>Status</th></tr></thead>
            <tbody>
              ${allIncidents
                .map(
                  (inc) => `
                  <tr>
                    <td><strong>${inc.title}</strong></td>
                    <td>${inc.hazard_type}</td>
                    <td>${inc.student_count}</td>
                    <td>${inc.status}</td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>`;
    }
  } else if (type === "resolved") {
    titleEl.textContent = "Resolved Student Reports";
    const resolvedList = students.filter((s) => s.current_status === "Resolved");
    if (resolvedList.length === 0) {
      bodyEl.innerHTML = `<p class="text-muted text-sm">No resolved cases yet.</p>`;
    } else {
      bodyEl.innerHTML = `
        <div class="table-responsive">
          <table>
            <thead><tr><th>College</th><th>Student ID</th><th>Full Name</th><th>Incident</th><th>Impact</th></tr></thead>
            <tbody>
              ${resolvedList
                .map(
                  (s) => `
                  <tr>
                    <td><strong>${s.college_code}</strong></td>
                    <td><code>${s.student_id}</code></td>
                    <td><strong>${s.full_name}</strong></td>
                    <td>${incLabel}</td>
                    <td>${s.impact_type}</td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>`;
    }
  }


  openModal("modalKpiDetail");
}


// Direct College Submission Form
document.getElementById("collegeDirectStudentForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errBox = document.getElementById("colDirectFormError");
  const okBox = document.getElementById("colDirectFormSuccess");
  errBox.classList.add("hidden");
  okBox.classList.add("hidden");


  if (!activeIncidentId) {
    errBox.textContent = "No active event is currently open. Please wait for CSU NSRC Admin to record an event.";
    errBox.classList.remove("hidden");
    return;
  }


  const payload = Object.fromEntries(new FormData(e.target).entries());
  payload.incident_id = activeIncidentId;


  const res = await fetch("/api/students", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) {
    errBox.textContent = data.error;
    errBox.classList.remove("hidden");
    return;
  }


  e.target.reset();
  okBox.textContent = "Report submitted and recorded in the CSU NSRC database.";
  okBox.classList.remove("hidden");
  await refreshDashboard();
});


// =========================================================================
// MODALS & SHARED ACTIONS
// =========================================================================
function openModal(id) {
  if (id === "modalItem" && window.prepareItemModal) window.prepareItemModal();
  document.getElementById(id).classList.remove("hidden");
}

// --- Add Relief Item: arrival date follows today's date in Philippine Time ---
(function setupItemArrivalDate() {
  const phtToday = () => toPhtYmd(new Date().toISOString());

  function sync(resetValue) {
    const arrived = document.getElementById("itemArrivedDate");
    const exp = document.getElementById("itemExpDate");
    if (!arrived) return;
    const today = phtToday();
    arrived.min = today;                                            // earlier days are greyed out and cannot be chosen
    if (resetValue || !arrived.value || arrived.value < today) arrived.value = today;
    if (exp) {
      exp.min = arrived.value;
      if (exp.value && exp.value < arrived.value) exp.value = "";
    }
  }
  window.prepareItemModal = () => sync(true);
  // keeps the minimum correct if the form stays open past midnight
  setInterval(() => {
    const modal = document.getElementById("modalItem");
    if (modal && !modal.classList.contains("hidden")) sync(false);
  }, 30000);
})();
function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
}


function openAdminStudentModal(preselectCollegeCode = null) {
  if (!activeIncidentId) {
    alert("Please record an active incident first in 'Incident Reporting'.");
    return;
  }
  document.getElementById("studentForm").reset();
  document.getElementById("studentFormError").classList.add("hidden");


  if (preselectCollegeCode) {
    const col = dashboardData.college_stats.find((c) => c.college_code === preselectCollegeCode);
    if (col) document.getElementById("stuCollegeId").value = col.college_id;
  }
  openModal("modalStudent");
}


document.getElementById("studentForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  payload.incident_id = activeIncidentId;
  const errBox = document.getElementById("studentFormError");
  errBox.classList.add("hidden");


  const res = await fetch("/api/students", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) {
    errBox.textContent = data.error;
    errBox.classList.remove("hidden");
    return;
  }
  closeModal("modalStudent");
  await refreshDashboard();
});


// Edit / Update Submitted Student Details Modal
function openEditStudentModal(recordId) {
  const student = dashboardData.students.find((s) => s.record_id === recordId);
  if (!student) return;


  document.getElementById("editRecordId").value = student.record_id;
  document.getElementById("editStudentIdDisplay").value = `${student.student_id} (${student.college_code})`;
  document.getElementById("editFullName").value = student.full_name;
  document.getElementById("editProgram").value = student.program;
  document.getElementById("editAddress").value = student.address;
  document.getElementById("editBoardingHouse").value = student.boarding_house || "";
  document.getElementById("editContactNumber").value = student.contact_number || "";
  document.getElementById("editImpactType").value = student.impact_type;
  document.getElementById("editUpdateNote").value = "";


  openModal("modalEditStudent");
}


document.getElementById("editStudentForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const recordId = Number(document.getElementById("editRecordId").value);
  const student = dashboardData.students.find((s) => s.record_id === recordId);

  if (student && student._isHtmlSeed) {
    student.full_name = document.getElementById("editFullName").value;
    student.program = document.getElementById("editProgram").value;
    student.address = document.getElementById("editAddress").value;
    student.boarding_house = document.getElementById("editBoardingHouse").value;
    student.contact_number = document.getElementById("editContactNumber").value;
    student.impact_type = document.getElementById("editImpactType").value;
    closeModal("modalEditStudent");
    renderCollegePortal();
    return;
  }

  const payload = {
    full_name: document.getElementById("editFullName").value,
    program: document.getElementById("editProgram").value,
    address: document.getElementById("editAddress").value,
    boarding_house: document.getElementById("editBoardingHouse").value,
    contact_number: document.getElementById("editContactNumber").value,
    impact_type: document.getElementById("editImpactType").value,
    update_note: document.getElementById("editUpdateNote").value
  };


  const res = await fetch(`/api/students/${recordId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (res.ok) {
    closeModal("modalEditStudent");
    await refreshDashboard();
  }
});


// NSRC Action & Audit Logs Modal
async function openCaseModal(recordId) {
  const student = dashboardData.students.find((s) => s.record_id === recordId)
    || htmlSeedStudents.find((s) => s.record_id === recordId);
  if (!student) return;


  const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";
  document.getElementById("caseUpdateForm").classList.toggle("hidden", !isAdmin);


  document.getElementById("caseRecordId").value = recordId;
  document.getElementById("caseStudentSummary").innerHTML = `
    <strong>${student.full_name}</strong> (<code>${student.student_id}</code>) — <strong>${student.college_code}</strong><br>
    Program: ${student.program}<br>
    Address: ${student.address} ${student.boarding_house ? `| Boarding House: ${student.boarding_house}` : ""}<br>
    Contact: ${student.contact_number || "N/A"} | Impact: <strong>${student.impact_type}</strong><br>
    Relief Goods: ${student.relief_detail || "None"}<br>
    Current Status: <strong>${student.current_status}</strong>
  `;


  const centerSel = document.getElementById("caseCenterSelect");
  centerSel.innerHTML =
    `<option value="">-- Keep Current / No Shelter --</option>` +
    dashboardData.evacuation_centers
      .map((c) => `<option value="${c.center_id}">${c.name} (${c.max_capacity - c.current_occupancy} slots)</option>`)
      .join("");


  if (student._isHtmlSeed) {
    document.getElementById("caseLogsList").innerHTML = `
      <div class="audit-item">
        <strong>${student.current_status}</strong> — <span class="text-muted">by CSU-${student.college_code} (${formatPhtTimestamp(student.submitted_at)})</span>
        <div>Submitted college report for ${student.incident_title}. ${student.relief_detail || ""}</div>
      </div>`;
    openModal("modalCase");
    return;
  }

  const logRes = await fetch(`/api/students/${recordId}/logs`);
  const logs = await logRes.json();
  document.getElementById("caseLogsList").innerHTML = logs
    .map(
      (l) => `
      <div class="audit-item">
        <strong>${l.status}</strong> — <span class="text-muted">by ${l.username}</span>
        <div>${l.action_taken}</div>
      </div>`
    )
    .join("");


  openModal("modalCase");
}


document.getElementById("caseUpdateForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const recordId = Number(document.getElementById("caseRecordId").value);
  const seedStudent = htmlSeedStudents.find((s) => s.record_id === recordId);

  if (seedStudent) {
    seedStudent.current_status = document.getElementById("caseStatusSelect").value;
    const centerSel = document.getElementById("caseCenterSelect");
    if (centerSel.value) {
      seedStudent.assigned_center_id = Number(centerSel.value);
      seedStudent.center_name = centerSel.options[centerSel.selectedIndex].text.split(" (")[0];
    }
    document.getElementById("caseActionNotes").value = "";
    closeModal("modalCase");
    await refreshDashboard();
    return;
  }

  const payload = {
    status: document.getElementById("caseStatusSelect").value,
    assigned_center_id: document.getElementById("caseCenterSelect").value || null,
    action_taken: document.getElementById("caseActionNotes").value
  };


  const res = await fetch(`/api/students/${recordId}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) {
    alert(data.error);
    return;
  }
  document.getElementById("caseActionNotes").value = "";
  closeModal("modalCase");
  await refreshDashboard();
});


// Incident, Center, Item, Partner & Transaction Forms
document.getElementById("incidentForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  const res = await fetch("/api/incidents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (res.ok) {
    e.target.reset();
    closeModal("modalIncident");
    await loadIncidents();
  }
});


document.getElementById("centerForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  const res = await fetch("/api/centers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (res.ok) {
    e.target.reset();
    closeModal("modalCenter");
    await refreshDashboard();
  }
});


document.getElementById("itemForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  const todayPht = toPhtYmd(new Date().toISOString());
  if (payload.date_arrived && payload.date_arrived < todayPht) {
    alert("Arrival date cannot be in the past. Please choose today or a later date.");
    document.getElementById("itemArrivedDate").value = todayPht;
    return;
  }
  if (!(Number(payload.quantity_on_hand) >= 0)) {
    alert("Please enter the stock on hand (0 or more).");
    return;
  }
  payload.incident_id = activeIncidentId;   // lets the server log the starting stock as a received entry
  if (payload.date_arrived && payload.expiration_date && payload.expiration_date < payload.date_arrived) {
    alert("Expiration date cannot be earlier than the date arrived in the NSRC office.");
    return;
  }
  const res = await fetch("/api/inventory", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (res.ok) {
    e.target.reset();
    closeModal("modalItem");
    await refreshDashboard();
  } else {
    const err = await res.json().catch(() => ({}));
    alert(err.error || "Could not add relief item.");
  }
});


document.getElementById("partnerForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  const res = await fetch("/api/partners", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (res.ok) {
    e.target.reset();
    closeModal("modalPartner");
    await refreshDashboard();
  }
});


function openTxModal(type) {
  if (!activeIncidentId) {
    alert("Please record an active incident first in 'Incident Reporting'.");
    return;
  }
  if (dashboardData.inventory.length === 0) {
    alert("Please add at least one relief item first in 'Relief Goods Records'.");
    return;
  }


  document.getElementById("txForm").reset();
  document.getElementById("txError").classList.add("hidden");
  document.getElementById("txType").value = type;
  document.getElementById("txModalTitle").textContent =
    type === "IN" ? "Log Incoming External Donation (IN)" : "Record Relief Goods Release (OUT)";
  document.getElementById("txPartnerGroup").classList.toggle("hidden", type !== "IN");
  document.getElementById("txSourceLabel").textContent =
    type === "IN" ? "Donation Reference / Delivery Notes *" : "Recipient (College / Evacuation Center / Student) *";


  document.getElementById("txItemSelect").innerHTML = dashboardData.inventory
    .map((i) => `<option value="${i.item_id}">${i.item_name} (${i.quantity_on_hand} ${i.unit})</option>`)
    .join("");


  document.getElementById("txPartnerSelect").innerHTML =
    `<option value="">-- Direct / Unlisted Donor --</option>` +
    dashboardData.partners
      .map((p) => `<option value="${p.partner_id}">${p.institution_name} (${p.partner_type})</option>`)
      .join("");


  openModal("modalTx");
}


document.getElementById("txForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  payload.incident_id = activeIncidentId;
  const errBox = document.getElementById("txError");
  errBox.classList.add("hidden");

  const selectedItemId = Number(payload.item_id);
  const selectedItem = dashboardData.inventory.find((i) => i.item_id === selectedItemId);

  // Sync HTML-seeded item into the backend database first so its real item_id is found
  if (selectedItem && selectedItem._isHtmlSeed) {
    try {
      const createRes = await fetch("/api/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item_name: selectedItem.item_name,
          category: selectedItem.category,
          unit: selectedItem.unit,
          reorder_threshold: selectedItem.reorder_threshold,
          quantity_on_hand: selectedItem.quantity_on_hand,
          date_arrived: selectedItem.date_arrived || "",
          expiration_date: selectedItem.expiration_date || "",
          incident_id: activeIncidentId
        })
      });
      if (createRes.ok) {
        const dashRes = await fetch(`/api/dashboard/${activeIncidentId || 0}`);
        if (dashRes.ok) {
          const freshDash = await dashRes.json();
          const matchedDbItem = (freshDash.inventory || []).find(
            (i) => i.item_name.trim().toLowerCase() === selectedItem.item_name.trim().toLowerCase()
          );
          if (matchedDbItem) {
            payload.item_id = matchedDbItem.item_id;
          }
        }
      }
    } catch (_) {
      // Fallback handled below if backend sync is unavailable
    }
  }

  const res = await fetch("/api/inventory/transactions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) {
    // Client-side fallback for HTML-seeded items if backend cannot sync
    if (selectedItem && selectedItem._isHtmlSeed && data.error === "Inventory item not found.") {
      const qty = Number(payload.quantity || 0);
      if (qty <= 0) {
        errBox.textContent = "Quantity must be greater than zero.";
        errBox.classList.remove("hidden");
        return;
      }
      if (payload.tx_type === "OUT" && qty > selectedItem.quantity_on_hand) {
        errBox.textContent = `Insufficient stock. Only ${selectedItem.quantity_on_hand} ${selectedItem.unit} available.`;
        errBox.classList.remove("hidden");
        return;
      }
      const nowIso = new Date().toISOString();
      if (payload.tx_type === "IN") {
        selectedItem.quantity_on_hand += qty;
        selectedItem.total_received = (selectedItem.total_received || 0) + qty;
        selectedItem.last_received_at = nowIso;
      } else {
        selectedItem.quantity_on_hand -= qty;
        selectedItem.total_released = (selectedItem.total_released || 0) + qty;
        selectedItem.last_released_at = nowIso;
      }
      closeModal("modalTx");
      renderAdminPortal();
      return;
    }
    errBox.textContent = data.error;
    errBox.classList.remove("hidden");
    return;
  }
  closeModal("modalTx");
  await refreshDashboard();
});


async function adjustOccupancy(centerId, delta) {
  await fetch(`/api/centers/${centerId}/occupancy`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ delta })
  });
  await refreshDashboard();
}


function exportAftermathReport(incidentId) {
  const targetId = incidentId || activeIncidentId;
  if (!targetId) {
    alert("No incident selected to export.");
    return;
  }
  window.location.href = `/api/incidents/${targetId}/export`;
}


// --- Create Account (self-registration) ---
(function setupRegistration() {
  const $ = (id) => document.getElementById(id);
  const loginForm = $("loginForm");
  const registerForm = $("registerForm");

  $("regEntity").innerHTML =
    '<option value="" disabled selected>-- Select Office or College --</option>' +
    Array.from($("loginUsername").options)
      .filter((o) => o.value)
      .map((o) => `<option value="${o.value}">${o.textContent}</option>`)
      .join("");

  function showAuthForm(which) {
    loginForm.classList.toggle("hidden", which !== "login");
    registerForm.classList.toggle("hidden", which !== "register");
  }
  $("regEntity").addEventListener("change", () => {
    $("regNsrcExtra").classList.toggle("hidden", $("regEntity").value !== "CSU-NSRC");
  });
  $("showRegisterBtn").onclick = () => showAuthForm("register");
  $("showLoginBtn").onclick = () => showAuthForm("login");

  registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("registerError");
    const fail = (msg) => { err.textContent = msg; err.classList.remove("hidden"); };
    err.classList.add("hidden");

    const data = {
      full_name: $("regFullName").value.trim(),
      entity: $("regEntity").value,
      username: $("regUsername").value.trim(),
      email: $("regEmail").value.trim(),
      password: $("regPassword").value,
      unit: $("regUnit").value,
      admin_code: $("regAdminCode").value
    };
    if (data.entity === "CSU-NSRC") {
      if (!data.unit) return fail("Select your office within CSU-NSRC.");
      if (!data.admin_code) return fail("Enter the CSU-NSRC access code.");
    }
    if (data.username.length < 4) return fail("Username must be at least 4 characters.");
    if (data.password.length < 8) return fail("Password must be at least 8 characters.");
    if (data.password !== $("regPassword2").value) return fail("Passwords don't match.");

    const btn = e.submitter;
    btn.disabled = true;
    try {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return fail(body.error || body.message || "Could not create the account. Try again.");
      registerForm.reset();
      $("regNsrcExtra").classList.add("hidden");
      showAuthForm("login");
      const ok = $("loginSuccess");
      ok.textContent = body.message || "Account created. Sign in with your new username.";
      ok.classList.remove("hidden");
    } catch (_) {
      fail("Network error. Check your connection and try again.");
    } finally {
      btn.disabled = false;
    }
  });
})();


// --- My Account: change username / password ---
(function setupAccountSettings() {
  const $ = (id) => document.getElementById(id);

  function say(id, text, ok) {
    const box = $(id);
    box.textContent = text;
    box.className = ok ? "success-box" : "error-box";
  }

  async function send(url, payload) {
    try {
      const res = await fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const body = await res.json().catch(() => ({}));
      return { ok: res.ok, body };
    } catch (_) {
      return { ok: false, body: { error: "Network error. Please try again." } };
    }
  }

  window.openAccountModal = function () {
    $("changeUsernameForm").reset();
    $("changePasswordForm").reset();
    $("accUsernameMsg").className = "hidden";
    $("accPasswordMsg").className = "hidden";
    $("accCurrentUsername").textContent = currentUser ? currentUser.username : "";
    openModal("modalAccount");
  };

  $("changeUsernameForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.submitter;
    btn.disabled = true;
    const { ok, body } = await send("/api/account/username", {
      new_username: $("accNewUsername").value.trim(),
      password: $("accUsernamePassword").value
    });
    btn.disabled = false;
    if (!ok) return say("accUsernameMsg", body.error || "Could not change username.", false);

    currentUser.username = body.username;
    $("accCurrentUsername").textContent = body.username;
    if (window.renderAccountChip) window.renderAccountChip();
    if (currentUser.role !== "CSU_NSRC_ADMIN") {
      $("colPortalTitle").textContent = `${currentUser.username} — ${currentUser.college_code}`;
    }
    $("changeUsernameForm").reset();
    say("accUsernameMsg", "Username updated. Use it the next time you sign in.", true);
  });

  $("changePasswordForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if ($("accNewPassword").value !== $("accNewPassword2").value) {
      return say("accPasswordMsg", "New passwords don't match.", false);
    }
    const btn = e.submitter;
    btn.disabled = true;
    const { ok, body } = await send("/api/account/password", {
      current_password: $("accOldPassword").value,
      new_password: $("accNewPassword").value
    });
    btn.disabled = false;
    if (!ok) return say("accPasswordMsg", body.error || "Could not change password.", false);
    $("changePasswordForm").reset();
    say("accPasswordMsg", "Password updated.", true);
  });
})();


// --- Google-style account menu + private messaging ---
(function setupAccountMenuAndMessaging() {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const isAdmin = () => currentUser && currentUser.role === "CSU_NSRC_ADMIN";
  const modalOpen = () => !$("modalMessages").classList.contains("hidden");
  let msgTimer = null;
  let activeThreadId = null;
  let threads = [];
  let lastCount = -1;

  window.renderAccountChip = function () {
    if (!currentUser) return;
    const name = currentUser.full_name || currentUser.username;
    const initial = (name.match(/[A-Za-z0-9]/) || ["?"])[0].toUpperCase();
    const sub = isAdmin() ? `CSU NSRC · ${currentUser.username}` : `${currentUser.college_code} · ${currentUser.username}`;
    document.querySelectorAll(".avatar-initial").forEach((el) => (el.textContent = initial));
    document.querySelectorAll(".acc-name").forEach((el) => (el.textContent = name));
    document.querySelectorAll(".acc-sub").forEach((el) => (el.textContent = sub));
  };

  function closeAccountMenus() {
    document.querySelectorAll(".account-dropdown").forEach((d) => d.classList.add("hidden"));
    document.querySelectorAll(".avatar-btn").forEach((b) => b.setAttribute("aria-expanded", "false"));
  }
  window.toggleAccountMenu = function (e) {
    e.stopPropagation();
    const btn = e.currentTarget;
    const menu = btn.parentElement.querySelector(".account-dropdown");
    const wasHidden = menu.classList.contains("hidden");
    closeAccountMenus();
    if (wasHidden) {
      menu.classList.remove("hidden");
      btn.setAttribute("aria-expanded", "true");
    }
  };
  document.addEventListener("click", (e) => { if (!e.target.closest(".account-dropdown")) closeAccountMenus(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAccountMenus(); });

  async function refreshUnread() {
    try {
      const res = await fetch("/api/messages/unread");
      if (!res.ok) return;
      const { unread } = await res.json();
      document.querySelectorAll(".msg-badge").forEach((b) => {
        b.textContent = unread > 99 ? "99+" : unread;
        b.classList.toggle("hidden", !unread);
      });
    } catch (_) {}
  }

  window.initAccountUi = function () {
    window.renderAccountChip();
    refreshUnread();
    clearInterval(msgTimer);
    msgTimer = setInterval(async () => {
      if (modalOpen()) {
        if (isAdmin()) await loadThreads();
        await loadThread(false);
      }
      refreshUnread();
    }, 10000);
  };
  window.stopMessagePolling = function () {
    clearInterval(msgTimer);
    closeAccountMenus();
    closeModal("modalMessages");
  };

  function renderThreads() {
    const q = $("msgSearch").value.trim().toLowerCase();
    const list = threads.filter((t) => `${t.college_code} ${t.username} ${t.full_name}`.toLowerCase().includes(q));
    $("msgThreads").innerHTML = list.length
      ? list.map((t) => `
        <button type="button" class="msg-thread-item ${t.user_id === activeThreadId ? "active" : ""}" data-uid="${t.user_id}">
          <span class="msg-thread-top"><strong>${esc(t.college_code || "")} · ${esc(t.username)}</strong>${t.unread ? `<span class="msg-count">${t.unread}</span>` : ""}</span>
          <span class="msg-thread-snippet">${t.last_body ? esc(t.last_body) : "No messages yet"}</span>
        </button>`).join("")
      : `<p class="text-sm text-muted">No matching accounts.</p>`;
  }
  async function loadThreads() {
    const res = await fetch("/api/messages/threads");
    if (!res.ok) return;
    threads = await res.json();
    renderThreads();
  }
  $("msgSearch").addEventListener("input", renderThreads);
  $("msgThreads").addEventListener("click", (e) => {
    const item = e.target.closest(".msg-thread-item");
    if (!item) return;
    activeThreadId = Number(item.dataset.uid);
    const t = threads.find((x) => x.user_id === activeThreadId);
    $("msgHeader").textContent = t ? `${t.college_code} · ${t.full_name} (${t.username})` : "Conversation";
    lastCount = -1;
    renderThreads();
    loadThread(true);
  });

  async function loadThread(forceScroll) {
    const list = $("msgList");
    if (isAdmin() && !activeThreadId) {
      list.innerHTML = `<p class="msg-empty">Select a college account to start a private conversation.</p>`;
      $("msgInput").disabled = true;
      $("msgSend").disabled = true;
      return;
    }
    $("msgInput").disabled = false;
    $("msgSend").disabled = false;
    const res = await fetch(isAdmin() ? `/api/messages?with=${activeThreadId}` : "/api/messages");
    if (!res.ok) return;
    const msgs = await res.json();
    if (msgs.length === lastCount && !forceScroll) return;
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    list.innerHTML = msgs.length
      ? msgs.map((m) => {
          const mine = m.sender_id === currentUser.user_id;
          const who = m.role === "CSU_NSRC_ADMIN" ? `CSU NSRC · ${esc(m.username)}` : esc(m.username);
          const when = new Date(m.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
          return `<div class="msg-bubble ${mine ? "mine" : ""}">${esc(m.body)}<span class="msg-meta">${mine ? "You" : who} · ${esc(when)}</span></div>`;
        }).join("")
      : `<p class="msg-empty">No messages yet. ${isAdmin() ? "Send the first one below." : "Write to CSU NSRC below. Only you and the CSU NSRC admins can see this."}</p>`;
    if (msgs.length !== lastCount && (nearBottom || forceScroll || lastCount === -1)) list.scrollTop = list.scrollHeight;
    lastCount = msgs.length;
    refreshUnread();
    if (isAdmin()) loadThreads();
  }

  window.openMessagesModal = async function () {
    closeAccountMenus();
    const admin = isAdmin();
    $("msgThreadList").classList.toggle("hidden", !admin);
    $("msgLayout").classList.toggle("msg-admin", admin);
    $("msgTitle").textContent = admin ? "Messages from Colleges" : "Message CSU NSRC";
    $("msgHeader").textContent = admin ? "Select a conversation" : "Private conversation with CSU NSRC";
    $("msgError").classList.add("hidden");
    $("msgSearch").value = "";
    activeThreadId = null;
    lastCount = -1;
    openModal("modalMessages");
    if (admin) await loadThreads();
    await loadThread(true);
    $("msgInput").focus();
  };

  async function sendMessage() {
    const input = $("msgInput");
    const body = input.value.trim();
    const err = $("msgError");
    err.classList.add("hidden");
    if (!body) return;
    $("msgSend").disabled = true;
    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, to_user_id: isAdmin() ? activeThreadId : undefined })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        err.textContent = data.error || "Could not send the message.";
        err.classList.remove("hidden");
        return;
      }
      input.value = "";
      await loadThread(true);
    } catch (_) {
      err.textContent = "Network error. Please try again.";
      err.classList.remove("hidden");
    } finally {
      $("msgSend").disabled = false;
      input.focus();
    }
  }
  $("msgForm").addEventListener("submit", (e) => { e.preventDefault(); sendMessage(); });
  $("msgInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });
})();


// --- Inventory expiration calendar (Admin-controlled) & College read-only view ---
(function setupInventoryAndExpiration() {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const WARN_DAYS = 7;

  const COLS = {
    stock: [
      { key: "item_name", label: "Relief Item", type: "text" },
      { key: "category", label: "Category", type: "text" },
      { key: "quantity_on_hand", label: "Stock on Hand", type: "num" },
      { key: "expiration_date", label: "Expiration Date", type: "date" },
      { key: "total_received", label: "Total Received", type: "num" },
      { key: "total_released", label: "Total Released", type: "num" },
      { key: "last_received_at", label: "Last Received", type: "date" },
      { key: "last_released_at", label: "Last Released", type: "date" }
    ],
    log: [
      { key: "logged_at", label: "Date", type: "date" },
      { key: "move", label: "Movement", type: "text" },
      { key: "item_name", label: "Relief Item", type: "text" },
      { key: "quantity", label: "Quantity", type: "num" },
      { key: "party", label: "Source / Recipient", type: "text" },
      { key: "recorded_by_name", label: "Recorded By", type: "text" }
    ]
  };
  const sortState = { stock: { key: "item_name", dir: "asc" }, log: { key: "logged_at", dir: "desc" } };
  let tab = "stock";
  let openCalItemId = null;
  let calViewDate = new Date();

  const fmtDate = (v) => (v ? formatPhtTimestamp(v) : "\u2014");
  const toYMD = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  function getArrivedYMD(item) {
    if (item.date_arrived) return String(item.date_arrived).slice(0, 10);
    if (item.last_received_at) return toYMD(new Date(item.last_received_at));
    return null;
  }

  function formatYMDLabel(ymd) {
    if (!ymd) return "Not Recorded";
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
  }

  function getExpiryStatus(expStr, emptyLabel = "Set Date") {
    if (!expStr) return { state: "none", days: null, label: emptyLabel };
    const [y, m, d] = expStr.split("-").map(Number);
    const exp = new Date(y, m - 1, d);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diffDays = Math.round((exp - today) / 86400000);
    const shortDate = exp.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });

    if (diffDays < 0) return { state: "expired", days: diffDays, label: shortDate };
    if (diffDays <= WARN_DAYS) return { state: "expiring", days: diffDays, label: shortDate };
    return { state: "ok", days: diffDays, label: shortDate };
  }

  function renderExpiryAlertBox(boxId, active) {
    const alertBox = $(boxId);
    if (!alertBox) return;
    if (!active) {
      alertBox.classList.add("hidden");
      return;
    }
    const alerts = [];
    dashboardData.inventory.forEach((item) => {
      const st = getExpiryStatus(item.expiration_date);
      // Show pop-up warning ONLY from 7 days before expiration up to the day it expires (diffDays 0..7).
      // Once expired (diffDays < 0), the pop-up warning is removed.
      if (st.state === "expiring") {
        const when = st.days === 0 ? "today" : `in ${st.days} day(s) (${st.label})`;
        alerts.push(`<strong>EXPIRING SOON:</strong> ${esc(item.item_name)} expires ${when}.`);
      }
    });
    if (alerts.length === 0) {
      alertBox.classList.add("hidden");
    } else {
      alertBox.innerHTML = alerts.join("<br>");
      alertBox.classList.remove("hidden");
    }
  }

  function buildAdminMiniCalendarHtml(item) {
    const y = calViewDate.getFullYear();
    const mo = calViewDate.getMonth();
    const firstDay = new Date(y, mo, 1).getDay();
    const daysInMonth = new Date(y, mo + 1, 0).getDate();
    const todayStr = toYMD(new Date());
    const st = getExpiryStatus(item.expiration_date);
    const arrivedYMD = getArrivedYMD(item);

    let cells = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]
      .map((d) => `<div class="exp-mini-dow">${d}</div>`)
      .join("");

    const totalCells = Math.ceil((firstDay + daysInMonth) / 7) * 7;
    for (let i = 0; i < totalCells; i++) {
      const d = new Date(y, mo, 1 - firstDay + i);
      const ymd = toYMD(d);
      const isBeforeArrival = arrivedYMD ? ymd < arrivedYMD : false;
      const isTarget = item.expiration_date === ymd;
      const cls = [
        "exp-mini-day",
        d.getMonth() !== mo ? "muted" : "",
        ymd === todayStr ? "today" : "",
        isBeforeArrival ? "is-disabled" : "",
        isTarget ? `exp-target ${st.state === "expiring" ? "soon" : ""}` : ""
      ].filter(Boolean).join(" ");
      cells += `<button type="button" class="${cls}" ${isBeforeArrival ? 'disabled title="Cannot pick a date before relief arrived at NSRC office"' : `data-pick-exp="${ymd}" data-item-id="${item.item_id}"`}>${d.getDate()}</button>`;
    }

    let statusNote = arrivedYMD
      ? `Arrived at NSRC: <strong>${formatYMDLabel(arrivedYMD)}</strong>. Dates before arrival are restricted.`
      : "Click any date to set expiration.";
    if (st.state === "expired") statusNote = `<span style="color:#991b1b;font-weight:700;">Expired on ${st.label}</span>` + (arrivedYMD ? `<br><span class="text-muted">Arrived: ${formatYMDLabel(arrivedYMD)}</span>` : "");
    else if (st.state === "expiring") statusNote = `<span class="text-amber" style="font-weight:700;">Warning: Expires ${st.days === 0 ? "today" : `in ${st.days} day(s)`}</span>` + (arrivedYMD ? `<br><span class="text-muted">Arrived: ${formatYMDLabel(arrivedYMD)}</span>` : "");
    else if (st.state === "ok") statusNote = `Expires on <strong>${st.label}</strong> (${st.days} days left)` + (arrivedYMD ? `<br><span class="text-muted">Arrived: ${formatYMDLabel(arrivedYMD)}</span>` : "");

    return `
      <div class="exp-popover" onclick="event.stopPropagation()">
        <div class="exp-pop-head">
          <strong>${calViewDate.toLocaleDateString([], { month: "short", year: "numeric" })}</strong>
          <div class="exp-pop-nav">
            <button type="button" data-exp-nav="-1">&lsaquo;</button>
            <button type="button" data-exp-nav="1">&rsaquo;</button>
          </div>
        </div>
        <div class="exp-mini-grid">${cells}</div>
        <div class="exp-pop-foot">${statusNote}</div>
      </div>`;
  }

  // ---- sort relief items by when they were listed (newest first by default) ----
  const phtDay = (iso) => toPhtYmd(iso);
  const phtToday = () => phtDay(new Date().toISOString());
  function listedIso(item) { return item.listed_at || item.created_at || null; }
  function listedTs(item) {
    const iso = listedIso(item);
    if (iso) {
      const parsed = parseUtcDate(iso).getTime();
      if (!Number.isNaN(parsed)) return parsed;
    }
    const a = getArrivedYMD(item);                       // older items without a saved time: use the arrival date
    return a ? Date.parse(a + "T00:00:00+08:00") : 0;
  }
  function listedCell(item, arrivedLabel) {
    const iso = listedIso(item);
    if (!iso) return `${esc(arrivedLabel)}<br><span class="text-muted text-sm">time not recorded</span>`;
    const when = formatPhtTimestamp(iso);
    const today = phtDay(iso) === phtToday() ? ' <span class="badge badge-active">Listed today</span>' : "";
    return `${esc(when)}${today}`;
  }
  function sortedAdminInventory() {
    const mode = ($("adminInvSort") || {}).value || "listed_desc";
    const list = dashboardData.inventory.slice();
    const last = (a, b, av, bv, dir) => (!av && !bv ? 0 : !av ? 1 : !bv ? -1 : dir * (av < bv ? -1 : av > bv ? 1 : 0));
    const byId = (a, b) => (b.item_id || 0) - (a.item_id || 0);
    const cmp = {
      listed_desc: (a, b) => listedTs(b) - listedTs(a) || byId(a, b),
      listed_asc: (a, b) => listedTs(a) - listedTs(b) || -byId(a, b),
      name: (a, b) => String(a.item_name).localeCompare(String(b.item_name), undefined, { sensitivity: "base" }),
      arrival_desc: (a, b) => last(a, b, getArrivedYMD(a), getArrivedYMD(b), -1) || listedTs(b) - listedTs(a),
      exp_asc: (a, b) => last(a, b, a.expiration_date, b.expiration_date, 1),
      stock_asc: (a, b) => Number(a.quantity_on_hand) - Number(b.quantity_on_hand)
    }[mode];
    const sorted = list.sort(cmp);
    const todayCount = list.filter((i) => listedIso(i) && phtDay(listedIso(i)) === phtToday()).length;
    const counter = $("adminInvCount");
    if (counter) counter.textContent = `${list.length} item${list.length === 1 ? "" : "s"} \u00b7 ${todayCount} listed today`;
    return sorted;
  }

  function renderAdminReliefInventory() {
    renderExpiryAlertBox("adminInvExpiryAlert", true);
    const invBody = $("inventoryTableBody");
    if (!invBody) return;

    if (dashboardData.inventory.length === 0) {
      invBody.innerHTML = `<tr><td colspan="8" class="text-muted">No active relief items. Click "+ Add Relief Item" to add stock.</td></tr>`;
      return;
    }

    invBody.innerHTML = sortedAdminInventory().map((item) => {
      const low = item.quantity_on_hand <= item.reorder_threshold;
      const arrivedYMD = getArrivedYMD(item);
      const arrivedLabel = formatYMDLabel(arrivedYMD);
      const exp = getExpiryStatus(item.expiration_date, "Set Expiration");
      const isOpen = openCalItemId === item.item_id;
      const trigClass = exp.state === "expired" ? "is-expired" : exp.state === "expiring" ? "is-expiring" : "";
      const warnBadge = exp.state === "expired"
        ? `<span class="badge badge-expired">Expired</span>`
        : exp.state === "expiring"
          ? `<span class="badge badge-expiring">${exp.days === 0 ? "Expires today" : `Expires in ${exp.days}d`}</span>`
          : "";

      return `
        <tr>
          <td><strong>${esc(item.item_name)}</strong></td>
          <td>${esc(item.category)}</td>
          <td>${esc(item.unit)}</td>
          <td>${item.reorder_threshold} ${esc(item.unit)}</td>
          <td>
            <strong>${item.quantity_on_hand}</strong> ${esc(item.unit)}
            ${low ? `<span class="badge badge-low">Low Stock</span>` : ""}
          </td>
          <td><span class="arrived-pill">&#128230; ${esc(arrivedLabel)}</span></td>
          <td>${listedCell(item, arrivedLabel)}</td>
          <td>
            <div class="exp-dropdown-wrap">
              <button type="button" class="exp-trigger ${trigClass}" data-exp-toggle="${item.item_id}" title="Set expiration date (restricted to on or after ${esc(arrivedLabel)})">
                &#128197; ${esc(exp.label)} &#9662;
              </button>
              ${warnBadge}
              ${isOpen ? buildAdminMiniCalendarHtml(item) : ""}
            </div>
          </td>
        </tr>`;
    }).join("");
  }

  if ($("adminInvSort")) $("adminInvSort").addEventListener("change", renderAdminReliefInventory);

  $("inventoryTableBody").addEventListener("click", async (e) => {
    const toggleBtn = e.target.closest("[data-exp-toggle]");
    if (toggleBtn) {
      e.stopPropagation();
      const id = Number(toggleBtn.dataset.expToggle);
      if (openCalItemId === id) {
        openCalItemId = null;
      } else {
        openCalItemId = id;
        const item = dashboardData.inventory.find((i) => i.item_id === id);
        const arrivedYMD = item ? getArrivedYMD(item) : null;
        if (item && item.expiration_date) {
          const [y, m] = item.expiration_date.split("-").map(Number);
          calViewDate = new Date(y, m - 1, 1);
        } else if (arrivedYMD) {
          const [y, m] = arrivedYMD.split("-").map(Number);
          calViewDate = new Date(y, m - 1, 1);
        } else {
          calViewDate = new Date();
          calViewDate.setDate(1);
        }
      }
      renderAdminReliefInventory();
      return;
    }

    const navBtn = e.target.closest("[data-exp-nav]");
    if (navBtn) {
      e.stopPropagation();
      calViewDate = new Date(calViewDate.getFullYear(), calViewDate.getMonth() + Number(navBtn.dataset.expNav), 1);
      renderAdminReliefInventory();
      return;
    }

    const pickBtn = e.target.closest("[data-pick-exp]");
    if (pickBtn) {
      e.stopPropagation();
      const itemId = Number(pickBtn.dataset.itemId);
      const pickedDate = pickBtn.dataset.pickExp;
      const targetItem = dashboardData.inventory.find((i) => i.item_id === itemId);
      const arrivedYMD = targetItem ? getArrivedYMD(targetItem) : null;

      if (arrivedYMD && pickedDate < arrivedYMD) {
        alert(`Expiration date cannot be earlier than the date the relief arrived at the NSRC office (${formatYMDLabel(arrivedYMD)}).`);
        return;
      }

      if (targetItem && targetItem._isHtmlSeed) {
        targetItem.expiration_date = pickedDate;
        openCalItemId = null;
        renderAdminReliefInventory();
        return;
      }

      const res = await fetch(`/api/inventory/${itemId}/expiration`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expiration_date: pickedDate })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert(err.error || "Could not update expiration date.");
        return;
      }
      openCalItemId = null;
      await refreshDashboard();
    }
  });

  document.addEventListener("click", (e) => {
    if (openCalItemId !== null && !e.target.closest(".exp-dropdown-wrap")) {
      openCalItemId = null;
      renderAdminReliefInventory();
    }
  });

  function compare(type, a, b, dir) {
    const empty = (v) => v === null || v === undefined || v === "";
    if (empty(a) && empty(b)) return 0;
    if (empty(a)) return 1;
    if (empty(b)) return -1;
    let r;
    if (type === "num") r = Number(a) - Number(b);
    else if (type === "date") r = Date.parse(a) - Date.parse(b);
    else r = String(a).localeCompare(String(b), undefined, { sensitivity: "base" });
    return dir === "asc" ? r : -r;
  }

  function rowsForTab() {
    const q = $("invSearch").value.trim().toLowerCase();
    if (tab === "stock") {
      return dashboardData.inventory.filter((i) => `${i.item_name} ${i.category}`.toLowerCase().includes(q));
    }
    const typeFilter = $("invTypeFilter").value;
    return dashboardData.transactions
      .map((t) => ({
        ...t,
        move: t.tx_type === "IN" ? "Received" : "Released",
        party: t.tx_type === "IN" && t.institution_name ? `${t.institution_name} \u2014 ${t.source_or_recipient}` : t.source_or_recipient
      }))
      .filter((t) => (!typeFilter || t.tx_type === typeFilter) &&
        `${t.item_name} ${t.party} ${t.recorded_by_name} ${t.move}`.toLowerCase().includes(q));
  }

  function ensureCollegeSortControl() {
    const searchEl = $("invSearch");
    if (!searchEl || !searchEl.parentElement) return null;
    let sel = $("colInvSort");
    if (!sel) {
      const wrap = document.createElement("div");
      wrap.id = "colInvSortWrap";
      wrap.style.cssText = "display:inline-flex; align-items:center; gap:0.45rem; flex-wrap:wrap;";
      wrap.innerHTML = `
        <label for="colInvSort" class="text-sm text-muted" style="margin:0; font-weight:600;">Sort by:</label>
        <select id="colInvSort" style="padding:0.4rem 0.65rem; border:1px solid var(--border, #cbd5e1); border-radius:6px; font-size:0.875rem; background:#fff;">
          <option value="listed_desc">Newest Listed First</option>
          <option value="listed_asc">Oldest Listed First</option>
          <option value="name">Item Name (A–Z)</option>
          <option value="arrival_desc">Latest Arrival Date</option>
          <option value="exp_asc">Earliest Expiration Date</option>
          <option value="stock_asc">Lowest Stock First</option>
          <option value="column">Table Column Header</option>
        </select>
      `;
      searchEl.insertAdjacentElement("afterend", wrap);
      sel = $("colInvSort");
      sel.addEventListener("change", () => renderCollegeInventory());
    }
    const wrap = $("colInvSortWrap");
    if (wrap) wrap.classList.toggle("hidden", tab !== "stock");
    return sel;
  }

  function sortCollegeStockRows(list) {
    const sel = ensureCollegeSortControl();
    const mode = sel ? sel.value : "listed_desc";
    if (mode === "column") {
      const st = sortState.stock;
      const colDef = COLS.stock.find((c) => c.key === st.key);
      return list.slice().sort((a, b) => compare(colDef.type, a[st.key], b[st.key], st.dir));
    }
    const last = (a, b, av, bv, dir) => (!av && !bv ? 0 : !av ? 1 : !bv ? -1 : dir * (av < bv ? -1 : av > bv ? 1 : 0));
    const byId = (a, b) => (b.item_id || 0) - (a.item_id || 0);
    const cmp = {
      listed_desc: (a, b) => listedTs(b) - listedTs(a) || byId(a, b),
      listed_asc: (a, b) => listedTs(a) - listedTs(b) || -byId(a, b),
      name: (a, b) => String(a.item_name).localeCompare(String(b.item_name), undefined, { sensitivity: "base" }),
      arrival_desc: (a, b) => last(a, b, getArrivedYMD(a), getArrivedYMD(b), -1) || listedTs(b) - listedTs(a),
      exp_asc: (a, b) => last(a, b, a.expiration_date, b.expiration_date, 1),
      stock_asc: (a, b) => Number(a.quantity_on_hand) - Number(b.quantity_on_hand)
    }[mode];
    return list.slice().sort(cmp);
  }

  function renderCollegeInventory() {
    renderExpiryAlertBox("invExpiryAlert", tab === "stock");
    ensureCollegeSortControl();
    const cols = COLS[tab], st = sortState[tab];
    const colDef = cols.find((c) => c.key === st.key);
    const baseRows = rowsForTab();
    const rows = tab === "stock"
      ? sortCollegeStockRows(baseRows)
      : baseRows.sort((a, b) => compare(colDef.type, a[st.key], b[st.key], st.dir));

    $("invHead").innerHTML = "<tr>" + cols.map((c) => {
      const active = c.key === st.key;
      const ind = active ? (st.dir === "asc" ? "\u25B2" : "\u25BC") : "\u2195";
      const aria = active ? (st.dir === "asc" ? "ascending" : "descending") : "none";
      return `<th aria-sort="${aria}"><button type="button" class="sort-btn" data-key="${c.key}">${c.label}<span class="sort-ind" aria-hidden="true">${ind}</span></button></th>`;
    }).join("") + "</tr>";

    const total = tab === "stock" ? dashboardData.inventory.length : dashboardData.transactions.length;
    if (tab === "stock") {
      const todayCount = dashboardData.inventory.filter((i) => listedIso(i) && phtDay(listedIso(i)) === phtToday()).length;
      $("invCount").textContent = `Showing ${rows.length} of ${total} · ${todayCount} listed today`;
    } else {
      $("invCount").textContent = `Showing ${rows.length} of ${total}`;
    }
    $("invTypeFilter").classList.toggle("hidden", tab !== "log");
    $("invNote").textContent = tab === "stock"
      ? "Stock on hand with expiration dates (set by CSU NSRC Central Admin) and dates received/released."
      : "Every receipt and release recorded under the selected event. Click a column heading to sort.";

    if (rows.length === 0) {
      $("invBody").innerHTML = `<tr><td colspan="${cols.length}" class="text-muted">${tab === "stock" ? "No relief items recorded yet." : "No received or released goods recorded for this event yet."}</td></tr>`;
      return;
    }

    $("invBody").innerHTML = rows.map((r) => {
      if (tab === "stock") {
        const low = r.quantity_on_hand <= r.reorder_threshold;
        const exp = getExpiryStatus(r.expiration_date, "Not Set");
        const pillClass = exp.state === "expired" ? "is-expired" : exp.state === "expiring" ? "is-expiring" : "";
        const warnBadge = exp.state === "expired"
          ? `<span class="badge badge-expired">Expired</span>`
          : exp.state === "expiring"
            ? `<span class="badge badge-expiring">${exp.days === 0 ? "Expires today" : `Expires in ${exp.days}d`}</span>`
            : "";

        return `<tr>
          <td><strong>${esc(r.item_name)}</strong></td>
          <td>${esc(r.category)}</td>
          <td><strong>${r.quantity_on_hand}</strong> ${esc(r.unit)} ${low ? '<span class="badge badge-low">Low Stock</span>' : ""}</td>
          <td>
            <span class="exp-readonly ${pillClass}">${esc(exp.label)}</span>
            ${warnBadge}
          </td>
          <td>${r.total_received ?? 0} ${esc(r.unit)}</td>
          <td>${r.total_released ?? 0} ${esc(r.unit)}</td>
          <td>${fmtDate(r.last_received_at)}</td>
          <td>${fmtDate(r.last_released_at)}</td>
        </tr>`;
      }
      const isIn = r.tx_type === "IN";
      return `<tr>
        <td>${fmtDate(r.logged_at)}</td>
        <td><span class="badge ${isIn ? "badge-active" : "badge-Submitted"}">${r.move}</span></td>
        <td><strong>${esc(r.item_name)}</strong></td>
        <td>${isIn ? "+" : "-"}${r.quantity} ${esc(r.unit)}</td>
        <td>${esc(r.party)}</td>
        <td>${esc(r.recorded_by_name)}</td>
      </tr>`;
    }).join("");
  }

  $("invHead").addEventListener("click", (e) => {
    const btn = e.target.closest(".sort-btn");
    if (!btn) return;
    const st = sortState[tab], key = btn.dataset.key;
    if (st.key === key) st.dir = st.dir === "asc" ? "desc" : "asc";
    else { st.key = key; st.dir = COLS[tab].find((c) => c.key === key).type === "text" ? "asc" : "desc"; }
    if (tab === "stock" && $("colInvSort")) {
      $("colInvSort").value = "column";
    }
    renderCollegeInventory();
  });

  document.querySelectorAll("[data-invtab]").forEach((b) => b.addEventListener("click", () => {
    tab = b.dataset.invtab;
    document.querySelectorAll("[data-invtab]").forEach((x) => {
      x.classList.toggle("active", x === b);
      x.setAttribute("aria-selected", x === b ? "true" : "false");
    });
    renderCollegeInventory();
  }));

  $("invSearch").addEventListener("input", renderCollegeInventory);
  $("invTypeFilter").addEventListener("change", renderCollegeInventory);

  window.renderAdminReliefInventory = renderAdminReliefInventory;
  window.renderCollegeInventory = renderCollegeInventory;
})();


// --- Summary report: preview, print / save as PDF, download CSV ---
(function setupSummaryReport() {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const fmt = (v) => (v ? new Date(v).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "\u2014");
  const num = (v) => Number(v || 0);
  const slug = (s) => String(s || "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  let report = null;

  function buildReport(inc, data) {
    const admin = currentUser.role === "CSU_NSRC_ADMIN";
    if (!inc) return null;
    const S = data.students;
    const count = (st) => S.filter((s) => s.current_status === st).length;
    const released = data.transactions.filter((t) => t.tx_type === "OUT").reduce((a, t) => a + num(t.quantity), 0)
      + S.filter((s) => s._isHtmlSeed && s.relief_status === "Released").length;
    const received = data.transactions.filter((t) => t.tx_type === "IN").reduce((a, t) => a + num(t.quantity), 0);
    const scope = admin ? "University-wide (all 7 colleges)" : `${currentUser.college_code} \u2014 ${currentUser.college_name}`;

    const meta = [
      ["Event", `${inc.title} (${inc.hazard_type})`],
      ["Event date / period", inc.incident_date || "\u2014"],
      ["Event status", inc.status],
      ["Scope", scope],
      ["Generated", new Date().toLocaleString([], { dateStyle: "long", timeStyle: "short" })],
      ["Prepared by", `${currentUser.full_name} (${currentUser.username})`]
    ];
    const kpis = [
      ["Students affected", S.length],
      ["Submitted (pending)", count("Submitted")],
      ["Received / verified", count("Received / Verified")],
      ["Action in progress", count("Action in Progress")],
      ["Assisted / sheltered", count("Assisted / Sheltered")],
      ["Resolved", count("Resolved")],
      ["In evacuation centers", S.filter((s) => s.assigned_center_id || s.center_name).length],
      ["Relief requests (students)", S.filter((s) => s.impact_type === "Needs Relief" || (s.relief_status && s.relief_status !== "None")).length],
      ["Relief units released", released],
      ["Relief units received", received]
    ];

    const sections = [];
    if (admin) {
      const st = data.college_stats;
      const sum = (k) => st.reduce((a, c) => a + num(c[k]), 0);
      sections.push({
        title: "Summary by college",
        headers: ["College", "Total affected", "Pending", "In progress", "Sheltered", "Resolved"],
        rows: st.map((c) => [`${c.college_code} \u2014 ${c.college_name}`, num(c.total_affected), num(c.submitted), num(c.in_progress), num(c.sheltered), num(c.resolved)])
          .concat([["All colleges", sum("total_affected"), sum("submitted"), sum("in_progress"), sum("sheltered"), sum("resolved")]]),
        empty: "No college data."
      });
    }
    const impacts = {};
    S.forEach((s) => { impacts[s.impact_type] = (impacts[s.impact_type] || 0) + 1; });
    sections.push({ title: "Students by impact type", headers: ["Impact / immediate need", "Students"], rows: Object.entries(impacts).sort((a, b) => b[1] - a[1]), empty: "No affected students recorded." });
    sections.push({
      title: "Affected students",
      headers: (admin ? ["College"] : []).concat(["Student ID", "Full name", "Program", "Address", "Impact", "NSRC status", "Shelter"]),
      rows: S.map((s) => (admin ? [s.college_code] : []).concat([s.student_id, s.full_name, s.program, s.address, s.impact_type, s.current_status, s.center_name || "\u2014"])),
      empty: "No affected students recorded for this event."
    });
    sections.push({
      title: "Evacuation centers",
      headers: ["Center", "Location", "Occupancy", "Status"],
      rows: data.evacuation_centers.map((c) => [c.name, c.location, `${c.current_occupancy} / ${c.max_capacity}`, c.status]),
      empty: "No evacuation centers recorded."
    });
    sections.push({
      title: "Relief goods inventory",
      headers: ["Item", "Category", "Stock on hand", "Total received", "Total released", "Last received", "Last released"],
      rows: data.inventory.map((i) => [i.item_name, i.category, `${i.quantity_on_hand} ${i.unit}`, `${num(i.total_received)} ${i.unit}`, `${num(i.total_released)} ${i.unit}`, fmt(i.last_received_at), fmt(i.last_released_at)]),
      empty: "No relief items recorded."
    });
    return { meta, kpis, sections, scope, inc, preparedBy: currentUser.full_name };
  }

  function reportHtml(r) {
    const table = (s) => `<h2>${esc(s.title)}</h2><table><thead><tr>${s.headers.map((x) => `<th>${esc(x)}</th>`).join("")}</tr></thead><tbody>` +
      (s.rows.length ? s.rows.map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")
        : `<tr><td colspan="${s.headers.length}" class="rpt-empty">${esc(s.empty)}</td></tr>`) + "</tbody></table>";
    return `<div class="rpt-head"><h1>CSU NSRC Summary Report</h1><p class="rpt-sub">Caraga State University \u2014 Centralized Incident Intake, Action Monitoring &amp; External Donation Coordination</p></div>` +
      `<table class="rpt-meta"><tbody>${r.meta.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</tbody></table>` +
      `<h2>Key figures</h2><div class="rpt-kpis">${r.kpis.map(([k, v]) => `<div class="rpt-kpi"><b>${esc(v)}</b>${esc(k)}</div>`).join("")}</div>` +
      r.sections.map(table).join("") +
      `<div class="rpt-sign"><div>Prepared by: ${esc(r.preparedBy)}</div><div>Noted by:</div></div>` +
      `<p class="rpt-foot">Generated by the CSU NSRC Tracking System. Figures reflect the database at the time of generation.</p>`;
  }

  function reportCsv(r) {
    const q = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const rows = [["CSU NSRC Summary Report"], ...r.meta, [], ["Key figures"], ...r.kpis, []];
    r.sections.forEach((s) => { rows.push([s.title], s.headers, ...(s.rows.length ? s.rows : [[s.empty]]), []); });
    return "\ufeff" + rows.map((row) => row.map(q).join(",")).join("\r\n");
  }

  function showReport() {
    const ok = !!report;
    $("reportPrintBtn").classList.toggle("hidden", !ok);
    $("reportCsvBtn").classList.toggle("hidden", !ok);
    $("reportHint").classList.toggle("hidden", !ok);
    $("reportPaper").innerHTML = ok ? reportHtml(report) : '<p class="rpt-empty">No event is selected yet. Record or choose an event first, then generate the report.</p>';
    openModal("modalReport");
  }
  window.openReportModal = function () {
    report = buildReport(allIncidents.find((i) => i.incident_id === activeIncidentId), dashboardData);
    showReport();
  };

  function downloadCsv(r) {
    const who = r.scope.startsWith("University") ? "University" : currentUser.college_code;
    const name = `CSU_NSRC_Summary_${slug(who)}_${slug(r.inc.title)}_${new Date().toISOString().slice(0, 10)}.csv`;
    const url = URL.createObjectURL(new Blob([reportCsv(r)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  $("reportCsvBtn").addEventListener("click", () => { if (report) downloadCsv(report); });

  window.openIncidentReport = async function (incidentId, mode, btn) {
    const inc = allIncidents.find((i) => i.incident_id === incidentId);
    if (!inc) return;
    const label = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "Preparing..."; }
    try {
      const res = await fetch(`/api/dashboard/${incidentId}`);
      if (!res.ok) throw new Error("fetch failed");
      const rawData = await res.json();
      const dbStudents = rawData.students || [];
      const dbIds = new Set(dbStudents.map((s) => String(s.student_id).toUpperCase()));
      let seedList = getHtmlSeedStudentsForIncident(incidentId);
      if (currentUser && currentUser.role !== "CSU_NSRC_ADMIN" && currentUser.college_code) {
        seedList = seedList.filter((s) => s.college_code === currentUser.college_code);
      }
      rawData.students = [...dbStudents, ...seedList.filter((s) => !dbIds.has(String(s.student_id).toUpperCase()))];
      if (Array.isArray(rawData.college_stats)) {
        rawData.college_stats = rawData.college_stats.map((c) => {
          const cs = rawData.students.filter((s) => s.college_code === c.college_code);
          return {
            ...c,
            total_affected: cs.length,
            submitted: cs.filter((s) => s.current_status === "Submitted").length,
            in_progress: cs.filter((s) => ["Received / Verified", "Action in Progress"].includes(s.current_status)).length,
            sheltered: cs.filter((s) => s.current_status === "Assisted / Sheltered").length,
            resolved: cs.filter((s) => s.current_status === "Resolved").length
          };
        });
      }
      const r = buildReport(inc, rawData);
      if (mode === "csv") downloadCsv(r);
      else { report = r; showReport(); }
    } catch (_) {
      alert("Could not prepare the report. Please try again.");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = label; }
    }
  };

  $("reportPrintBtn").addEventListener("click", () => {
    if (!report) return;
    const css = document.querySelector('link[rel="stylesheet"]').href;
    const doc = `<!doctype html><html><head><meta charset="utf-8"><title>CSU NSRC Summary Report</title><link rel="stylesheet" href="${css}">` +
      `<style>@page{size:A4;margin:14mm}html,body{background:#fff!important;margin:0!important;padding:0!important;display:block!important}</style></head>` +
      `<body><div class="rpt">${reportHtml(report)}</div></body></html>`;
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    frame.onload = () => {
      const w = frame.contentWindow;
      w.onafterprint = () => frame.remove();
      w.focus();
      w.print();
      setTimeout(() => frame.remove(), 120000);
    };
    document.body.appendChild(frame);
    frame.srcdoc = doc;
  });
})();


// --- Original Clean All Incidents Summary Card ---
(function setupIncidentSummary() {
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

  function render(list) {
    const active = list.filter((i) => i.status === "Active").length;
    const students = list.reduce((a, i) => a + Number(i.student_count || 0), 0);
    const html =
      `<div class="kpi-grid" style="margin-bottom:1rem">` +
      [["Total incidents", list.length], ["Active", active], ["Closed", list.length - active], ["Students affected (all events)", students]]
        .map(([l, v]) => `<div class="kpi-card"><span class="kpi-label">${l}</span><strong class="kpi-value">${v}</strong></div>`).join("") + `</div>` +
      `<div class="table-responsive"><table><thead><tr><th>Incident</th><th>Hazard type</th><th>Date / period</th><th>Affected students</th><th>Status</th><th>Report</th></tr></thead><tbody>` +
      (list.length ? list.map((i) => `<tr>
        <td><strong>${esc(i.title)}</strong>${i.incident_id === activeIncidentId ? ' <span class="badge badge-Received">Selected</span>' : ""}</td>
        <td>${esc(i.hazard_type)}</td><td>${esc(i.incident_date || "\u2014")}</td><td><strong>${i.student_count}</strong></td>
        <td><span class="badge ${i.status === "Active" ? "badge-active" : "badge-closed"}">${esc(i.status)}</span></td>
        <td><div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
          <button type="button" class="btn btn-outline btn-sm" data-inc-action="view" data-inc-id="${i.incident_id}">View / print</button>
          <button type="button" class="btn btn-gold btn-sm" data-inc-action="csv" data-inc-id="${i.incident_id}">Download CSV</button>
        </div></td></tr>`).join("")
        : `<tr><td colspan="6" class="text-muted">No incidents recorded yet.</td></tr>`) +
      `</tbody></table></div>`;
    document.querySelectorAll("[data-incident-summary]").forEach((el) => { el.innerHTML = html; });
  }

  window.refreshIncidentSummary = async function () {
    try {
      const res = await fetch("/api/incidents");
      if (res.ok) {
        const raw = await res.json();
        allIncidents = raw.map((inc) => {
          const seedCount = htmlSeedStudents.filter(
            (s) => s.incident_title.trim().toLowerCase() === inc.title.trim().toLowerCase()
          ).length;
          return { ...inc, student_count: Number(inc.student_count || 0) + seedCount };
        });
      }
    } catch (_) {}
    render(allIncidents);
  };

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-inc-action]");
    if (!btn) return;
    window.openIncidentReport(Number(btn.dataset.incId), btn.dataset.incAction, btn);
  });
})();


// --- Filter Affected Student Records (Date-Only PHT Calendar Filter + CSV Export) ---
(function setupRecordFilter() {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

  const flt = {
    dateYmd: "",
    calOpen: false,
    calMonth: new Date(2026, 11, 1) // Defaults to Dec 2026
  };

  function renderCalendar(records) {
    const calEl = $("fltCal");
    if (!calEl) return;
    if (!flt.calOpen) {
      calEl.classList.add("hidden");
      $("fltDateBtn").setAttribute("aria-expanded", "false");
      return;
    }

    const datesWithRecords = new Set(records.map((r) => r.submitted_ymd).filter(Boolean));
    const y = flt.calMonth.getFullYear();
    const mo = flt.calMonth.getMonth();
    const firstDay = new Date(y, mo, 1).getDay();
    const daysInMonth = new Date(y, mo + 1, 0).getDate();
    const totalCells = Math.ceil((firstDay + daysInMonth) / 7) * 7;

    let cells = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]
      .map((d) => `<div class="cal-dow">${d}</div>`)
      .join("");

    for (let i = 0; i < totalCells; i++) {
      const d = new Date(y, mo, 1 - firstDay + i);
      const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const hasData = datesWithRecords.has(ymd);
      const isSelected = flt.dateYmd === ymd;
      const cls = [
        "cal-day",
        d.getMonth() !== mo ? "muted" : "",
        hasData ? "has-data" : "no-data",
        isSelected ? "selected" : ""
      ].filter(Boolean).join(" ");

      cells += `<button type="button" class="${cls}" ${
        hasData
          ? `data-flt-cal-pick="${ymd}"`
          : 'disabled aria-disabled="true" title="No submitted records on this date"'
      }>${d.getDate()}</button>`;
    }

    calEl.innerHTML = `
      <div class="cal-head">
        <strong>${flt.calMonth.toLocaleDateString([], { month: "long", year: "numeric" })} (PHT)</strong>
        <div class="cal-nav">
          <button type="button" data-flt-cal-nav="-1" aria-label="Previous month">&lsaquo;</button>
          <button type="button" data-flt-cal-nav="1" aria-label="Next month">&rsaquo;</button>
        </div>
      </div>
      <div class="cal-grid">${cells}</div>
      <div class="cal-legend">
        <span><i class="cal-dot cal-dot-green"></i>Has Reports</span>
        <span><i class="cal-dot cal-dot-gray"></i>No Reports (Disabled)</span>
      </div>
      <button type="button" class="cal-clear-btn" data-flt-cal-clear="1">Show All Dates</button>
    `;
    calEl.classList.remove("hidden");
    $("fltDateBtn").setAttribute("aria-expanded", "true");
  }

  function getFilteredRecords() {
    const records = getAllUnifiedRecords();
    if (!flt.dateYmd) return records;
    return records.filter((r) => r.submitted_ymd === flt.dateYmd);
  }

  function renderFilterTable() {
    const allRecords = getAllUnifiedRecords();
    renderCalendar(allRecords);

    const rows = getFilteredRecords();
    const dateBtn = $("fltDateBtn");
    const dateLabel = $("fltDateLabel");
    if (dateBtn && dateLabel) {
      dateBtn.classList.toggle("has-date", Boolean(flt.dateYmd));
      dateLabel.innerHTML = flt.dateYmd
        ? `${new Date(flt.dateYmd + "T00:00:00").toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })} &#128197;`
        : "All dates &#128197;";
    }

    const countEl = $("fltCount");
    if (countEl) {
      countEl.textContent = `Showing ${rows.length} of ${allRecords.length} submitted record(s)`;
    }

    const tbody = $("fltBody");
    if (!tbody) return;
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" class="text-muted">No student records submitted on the selected date.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map((r) => {
      const badgeKey = r.current_status.split(" ")[0];
      const relBadge = r.relief_status === "Released"
        ? `<span class="badge badge-active">Released</span>`
        : r.relief_status === "Requested"
          ? `<span class="badge badge-Submitted">Requested</span>`
          : `<span class="badge badge-closed">None</span>`;

      return `
        <tr>
          <td class="nowrap">${esc(formatPhtTimestamp(r.submitted_at))}</td>
          <td><strong>${esc(r.incident_title)}</strong></td>
          <td><strong>${esc(r.college_code)}</strong></td>
          <td><code>${esc(r.student_id)}</code></td>
          <td><strong>${esc(r.full_name)}</strong></td>
          <td>${esc(r.program)}</td>
          <td>${esc(r.address)}</td>
          <td>${esc(r.impact_type)}</td>
          <td>${relBadge}<div class="text-sm text-muted" style="margin-top:2px;">${esc(r.relief_detail)}</div></td>
          <td><span class="badge badge-${badgeKey}">${esc(r.current_status)}</span></td>
        </tr>`;
    }).join("");
  }

  function bindEvents() {
    const btn = $("fltDateBtn");
    if (btn) {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        flt.calOpen = !flt.calOpen;
        renderCalendar(getAllUnifiedRecords());
      });
    }

    const cal = $("fltCal");
    if (cal) {
      cal.addEventListener("click", (e) => {
        e.stopPropagation();
        const nav = e.target.closest("[data-flt-cal-nav]");
        if (nav) {
          flt.calMonth = new Date(flt.calMonth.getFullYear(), flt.calMonth.getMonth() + Number(nav.dataset.fltCalNav), 1);
          renderCalendar(getAllUnifiedRecords());
          return;
        }
        const pick = e.target.closest("[data-flt-cal-pick]");
        if (pick) {
          flt.dateYmd = pick.dataset.fltCalPick;
          flt.calOpen = false;
          renderFilterTable();
          return;
        }
        if (e.target.closest("[data-flt-cal-clear]")) {
          flt.dateYmd = "";
          flt.calOpen = false;
          renderFilterTable();
        }
      });
    }

    document.addEventListener("click", (e) => {
      if (flt.calOpen && !e.target.closest("#fltDateWrap")) {
        flt.calOpen = false;
        renderCalendar(getAllUnifiedRecords());
      }
    });

    const resetBtn = $("fltReset");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        flt.dateYmd = "";
        flt.calOpen = false;
        renderFilterTable();
      });
    }

    const csvBtn = $("fltCsv");
    if (csvBtn) {
      csvBtn.addEventListener("click", () => {
        const rows = getFilteredRecords();
        const q = (v) => {
          const s = String(v ?? "");
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        const headers = [
          "Date Submitted (PHT)",
          "Incident",
          "College",
          "Student ID",
          "Full Name",
          "Program",
          "Address",
          "Boarding House",
          "Contact Number",
          "Impact / Need",
          "Relief Status",
          "Relief Details",
          "NSRC Status",
          "Shelter"
        ];
        const csvLines = [
          headers,
          ...rows.map((r) => [
            formatPhtTimestamp(r.submitted_at),
            r.incident_title,
            r.college_code,
            r.student_id,
            r.full_name,
            r.program,
            r.address,
            r.boarding_house || "",
            r.contact_number || "",
            r.impact_type,
            r.relief_status,
            r.relief_detail,
            r.current_status,
            r.center_name || ""
          ])
        ];
        const csvText = "\ufeff" + csvLines.map((line) => line.map(q).join(",")).join("\r\n");
        const suffix = flt.dateYmd ? flt.dateYmd : "All_Dates";
        const url = URL.createObjectURL(new Blob([csvText], { type: "text/csv;charset=utf-8" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = `CSU_NSRC_Filtered_Records_${suffix}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      });
    }
  }

  bindEvents();
  window.refreshRecordFilter = renderFilterTable;
})();


// --- Real-Time Philippine Standard Time (PHT) Clock ---
(function startRealtimePhtClock() {
  function formatLivePht() {
    return new Date().toLocaleString("en-US", {
      timeZone: "Asia/Manila",
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      hour12: true
    }) + " PHT";
  }

  function ensureClockBadge() {
    const sortSelect = document.getElementById("adminInvSort");
    if (sortSelect && sortSelect.parentElement && !document.getElementById("realtimePhtClock")) {
      const clockEl = document.createElement("span");
      clockEl.id = "realtimePhtClock";
      clockEl.className = "badge badge-active";
      clockEl.style.marginLeft = "0.6rem";
      clockEl.style.fontVariantNumeric = "tabular-nums";
      clockEl.textContent = formatLivePht();
      sortSelect.parentElement.appendChild(clockEl);
    }
    const colSortWrap = document.getElementById("colInvSortWrap");
    if (colSortWrap && !document.getElementById("colRealtimePhtClock")) {
      const colClockEl = document.createElement("span");
      colClockEl.id = "colRealtimePhtClock";
      colClockEl.className = "badge badge-active";
      colClockEl.style.fontVariantNumeric = "tabular-nums";
      colClockEl.textContent = formatLivePht();
      colSortWrap.appendChild(colClockEl);
    }
    document.querySelectorAll("[data-realtime-pht]").forEach((el) => {
      el.textContent = formatLivePht();
    });
  }

  setInterval(() => {
    ensureClockBadge();
    const clockEl = document.getElementById("realtimePhtClock");
    if (clockEl) clockEl.textContent = formatLivePht();
    const colClockEl = document.getElementById("colRealtimePhtClock");
    if (colClockEl) colClockEl.textContent = formatLivePht();
  }, 1000);
})();



// --- Ampayon Hazard Radar Map (Spider-Man: Brand New Day Tactical Theme) ---
(function setupAmpayonHazardMap() {
  const AMPAYON_CENTER = [8.9565, 125.5964]; // Caraga State University / Brgy. Ampayon
  let map = null;
  let layerGroup = null;
  let markersById = {};
  let currentFilter = "all";
  let selectedPinId = null;

  const AMPAYON_ZONES = [
    {
      id: "inc-ched-fire",
      kind: "recent",
      hazard: "Fire",
      title: "Fire in front CHED",
      subtitle: "Purok 1–3, Brgy. Ampayon (Across CHED Caraga)",
      date: "Dec 9–10, 2026",
      coords: [8.9554, 125.5978],
      radiusMeters: 165,
      matchTitle: "Fire in front CHED",
      notes: "Active residential & boarding house fire alert across CHED Caraga near CSU Main Gate."
    },
    {
      id: "inc-csu-campus",
      kind: "past",
      hazard: "Campus Incident",
      title: "CSU Incident",
      subtitle: "Caraga State University Main Campus, KM 7 NH1",
      date: "Nov 26, 2026",
      coords: [8.9576, 125.5952],
      radiusMeters: 210,
      matchTitle: "CSU Incident",
      notes: "Resolved campus emergency response and student medical & shelter assistance."
    },
    {
      id: "inc-ampayon-flood",
      kind: "past",
      hazard: "Flash Flood",
      title: "Ampayon Flood",
      subtitle: "Purok 5–8 Low-Lying & Creekside Zone, Brgy. Ampayon",
      date: "Jun 14, 2026 & Nov 18, 2025",
      coords: [8.9598, 125.6012],
      radiusMeters: 290,
      matchTitle: "Ampayon Flood",
      notes: "Recurring creekside & riverside flooding affecting student boarding houses."
    },
    {
      id: "evac-csu-gym",
      kind: "shelter",
      hazard: "Evacuation Center",
      title: "CSU Main Gymnasium",
      subtitle: "Primary University Evacuation & Relief Hub, Ampayon",
      date: "Open · 24/7 Safe Zone",
      coords: [8.9562, 125.5945],
      radiusMeters: 0,
      matchTitle: "",
      notes: "Designated safe zone for displaced CSU students and boarding house residents."
    }
  ];

  function buildPins() {
    const unified = typeof getAllUnifiedRecords === "function" ? getAllUnifiedRecords() : [];
    const pins = AMPAYON_ZONES.map((z) => {
      const affected = z.matchTitle
        ? unified.filter((r) => r.incident_title.trim().toLowerCase() === z.matchTitle.toLowerCase())
        : [];
      return {
        ...z,
        affectedCount: affected.length,
        colleges: [...new Set(affected.map((a) => a.college_code))].join(", ") || "All Colleges"
      };
    });

    (allIncidents || []).forEach((inc, idx) => {
      const exists = pins.some((p) => p.matchTitle && p.matchTitle.toLowerCase() === inc.title.trim().toLowerCase());
      if (!exists) {
        const offsetLat = 8.9558 + ((idx % 4) - 1.5) * 0.0014;
        const offsetLng = 125.5982 + ((idx % 3) - 1) * 0.0016;
        pins.unshift({
          id: `dyn-inc-${inc.incident_id}`,
          kind: inc.status === "Active" ? "recent" : "past",
          hazard: inc.hazard_type,
          title: inc.title,
          subtitle: `Brgy. Ampayon · ${inc.hazard_type}`,
          date: inc.incident_date || inc.status,
          coords: [offsetLat, offsetLng],
          radiusMeters: 180,
          affectedCount: Number(inc.student_count || 0),
          colleges: "University-Wide",
          notes: `Status: ${inc.status}`
        });
      }
    });

    return pins;
  }

  window.getAmpayonMapPins = buildPins;

  function makeRadarIcon(kind) {
    const cls = kind === "recent" ? "radar-recent" : kind === "past" ? "radar-past" : "radar-shelter";
    const rings = kind === "shelter" ? "" : `<span class="radar-ring"></span><span class="radar-ring delay"></span>`;
    return L.divIcon({
      className: "",
      html: `<div class="radar-marker-wrap ${cls}">${rings}<span class="radar-core"></span></div>`,
      iconSize: [48, 48],
      iconAnchor: [24, 24],
      popupAnchor: [0, -16]
    });
  }

  function ensureMap() {
    if (map || typeof L === "undefined") return;
    map = L.map("ampayonRadarMap", { zoomControl: false }).setView(AMPAYON_CENTER, 16);
    L.control.zoom({ position: "bottomleft" }).addTo(map);

    L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
      attribution: "&copy; OpenStreetMap &copy; CARTO",
      maxZoom: 19
    }).addTo(map);

    layerGroup = L.layerGroup().addTo(map);
  }

  function renderPinsAndList() {
    ensureMap();
    if (!map || !layerGroup) return;

    const q = (document.getElementById("mapPlaceSearch")?.value || "").trim().toLowerCase();
    const clearBtn = document.getElementById("mapSearchClear");
    if (clearBtn) clearBtn.classList.toggle("hidden", !q);

    const allPins = buildPins();
    const filtered = allPins.filter((p) => {
      const matchesTab = currentFilter === "all" || p.kind === currentFilter;
      const hay = `${p.title} ${p.subtitle} ${p.hazard} ${p.date} ${p.colleges}`.toLowerCase();
      return matchesTab && hay.includes(q);
    });

    layerGroup.clearLayers();
    markersById = {};

    filtered.forEach((pin) => {
      if (pin.radiusMeters > 0) {
        const color = pin.kind === "recent" ? "#e62429" : "#2563eb";
        L.circle(pin.coords, {
          radius: pin.radiusMeters,
          color,
          weight: 2,
          dashArray: pin.kind === "recent" ? "" : "6 5",
          fillColor: color,
          fillOpacity: pin.kind === "recent" ? 0.18 : 0.12
        }).addTo(layerGroup);
      }

      const statusBadge =
        pin.kind === "recent"
          ? `<span class="badge badge-low">Active Danger Pulse</span>`
          : pin.kind === "past"
            ? `<span class="badge badge-Action">Past Incident</span>`
            : `<span class="badge badge-Submitted">Safe Evacuation Hub</span>`;

      const popupHtml = `
        <div style="min-width:225px;font-family:inherit;">
          <div style="margin-bottom:5px;">${statusBadge}</div>
          <strong style="font-size:0.98rem;display:block;color:#ffffff;">${pin.title}</strong>
          <div style="font-size:0.8rem;color:#9fb3d9;margin:2px 0 6px;">${pin.subtitle}</div>
          <div style="font-size:0.8rem;color:#e2e8f0;"><strong>Window:</strong> ${pin.date}</div>
          ${pin.kind !== "shelter" ? `<div style="font-size:0.8rem;color:#e2e8f0;"><strong>Affected Students:</strong> ${pin.affectedCount} (${pin.colleges})</div>` : ""}
          <p style="font-size:0.78rem;color:#cbd5e1;margin:6px 0 0;">${pin.notes}</p>
        </div>`;

      const marker = L.marker(pin.coords, { icon: makeRadarIcon(pin.kind) })
        .bindPopup(popupHtml)
        .addTo(layerGroup);

      marker.on("click", () => {
        selectedPinId = pin.id;
        highlightCard(pin.id);
      });

      markersById[pin.id] = marker;
    });

    const listEl = document.getElementById("mapPlaceList");
    if (!listEl) return;

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="map-place-card text-sm" style="color:#9fb3d9;">No matching signals or locations in Brgy. Ampayon.</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((p) => {
        const tag =
          p.kind === "recent"
            ? `<span class="badge badge-low">Active</span>`
            : p.kind === "past"
              ? `<span class="badge badge-Action">Past</span>`
              : `<span class="badge badge-Submitted">Safe Hub</span>`;
        return `
          <div class="map-place-card ${selectedPinId === p.id ? "selected" : ""}" data-pin-id="${p.id}" onclick="focusAmpayonPin('${p.id}')">
            <div class="map-place-top">
              <span class="map-place-title">${p.title}</span>
              ${tag}
            </div>
            <div class="map-place-meta">${p.subtitle}</div>
            <div class="map-place-meta"><strong>${p.date}</strong>${p.kind !== "shelter" ? ` &middot; ${p.affectedCount} student(s)` : ""}</div>
          </div>`;
      })
      .join("");
  }

  function highlightCard(id) {
    document.querySelectorAll(".map-place-card").forEach((el) => {
      el.classList.toggle("selected", el.dataset.pinId === id);
    });
  }

  window.focusAmpayonPin = function (id) {
    const pin = buildPins().find((p) => p.id === id);
    const marker = markersById[id];
    if (!pin || !map) return;
    selectedPinId = id;
    highlightCard(id);
    map.flyTo(pin.coords, 17, { duration: 0.8 });
    if (marker) marker.openPopup();
  };

  window.resetAmpayonMap = function () {
    if (!map) return;
    selectedPinId = null;
    highlightCard(null);
    map.flyTo(AMPAYON_CENTER, 16, { duration: 0.7 });
  };

  window.setMapFilter = function (filter, btn) {
    currentFilter = filter;
    document.querySelectorAll(".map-pill").forEach((b) => b.classList.remove("active"));
    if (btn) btn.classList.add("active");
    renderPinsAndList();
  };

  window.filterMapLocations = renderPinsAndList;

  window.clearMapSearch = function () {
    const inp = document.getElementById("mapPlaceSearch");
    if (inp) inp.value = "";
    renderPinsAndList();
  };

  window.renderAmpayonRadarMap = function () {
    renderPinsAndList();
    setTimeout(() => {
      if (map) map.invalidateSize();
    }, 120);
  };
})();

// Initialize session check on load
checkSession();
