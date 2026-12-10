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
    arrived.min = today;
    if (resetValue || !arrived.value || arrived.value < today) arrived.value = today;
    if (exp) {
      exp.min = arrived.value;
      if (exp.value && exp.value < arrived.value) exp.value = "";
    }
  }
  window.prepareItemModal = () => sync(true);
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
  payload.incident_id = activeIncidentId;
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
    } catch (_) {}
  }

  const res = await fetch("/api/inventory/transactions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) {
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

  const phtDay = (iso) => toPhtYmd(iso);
  const phtToday = () => phtDay(new Date().toISOString());
  function listedIso(item) { return item.listed_at || item.created_at || null; }
  function listedTs(item) {
    const iso = listedIso(item);
    if (iso) {
      const parsed = parseUtcDate(iso).getTime();
      if (!Number.isNaN(parsed)) return parsed;
    }
    const a = getArrivedYMD(item);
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
  window.renderCollegeInventory = renderCollegeInventory;
  window.renderAdminReliefInventory = renderAdminReliefInventory;
})();


// --- Incident Summary Report (view, print, Save as PDF, download CSV) ---
(function setupSummaryReport() {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const fmt = (v) => (v ? formatPhtTimestamp(v) : "\u2014");
  const isAdmin = () => currentUser && currentUser.role === "CSU_NSRC_ADMIN";
  let lastReport = null;

  function buildReportHtml(d) {
    const inc = d.incident;
    const scope = isAdmin() ? "All 7 CSU Colleges" : `${currentUser.college_code} \u2014 ${currentUser.college_name}`;
    const byStatus = (s) => d.students.filter((r) => r.current_status === s).length;
    const totalIn = d.transactions.filter((t) => t.tx_type === "IN").reduce((a, b) => a + b.quantity, 0);
    const totalOut = d.transactions.filter((t) => t.tx_type === "OUT").reduce((a, b) => a + b.quantity, 0);

    const kpis = [
      ["Affected Students", d.students.length],
      ["Action in Progress", byStatus("Received / Verified") + byStatus("Action in Progress")],
      ["Assisted / Sheltered", byStatus("Assisted / Sheltered")],
      ["Resolved", byStatus("Resolved")],
      ["Relief Units Released", totalOut]
    ].map(([l, v]) => `<div class="rpt-kpi"><b>${v}</b><span>${esc(l)}</span></div>`).join("");

    const collegeSection = isAdmin() ? `<h2>Breakdown by College</h2><table>
      <thead><tr><th>College</th><th>Affected</th><th>Submitted</th><th>In Progress</th><th>Sheltered</th><th>Resolved</th></tr></thead>
      <tbody>${d.college_stats.map((c) => `<tr><td><strong>${esc(c.college_code)}</strong> \u2014 ${esc(c.college_name)}</td><td>${c.total_affected}</td><td>${c.submitted}</td><td>${c.in_progress}</td><td>${c.sheltered}</td><td>${c.resolved}</td></tr>`).join("")}</tbody>
    </table>` : "";

    const studentRows = d.students.length
      ? d.students.map((s, i) => `<tr><td>${i + 1}</td><td>${esc(s.college_code)}</td><td>${esc(s.student_id)}</td><td>${esc(s.full_name)}</td><td>${esc(s.program)}</td><td>${esc(s.address)}${s.boarding_house ? " (" + esc(s.boarding_house) + ")" : ""}</td><td>${esc(s.impact_type)}</td><td>${esc(s.current_status)}</td><td>${esc(s.center_name || "\u2014")}</td></tr>`).join("")
      : `<tr><td colspan="9" class="rpt-empty">No affected student records for this incident.</td></tr>`;

    const centerRows = d.evacuation_centers.length
      ? d.evacuation_centers.map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(c.location)}</td><td>${c.current_occupancy} / ${c.max_capacity}</td><td>${esc(c.status)}</td></tr>`).join("")
      : `<tr><td colspan="4" class="rpt-empty">No evacuation centers recorded.</td></tr>`;

    const txRows = d.transactions.length
      ? d.transactions.map((t) => `<tr><td>${fmt(t.logged_at)}</td><td>${t.tx_type === "IN" ? "Received (IN)" : "Released (OUT)"}</td><td>${esc(t.item_name)}</td><td>${t.tx_type === "IN" ? "+" : "-"}${t.quantity} ${esc(t.unit)}</td><td>${esc(t.tx_type === "IN" && t.institution_name ? t.institution_name + " \u2014 " + t.source_or_recipient : t.source_or_recipient)}</td><td>${esc(t.recorded_by_name)}</td></tr>`).join("")
      : `<tr><td colspan="6" class="rpt-empty">No relief goods movements recorded for this incident.</td></tr>`;

    return `
      <div class="rpt-head">
        <h1>CARAGA STATE UNIVERSITY &mdash; NSRC</h1>
        <p class="rpt-sub">National Service Reserve Corps &middot; Incident Summary Report</p>
      </div>
      <table class="rpt-meta">
        <tr><td>Incident</td><td><strong>${esc(inc.title)}</strong> (${esc(inc.hazard_type)}) &mdash; ${esc(inc.status)}</td></tr>
        <tr><td>Incident Date</td><td>${esc(inc.incident_date || "Not specified")}</td></tr>
        <tr><td>Scope</td><td>${esc(scope)}</td></tr>
        <tr><td>Generated</td><td>${esc(fmt(d.generated_at))} &middot; Prepared by ${esc(currentUser.full_name || currentUser.username)}</td></tr>
      </table>
      <h2>Key Figures</h2>
      <div class="rpt-kpis">${kpis}</div>
      ${collegeSection}
      <h2>Affected Student Records (${d.students.length})</h2>
      <table>
        <thead><tr><th>#</th><th>College</th><th>Student ID</th><th>Full Name</th><th>Program</th><th>Address / Boarding House</th><th>Impact</th><th>Status</th><th>Shelter</th></tr></thead>
        <tbody>${studentRows}</tbody>
      </table>
      <h2>Evacuation Centers</h2>
      <table>
        <thead><tr><th>Center</th><th>Location</th><th>Occupancy</th><th>Status</th></tr></thead>
        <tbody>${centerRows}</tbody>
      </table>
      <h2>Relief Goods Received &amp; Released (Received: ${totalIn} &middot; Released: ${totalOut})</h2>
      <table>
        <thead><tr><th>Date</th><th>Movement</th><th>Relief Item</th><th>Quantity</th><th>Source / Recipient</th><th>Recorded By</th></tr></thead>
        <tbody>${txRows}</tbody>
      </table>
      <div class="rpt-sign">
        <div>Prepared by: <strong>${esc(currentUser.full_name || currentUser.username)}</strong></div>
        <div>Noted by: CSU NSRC Coordinator</div>
      </div>
      <p class="rpt-foot">Generated from the CSU NSRC Centralized Disaster &amp; Relief Tracking System.</p>`;
  }

  function printReport() {
    if (!lastReport) return;
    const css = Array.from(document.styleSheets).map((s) => {
      try { return Array.from(s.cssRules).map((r) => r.cssText).join("\n"); } catch (_) { return ""; }
    }).join("\n");
    const win = window.open("", "_blank", "width=920,height=720");
    if (!win) { alert("Please allow pop-ups to print or save the report as a PDF."); return; }
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(lastReport.incident.title)} - Summary Report</title><style>${css}
      body{background:#fff;padding:18px;margin:0} @page{size:A4 portrait;margin:14mm}</style></head><body><div class="rpt">${$("reportPaper").innerHTML}</div></body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); }, 250);
  }

  function downloadCsv() {
    if (!lastReport) return;
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [
      ["Incident", lastReport.incident.title, "Hazard", lastReport.incident.hazard_type, "Status", lastReport.incident.status, "Date", lastReport.incident.incident_date || ""],
      [],
      ["College", "Student ID", "Full Name", "Program", "Address", "Boarding House", "Contact", "Impact", "NSRC Status", "Assigned Shelter"],
      ...lastReport.students.map((s) => [s.college_code, s.student_id, s.full_name, s.program, s.address, s.boarding_house || "", s.contact_number || "", s.impact_type, s.current_status, s.center_name || ""]),
      [],
      ["Date", "Movement", "Relief Item", "Quantity", "Unit", "Source / Recipient", "Recorded By"],
      ...lastReport.transactions.map((t) => [t.logged_at, t.tx_type, t.item_name, t.quantity, t.unit, t.institution_name ? `${t.institution_name} - ${t.source_or_recipient}` : t.source_or_recipient, t.recorded_by_name])
    ];
    const csv = "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `${lastReport.incident.title.replace(/[^a-z0-9_-]+/gi, "_")}_Summary_Report.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  window.openReportModal = async function (incidentId) {
    const id = incidentId || activeIncidentId;
    if (!id) { alert("No incident is selected yet."); return; }
    $("reportPaper").innerHTML = `<p class="text-muted">Preparing report...</p>`;
    openModal("modalReport");
    const res = await fetch(`/api/report/${id}`);
    if (!res.ok) { $("reportPaper").innerHTML = `<p class="error-box">Could not load the report.</p>`; return; }
    lastReport = await res.json();
    const seedForInc = getHtmlSeedStudentsForIncident(id);
    if (seedForInc.length > 0) {
      const existingIds = new Set((lastReport.students || []).map((s) => String(s.student_id).toUpperCase()));
      let extra = seedForInc.filter((s) => !existingIds.has(String(s.student_id).toUpperCase()));
      if (!isAdmin() && currentUser && currentUser.college_code) {
        extra = extra.filter((s) => s.college_code === currentUser.college_code);
      }
      lastReport.students = [...(lastReport.students || []), ...extra];
      if (Array.isArray(lastReport.college_stats)) {
        lastReport.college_stats = lastReport.college_stats.map((c) => {
          const colList = lastReport.students.filter((s) => s.college_code === c.college_code);
          return {
            ...c,
            total_affected: colList.length,
            submitted: colList.filter((s) => s.current_status === "Submitted").length,
            in_progress: colList.filter((s) => ["Received / Verified", "Action in Progress"].includes(s.current_status)).length,
            sheltered: colList.filter((s) => s.current_status === "Assisted / Sheltered").length,
            resolved: colList.filter((s) => s.current_status === "Resolved").length
          };
        });
      }
    }
    $("reportPaper").innerHTML = buildReportHtml(lastReport);
  };

  $("reportPrintBtn").addEventListener("click", printReport);
  $("reportCsvBtn").addEventListener("click", downloadCsv);

  // --- Original Clean All Incidents Summary Table ---
  window.refreshIncidentSummary = function () {
    const boxes = document.querySelectorAll("[data-incident-summary]");
    if (!boxes.length) return;
    if (!allIncidents || allIncidents.length === 0) {
      boxes.forEach((b) => (b.innerHTML = `<p class="text-muted text-sm">No incidents recorded yet.</p>`));
      return;
    }

    const html = `
      <div class="table-responsive">
        <table>
          <thead>
            <tr>
              <th>Incident</th>
              <th>Hazard</th>
              <th>Date / Period</th>
              <th>Affected Students</th>
              <th>Status</th>
              <th>Summary Report</th>
            </tr>
          </thead>
          <tbody>
            ${allIncidents.map((inc) => `
              <tr>
                <td><strong>${esc(inc.title)}</strong></td>
                <td>${esc(inc.hazard_type)}</td>
                <td>${esc(inc.incident_date || "\u2014")}</td>
                <td><strong>${inc.student_count}</strong></td>
                <td><span class="badge ${inc.status === "Active" ? "badge-active" : "badge-closed"}">${esc(inc.status)}</span></td>
                <td><button type="button" class="btn btn-primary btn-sm" onclick="openReportModal(${inc.incident_id})">View / Print / PDF</button></td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>`;
    boxes.forEach((b) => (b.innerHTML = html));
  };
})();


// --- Date-Only Record Filter + PHT Calendar + CSV Export ---
(function setupRecordFilter() {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const DOW = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

  let selectedDate = "";
  let calOpen = false;
  let viewYear = 2026;
  let viewMonth = 11; // December 2026 (0-indexed)

  function getActiveDateSet() {
    const set = new Set();
    getAllUnifiedRecords().forEach((r) => {
      if (r.submitted_ymd) set.add(r.submitted_ymd);
    });
    return set;
  }

  function formatSelectedDateLabel(ymd) {
    if (!ymd) return "All dates &#128197;";
    const [y, m, d] = ymd.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) + " &#10005;";
  }

  function renderCalendar() {
    const pop = $("fltCal");
    if (!pop) return;
    const activeDates = getActiveDateSet();
    const firstDow = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const totalCells = Math.ceil((firstDow + daysInMonth) / 7) * 7;

    let gridHtml = DOW.map((d) => `<div class="cal-dow">${d}</div>`).join("");
    for (let i = 0; i < totalCells; i++) {
      const dt = new Date(viewYear, viewMonth, 1 - firstDow + i);
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, "0");
      const day = String(dt.getDate()).padStart(2, "0");
      const ymd = `${y}-${m}-${day}`;
      const isCurrentMonth = dt.getMonth() === viewMonth;
      const hasData = activeDates.has(ymd);
      const isSel = selectedDate === ymd;

      if (hasData) {
        gridHtml += `<button type="button" class="cal-day has-data ${isCurrentMonth ? "" : "muted"} ${isSel ? "selected" : ""}" data-pick-date="${ymd}" title="Filter records for ${ymd}">${dt.getDate()}</button>`;
      } else {
        gridHtml += `<button type="button" class="cal-day no-data ${isCurrentMonth ? "" : "muted"}" disabled title="No records submitted on ${ymd}">${dt.getDate()}</button>`;
      }
    }

    pop.innerHTML = `
      <div class="cal-head">
        <strong>${MONTHS[viewMonth]} ${viewYear}</strong>
        <div class="cal-nav">
          <button type="button" data-cal-nav="-1" title="Previous month">&lsaquo;</button>
          <button type="button" data-cal-nav="1" title="Next month">&rsaquo;</button>
        </div>
      </div>
      <div class="cal-grid">${gridHtml}</div>
      <div class="cal-legend">
        <span><span class="cal-dot cal-dot-green"></span>Has records</span>
        <span><span class="cal-dot cal-dot-gray"></span>No records</span>
      </div>
      ${selectedDate ? `<button type="button" class="cal-clear-btn" data-cal-clear="1">Show All Dates</button>` : ""}
    `;
  }

  function getFilteredRecords() {
    const all = getAllUnifiedRecords();
    if (!selectedDate) return all;
    return all.filter((r) => r.submitted_ymd === selectedDate);
  }

  function renderTable() {
    const body = $("fltBody");
    const countEl = $("fltCount");
    const dateBtn = $("fltDateBtn");
    const dateLabel = $("fltDateLabel");
    if (!body) return;

    const all = getAllUnifiedRecords();
    const rows = getFilteredRecords();

    if (dateBtn && dateLabel) {
      dateBtn.classList.toggle("has-date", Boolean(selectedDate));
      dateLabel.innerHTML = formatSelectedDateLabel(selectedDate);
    }

    if (countEl) {
      countEl.textContent = selectedDate
        ? `Showing ${rows.length} of ${all.length} records (${selectedDate} PHT)`
        : `Showing all ${all.length} submitted records`;
    }

    if (rows.length === 0) {
      body.innerHTML = `<tr><td colspan="10" class="text-muted">No affected student records found for the selected date.</td></tr>`;
      return;
    }

    body.innerHTML = rows.map((r) => {
      const badgeKey = (r.current_status || "Submitted").split(" ")[0];
      return `
        <tr>
          <td class="nowrap">${esc(formatPhtTimestamp(r.submitted_at))}</td>
          <td><strong>${esc(r.incident_title)}</strong></td>
          <td><strong>${esc(r.college_code)}</strong></td>
          <td><code>${esc(r.student_id)}</code></td>
          <td><strong>${esc(r.full_name)}</strong></td>
          <td>${esc(r.program)}</td>
          <td>${esc(r.address)}${r.boarding_house ? ` <span class="text-muted">(${esc(r.boarding_house)})</span>` : ""}</td>
          <td>${esc(r.impact_type)}</td>
          <td>${esc(r.relief_detail || "No relief requested")}</td>
          <td><span class="badge badge-${badgeKey}">${esc(r.current_status)}</span></td>
        </tr>`;
    }).join("");
  }

  function downloadFilteredCsv() {
    const rows = getFilteredRecords();
    if (rows.length === 0) {
      alert("No records to download for the current filter.");
      return;
    }
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csvRows = [
      ["Submitted Date & Time (PHT)", "Incident", "College", "Student ID", "Full Name", "Program", "Address", "Boarding House", "Contact", "Impact", "Relief Goods", "NSRC Status", "Assigned Shelter"],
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
        r.relief_detail || "No relief requested",
        r.current_status,
        r.center_name || ""
      ])
    ];
    const csv = "\uFEFF" + csvRows.map((row) => row.map(cell).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const suffix = selectedDate ? selectedDate : "All_Dates";
    a.download = `CSU_NSRC_Student_Records_${suffix}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const dateBtn = $("fltDateBtn");
  const calPop = $("fltCal");
  const resetBtn = $("fltReset");
  const csvBtn = $("fltCsv");

  if (dateBtn && calPop) {
    dateBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      calOpen = !calOpen;
      dateBtn.setAttribute("aria-expanded", calOpen ? "true" : "false");
      if (calOpen) {
        if (selectedDate) {
          const [y, m] = selectedDate.split("-").map(Number);
          viewYear = y;
          viewMonth = m - 1;
        }
        renderCalendar();
      }
      calPop.classList.toggle("hidden", !calOpen);
    });

    calPop.addEventListener("click", (e) => {
      e.stopPropagation();
      const nav = e.target.closest("[data-cal-nav]");
      if (nav) {
        const dt = new Date(viewYear, viewMonth + Number(nav.dataset.calNav), 1);
        viewYear = dt.getFullYear();
        viewMonth = dt.getMonth();
        renderCalendar();
        return;
      }
      const pick = e.target.closest("[data-pick-date]");
      if (pick) {
        selectedDate = pick.dataset.pickDate;
        calOpen = false;
        calPop.classList.add("hidden");
        dateBtn.setAttribute("aria-expanded", "false");
        renderTable();
        return;
      }
      const clr = e.target.closest("[data-cal-clear]");
      if (clr) {
        selectedDate = "";
        calOpen = false;
        calPop.classList.add("hidden");
        dateBtn.setAttribute("aria-expanded", "false");
        renderTable();
      }
    });

    document.addEventListener("click", (e) => {
      if (calOpen && !e.target.closest("#fltDateWrap")) {
        calOpen = false;
        calPop.classList.add("hidden");
        dateBtn.setAttribute("aria-expanded", "false");
      }
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      selectedDate = "";
      calOpen = false;
      if (calPop) calPop.classList.add("hidden");
      if (dateBtn) dateBtn.setAttribute("aria-expanded", "false");
      renderTable();
    });
  }

  if (csvBtn) {
    csvBtn.addEventListener("click", downloadFilteredCsv);
  }

  window.refreshRecordFilter = function () {
    renderTable();
    if (calOpen) renderCalendar();
  };
})();


// --- Ampayon Hazard Radar Map (CSU NSRC Command Theme + OpenStreetMap Tiles) ---
(function setupAmpayonHazardMap() {
  const AMPAYON_CENTER = [8.9565, 125.5975];
  const ZONE_COORDS = {
    "Fire in front CHED": [8.9554, 125.5982],
    "CSU Incident": [8.9568, 125.5964],
    "Ampayon Flood": [8.9582, 125.6001]
  };

  let map = null;
  let layerGroup = null;
  let currentFilter = "all";
  let selectedPinId = null;

  function buildPins() {
    const records = getAllUnifiedRecords();
    const byTitle = {};
    records.forEach((r) => {
      const k = r.incident_title.trim();
      if (!byTitle[k]) byTitle[k] = [];
      byTitle[k].push(r);
    });

    const pins = [];

    // 1. Recent / Active Incident: Fire in front CHED
    const chedList = byTitle["Fire in front CHED"] || [];
    pins.push({
      id: "pin-ched-fire",
      kind: "recent",
      badgeText: "Active",
      title: "Fire in front CHED",
      subtitle: "Purok 1–3, Brgy. Ampayon (Across CHED Caraga)",
      date: "Dec 9–10, 2026",
      coords: ZONE_COORDS["Fire in front CHED"],
      radiusMeters: 95,
      affectedCount: chedList.length,
      colleges: [...new Set(chedList.map((r) => r.college_code))].join(", ") || "CCIS, CEGS, CHASS, COFES",
      notes: "Active boarding house fire monitoring zone along Maharlika Highway across CHED Caraga."
    });

    // 2. Past Incident: CSU Incident
    const csuList = byTitle["CSU Incident"] || [];
    pins.push({
      id: "pin-csu-incident",
      kind: "past",
      badgeText: "Past",
      title: "CSU Incident",
      subtitle: "Caraga State University Main Campus, KM 7 NH1",
      date: "Nov 26, 2026",
      coords: ZONE_COORDS["CSU Incident"],
      radiusMeters: 110,
      affectedCount: csuList.length,
      colleges: [...new Set(csuList.map((r) => r.college_code))].join(", ") || "CEGS, CMNS, CHASS, COFES",
      notes: "Past campus-vicinity emergency response; all student cases resolved."
    });

    // 3. Past Incident: Ampayon Flood
    const floodList = byTitle["Ampayon Flood"] || [];
    pins.push({
      id: "pin-ampayon-flood",
      kind: "past",
      badgeText: "Past",
      title: "Ampayon Flood",
      subtitle: "Purok 5–8 Low-Lying & Creekside Zone, Brgy. Ampayon",
      date: "Jun 14, 2026 & Nov 18, 2025",
      coords: ZONE_COORDS["Ampayon Flood"],
      radiusMeters: 135,
      affectedCount: floodList.length,
      colleges: [...new Set(floodList.map((r) => r.college_code))].join(", ") || "CAA, CED, CCIS",
      notes: "Recurring flood-prone residential & boarding house zone in Brgy. Ampayon."
    });

    // 4. Safe Zone / Evacuation Hub: CSU Main Gymnasium
    pins.push({
      id: "pin-csu-gym",
      kind: "shelter",
      badgeText: "Safe Hub",
      title: "CSU Main Gymnasium",
      subtitle: "Primary University Evacuation & Relief Hub, Ampayon",
      date: "Open · 24/7 Safe Zone",
      coords: [8.9547, 125.5966],
      radiusMeters: 0,
      affectedCount: 0,
      colleges: "All 7 CSU Colleges",
      notes: "Designated evacuation center and NSRC relief distribution staging area."
    });

    // Include any newly recorded incidents created by Admin
    (allIncidents || []).forEach((inc, idx) => {
      const exists = pins.some((p) => p.title.toLowerCase() === inc.title.trim().toLowerCase());
      if (!exists) {
        const isRecent = inc.status === "Active";
        pins.push({
          id: `pin-inc-${inc.incident_id}`,
          kind: isRecent ? "recent" : "past",
          badgeText: isRecent ? "Active" : "Past",
          title: inc.title,
          subtitle: `${inc.hazard_type} · Brgy. Ampayon / CSU Sector`,
          date: inc.incident_date || "Recorded Event",
          coords: [AMPAYON_CENTER[0] + (idx % 2 === 0 ? 0.0012 : -0.0012), AMPAYON_CENTER[1] + 0.0014],
          radiusMeters: 90,
          affectedCount: inc.student_count || 0,
          colleges: "CSU NSRC Monitored",
          notes: `${inc.hazard_type} incident logged in CSU NSRC Tracking System.`
        });
      }
    });

    return pins;
  }

  window.getAmpayonMapPins = buildPins;

  function ensureMap() {
    if (map || typeof L === "undefined") return;
    map = L.map("ampayonRadarMap", { zoomControl: false }).setView(AMPAYON_CENTER, 16);
    L.control.zoom({ position: "bottomleft" }).addTo(map);

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19
    }).addTo(map);

    layerGroup = L.layerGroup().addTo(map);
  }

  function createRadarIcon(kind) {
    const rings = kind === "shelter" ? "" : `<span class="radar-ring"></span><span class="radar-ring delay"></span>`;
    return L.divIcon({
      className: "",
      iconSize: [48, 48],
      iconAnchor: [24, 24],
      popupAnchor: [0, -18],
      html: `<div class="radar-marker-wrap radar-${kind}">${rings}<span class="radar-core"></span></div>`
    });
  }

  function renderPinsAndList() {
    const listEl = document.getElementById("mapPlaceList");
    const searchEl = document.getElementById("mapPlaceSearch");
    const clearBtn = document.getElementById("mapSearchClear");
    if (!listEl) return;

    const q = (searchEl ? searchEl.value : "").trim().toLowerCase();
    if (clearBtn) clearBtn.classList.toggle("hidden", !q);

    const pins = buildPins().filter((p) => {
      const matchFilter = currentFilter === "all" || p.kind === currentFilter;
      const matchSearch = !q || `${p.title} ${p.subtitle} ${p.colleges} ${p.notes} ${p.date}`.toLowerCase().includes(q);
      return matchFilter && matchSearch;
    });

    if (layerGroup) layerGroup.clearLayers();
    const markersById = {};

    pins.forEach((pin) => {
      if (!layerGroup) return;

      if (pin.radiusMeters > 0) {
        const color = pin.kind === "recent" ? "#dc2626" : "#2563eb";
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
            : `<span class="badge badge-active">Safe Evacuation Hub</span>`;

      const popupHtml = `
        <div style="min-width:225px;font-family:inherit;">
          <div style="margin-bottom:5px;">${statusBadge}</div>
          <strong style="font-size:0.98rem;display:block;color:#ffffff;">${pin.title}</strong>
          <div style="font-size:0.8rem;color:#bbf7d0;margin:2px 0 6px;">${pin.subtitle}</div>
          <div style="font-size:0.8rem;color:#ecfdf5;"><strong>Window:</strong> ${pin.date}</div>
          ${pin.kind !== "shelter" ? `<div style="font-size:0.8rem;color:#ecfdf5;"><strong>Affected Students:</strong> ${pin.affectedCount} (${pin.colleges})</div>` : ""}
          <p style="font-size:0.78rem;color:#dcfce7;margin:6px 0 0;">${pin.notes}</p>
        </div>`;

      const marker = L.marker(pin.coords, { icon: createRadarIcon(pin.kind) })
        .bindPopup(popupHtml)
        .addTo(layerGroup);

      marker.on("click", () => {
        selectedPinId = pin.id;
        highlightCard(pin.id);
      });

      markersById[pin.id] = marker;
    });

    if (pins.length === 0) {
      listEl.innerHTML = `<div class="map-place-card"><span class="text-sm text-muted">No matching Ampayon locations or incidents.</span></div>`;
      return;
    }

    listEl.innerHTML = pins
      .map((p) => {
        const badgeCls =
          p.kind === "recent" ? "badge-low" : p.kind === "past" ? "badge-Action" : "badge-active";
        return `
        <div class="map-place-card ${selectedPinId === p.id ? "selected" : ""}" data-pin-id="${p.id}">
          <div class="map-place-top">
            <span class="map-place-title">${p.title}</span>
            <span class="badge ${badgeCls}">${p.badgeText}</span>
          </div>
          <div class="map-place-meta">${p.subtitle}</div>
          <div class="map-place-meta"><strong>${p.date}</strong>${p.kind !== "shelter" ? ` &middot; ${p.affectedCount} student(s)` : ""}</div>
        </div>`;
      })
      .join("");

    listEl.querySelectorAll(".map-place-card[data-pin-id]").forEach((card) => {
      card.addEventListener("click", () => {
        const id = card.dataset.pinId;
        const pin = pins.find((x) => x.id === id);
        if (!pin || !map) return;
        selectedPinId = id;
        highlightCard(id);
        map.flyTo(pin.coords, 17, { duration: 0.7 });
        if (markersById[id]) markersById[id].openPopup();
      });
    });
  }

  function highlightCard(id) {
    document.querySelectorAll(".map-place-card").forEach((c) => {
      c.classList.toggle("selected", c.dataset.pinId === id);
    });
  }

  window.setMapFilter = function (filter, btn) {
    currentFilter = filter;
    document.querySelectorAll(".map-pill").forEach((b) => b.classList.toggle("active", b === btn));
    renderPinsAndList();
  };

  window.filterMapLocations = function () {
    renderPinsAndList();
  };

  window.clearMapSearch = function () {
    const input = document.getElementById("mapPlaceSearch");
    if (input) input.value = "";
    renderPinsAndList();
  };

  window.resetAmpayonMap = function () {
    selectedPinId = null;
    if (map) {
      map.closePopup();
      map.flyTo(AMPAYON_CENTER, 16, { duration: 0.7 });
    }
    renderPinsAndList();
  };

  window.renderAmpayonRadarMap = function () {
    ensureMap();
    renderPinsAndList();
    if (map) {
      setTimeout(() => map.invalidateSize(), 120);
    }
  };
})();


// Boot application
checkSession();
