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


async function deleteIncidentById(incidentId) {
  if (!confirm("Permanently delete this incident and its linked records?")) return;
  const res = await fetch(`/api/incidents/${incidentId}`, { method: "DELETE" });
  if (res.ok) {
    if (activeIncidentId === incidentId) activeIncidentId = null;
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
  const allSeedForEvent = getHtmlSeedStudentsForIncident(activeIncidentId);
  const allExtraSeed = allSeedForEvent.filter((s) => !dbStudentIds.has(String(s.student_id).toUpperCase()));
  const mergedAllEventStudents = [...dbStudents, ...allExtraSeed];

  // Recompute per-college stats across ALL 7 colleges using backend college_stats + HTML-seeded counts
  if (Array.isArray(dashboardData.college_stats)) {
    dashboardData.college_stats = dashboardData.college_stats.map((c) => {
      const seedColStudents = allExtraSeed.filter((s) => s.college_code === c.college_code);
      if (currentUser && currentUser.role === "CSU_NSRC_ADMIN") {
        const colStudents = mergedAllEventStudents.filter((s) => s.college_code === c.college_code);
        return {
          ...c,
          total_affected: colStudents.length,
          submitted: colStudents.filter((s) => s.current_status === "Submitted").length,
          in_progress: colStudents.filter((s) => ["Received / Verified", "Action in Progress"].includes(s.current_status)).length,
          sheltered: colStudents.filter((s) => s.current_status === "Assisted / Sheltered").length,
          resolved: colStudents.filter((s) => s.current_status === "Resolved").length
        };
      } else {
        // For College Focal users, backend college_stats already holds exact DB counts per college;
        // add any HTML-only seeded records for that college without exposing other colleges' student details.
        return {
          ...c,
          total_affected: Number(c.total_affected || 0) + seedColStudents.length,
          submitted: Number(c.submitted || 0) + seedColStudents.filter((s) => s.current_status === "Submitted").length,
          in_progress: Number(c.in_progress || 0) + seedColStudents.filter((s) => ["Received / Verified", "Action in Progress"].includes(s.current_status)).length,
          sheltered: Number(c.sheltered || 0) + seedColStudents.filter((s) => s.current_status === "Assisted / Sheltered").length,
          resolved: Number(c.resolved || 0) + seedColStudents.filter((s) => s.current_status === "Resolved").length
        };
      }
    });
  }

  // Keep dashboardData.students scoped strictly to the logged-in college for College Focal users
  if (currentUser && currentUser.role !== "CSU_NSRC_ADMIN" && currentUser.college_code) {
    dashboardData.students = mergedAllEventStudents.filter((s) => s.college_code === currentUser.college_code);
  } else {
    dashboardData.students = mergedAllEventStudents;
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
  if (currentAdminView === "hazard-map" && window.renderAmpayonRadarMap) {
    window.renderAmpayonRadarMap();
  }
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
    tbody.innerHTML = `<tr><td colspan="7" class="text-muted">No calamity or incident events recorded yet. Click "+ Record New Incident" to create one.</td></tr>`;
    return;
  }

  tbody.innerHTML = allIncidents
    .map((inc) => {
      const hasCoords = inc.latitude != null && inc.longitude != null;
      const coordText = hasCoords ? `${Number(inc.latitude).toFixed(5)}, ${Number(inc.longitude).toFixed(5)}` : "";
      const locHtml = inc.location_name
        ? `<div>${inc.location_name}</div>${coordText ? `<small class="text-muted">${coordText}</small>` : ""}`
        : coordText || "—";

      return `
      <tr>
        <td><strong>${inc.title}</strong></td>
        <td>${inc.hazard_type}</td>
        <td>${locHtml}</td>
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
            <button class="btn btn-ghost btn-sm" style="color:#b91c1c;" onclick="deleteIncidentById(${inc.incident_id})">Delete</button>
          </div>
        </td>
      </tr>`;
    })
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

  const allCollegesGrid = document.getElementById("collegePortalAllCollegesGrid");
  if (allCollegesGrid && Array.isArray(dashboardData.college_stats)) {
    allCollegesGrid.innerHTML = dashboardData.college_stats
      .map((c) => {
        const isOwn = c.college_code === currentUser.college_code;
        return `
        <div class="college-box readonly-box${isOwn ? " own-college" : ""}">
          <strong>${c.college_code}${isOwn ? " (You)" : ""}</strong>
          <small>${c.college_name}</small>
          <div class="count">${c.total_affected}</div>
          <span class="text-sm text-muted">${c.total_affected === 1 ? "1 report" : `${c.total_affected} reports`}</span>
        </div>`;
      })
      .join("");
  }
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
let incidentPickerMap = null;
let incidentPickerMarker = null;
const AMPAYON_PICKER_DEFAULT = [8.9565, 125.5968];

function setIncidentPickerCoords(lat, lng, recenter = false) {
  const latEl = document.getElementById("incidentLat");
  const lngEl = document.getElementById("incidentLng");
  if (!latEl || !lngEl) return;

  const fixedLat = Number(lat).toFixed(6);
  const fixedLng = Number(lng).toFixed(6);
  latEl.value = fixedLat;
  lngEl.value = fixedLng;

  if (incidentPickerMarker) {
    incidentPickerMarker.setLatLng([Number(fixedLat), Number(fixedLng)]);
  }
  if (incidentPickerMap && recenter) {
    incidentPickerMap.setView([Number(fixedLat), Number(fixedLng)], 16);
  }
}

function initIncidentLocationPicker() {
  const mapEl = document.getElementById("incidentLocationPickerMap");
  if (!mapEl || typeof L === "undefined") return;

  if (!incidentPickerMap) {
    incidentPickerMap = L.map(mapEl).setView(AMPAYON_PICKER_DEFAULT, 15);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors"
    }).addTo(incidentPickerMap);

    incidentPickerMarker = L.marker(AMPAYON_PICKER_DEFAULT, { draggable: true }).addTo(incidentPickerMap);

    incidentPickerMap.on("click", (e) => {
      setIncidentPickerCoords(e.latlng.lat, e.latlng.lng, false);
    });

    incidentPickerMarker.on("dragend", () => {
      const pos = incidentPickerMarker.getLatLng();
      setIncidentPickerCoords(pos.lat, pos.lng, false);
    });

    ["incidentLat", "incidentLng"].forEach((fieldId) => {
      const input = document.getElementById(fieldId);
      if (input) {
        input.addEventListener("change", () => {
          const lat = parseFloat(document.getElementById("incidentLat").value);
          const lng = parseFloat(document.getElementById("incidentLng").value);
          if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
            setIncidentPickerCoords(lat, lng, true);
          }
        });
      }
    });

    const gpsBtn = document.getElementById("btnUseMyLocation");
    if (gpsBtn) {
      gpsBtn.addEventListener("click", () => {
        if (!navigator.geolocation) {
          alert("Geolocation is not supported by your browser.");
          return;
        }
        gpsBtn.disabled = true;
        gpsBtn.textContent = "Locating...";
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            setIncidentPickerCoords(pos.coords.latitude, pos.coords.longitude, true);
            gpsBtn.disabled = false;
            gpsBtn.textContent = "📍 Current GPS";
          },
          () => {
            alert("Unable to retrieve current GPS coordinates. Click on the map to set the location.");
            gpsBtn.disabled = false;
            gpsBtn.textContent = "📍 Current GPS";
          },
          { enableHighAccuracy: true, timeout: 8000 }
        );
      });
    }
  }

  setIncidentPickerCoords(AMPAYON_PICKER_DEFAULT[0], AMPAYON_PICKER_DEFAULT[1], true);
  setTimeout(() => incidentPickerMap.invalidateSize(), 150);
}

function openModal(id) {
  if (id === "modalItem" && window.prepareItemModal) window.prepareItemModal();
  document.getElementById(id).classList.remove("hidden");
  if (id === "modalIncident") initIncidentLocationPicker();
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
    if (window.renderAmpayonRadarMap) {
      window.renderAmpayonRadarMap();
    }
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
  $("showRegisterBtn").addEventListener("click", () => {
    registerForm.reset();
    $("regNsrcExtra").classList.add("hidden");
    $("registerError").classList.add("hidden");
    showAuthForm("register");
  });
  $("showLoginBtn").addEventListener("click", () => {
    $("loginError").classList.add("hidden");
    showAuthForm("login");
  });

  registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errBox = $("registerError");
    errBox.classList.add("hidden");

    const password = $("regPassword").value;
    if (password !== $("regPassword2").value) {
      errBox.textContent = "Passwords do not match.";
      errBox.classList.remove("hidden");
      return;
    }

    const res = await fetch("/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        full_name: $("regFullName").value.trim(),
        entity: $("regEntity").value,
        nsrc_unit: $("regEntity").value === "CSU-NSRC" ? $("regUnit").value : "",
        admin_code: $("regEntity").value === "CSU-NSRC" ? $("regAdminCode").value : "",
        username: $("regUsername").value.trim(),
        email: $("regEmail").value.trim(),
        password
      })
    });
    const data = await res.json();
    if (!res.ok) {
      errBox.textContent = data.error || "Could not create account.";
      errBox.classList.remove("hidden");
      return;
    }

    const chosenEntity = $("regEntity").value;
    const chosenUsername = $("regUsername").value.trim();
    registerForm.reset();
    $("regNsrcExtra").classList.add("hidden");
    showAuthForm("login");
    $("loginUsername").value = chosenEntity;
    $("loginAccountUsername").value = chosenUsername;
    $("loginPassword").value = "";
    const okBox = $("loginSuccess");
    okBox.textContent = `Account "${chosenUsername}" created. Enter your password to sign in.`;
    okBox.classList.remove("hidden");
  });
})();


// --- Account menu, My Account modal, and Private Messages ---
(function setupAccountAndMessages() {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtTime = (s) => {
    if (!s) return "";
    const d = parseUtcDate(s);
    if (Number.isNaN(d.getTime())) return s;
    const phtNow = toPhtYmd(new Date().toISOString());
    const phtMsg = toPhtYmd(s);
    const timePart = d.toLocaleTimeString("en-US", {
      timeZone: "Asia/Manila",
      hour: "numeric",
      minute: "2-digit",
      hour12: true
    });
    if (phtNow === phtMsg) return `${timePart} PHT`;
    const datePart = d.toLocaleDateString("en-US", {
      timeZone: "Asia/Manila",
      month: "short",
      day: "numeric"
    });
    return `${datePart} ${timePart} PHT`;
  };

  function closeMenus() {
    document.querySelectorAll(".account-dropdown").forEach((m) => m.classList.add("hidden"));
    document.querySelectorAll(".avatar-btn").forEach((b) => b.setAttribute("aria-expanded", "false"));
  }
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".account-menu")) closeMenus();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMenus();
  });

  window.toggleAccountMenu = function (e) {
    e.stopPropagation();
    const menu = e.currentTarget.nextElementSibling;
    const open = menu.classList.contains("hidden");
    closeMenus();
    if (open) {
      menu.classList.remove("hidden");
      e.currentTarget.setAttribute("aria-expanded", "true");
    }
  };

  function paintAccount() {
    if (!currentUser) return;
    const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";
    const name = currentUser.full_name || currentUser.account_username || currentUser.username;
    const role = isAdmin ? (currentUser.nsrc_unit || "CSU-NSRC") : currentUser.username;
    const initial = (name.trim()[0] || "?").toUpperCase();
    document.querySelectorAll(".avatar-initial").forEach((el) => (el.textContent = initial));
    document.querySelectorAll(".acc-name").forEach((el) => (el.textContent = name));
    document.querySelectorAll(".acc-sub").forEach((el) => (el.textContent = `@${currentUser.account_username || currentUser.username} · ${role}`));
  }

  window.openAccountModal = function () {
    closeMenus();
    document.getElementById("accCurrentUsername").textContent = currentUser.account_username || currentUser.username;
    document.getElementById("changeUsernameForm").reset();
    document.getElementById("changePasswordForm").reset();
    document.getElementById("accUsernameMsg").className = "hidden";
    document.getElementById("accPasswordMsg").className = "hidden";
    openModal("modalAccount");
  };

  function showNotice(el, ok, text) {
    el.textContent = text;
    el.className = ok ? "success-box" : "error-box";
  }

  document.getElementById("changeUsernameForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const box = document.getElementById("accUsernameMsg");
    const res = await fetch("/api/account/username", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        new_username: document.getElementById("accNewUsername").value.trim(),
        password: document.getElementById("accUsernamePassword").value
      })
    });
    const data = await res.json();
    if (!res.ok) return showNotice(box, false, data.error || "Could not update username.");
    currentUser = data.user;
    paintAccount();
    document.getElementById("accCurrentUsername").textContent = currentUser.account_username;
    e.target.reset();
    showNotice(box, true, "Username updated.");
  });

  document.getElementById("changePasswordForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const box = document.getElementById("accPasswordMsg");
    const np = document.getElementById("accNewPassword").value;
    if (np !== document.getElementById("accNewPassword2").value) return showNotice(box, false, "New passwords do not match.");
    const res = await fetch("/api/account/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        old_password: document.getElementById("accOldPassword").value,
        new_password: np
      })
    });
    const data = await res.json();
    if (!res.ok) return showNotice(box, false, data.error || "Could not update password.");
    e.target.reset();
    showNotice(box, true, "Password updated.");
  });

  // --- Private Messages (College <-> CSU NSRC) ---
  let threads = [];
  let peerId = null;
  let lastMsgId = 0;
  let msgTimer = null;

  function setUnread(n) {
    document.querySelectorAll(".msg-badge").forEach((b) => {
      b.textContent = n > 99 ? "99+" : n;
      b.classList.toggle("hidden", !n);
    });
  }

  async function refreshUnread() {
    if (!currentUser) return;
    const res = await fetch("/api/messages/unread");
    if (res.ok) setUnread((await res.json()).unread);
  }

  function renderThreads() {
    const q = document.getElementById("msgSearch").value.trim().toLowerCase();
    const list = threads.filter((t) =>
      `${t.college_code} ${t.full_name} ${t.account_username} ${t.last_body || ""}`.toLowerCase().includes(q)
    );
    document.getElementById("msgThreads").innerHTML =
      list
        .map(
          (t) => `<button type="button" class="msg-thread-item${t.user_id === peerId ? " active" : ""}" data-peer="${t.user_id}">
            <span class="msg-thread-top"><strong>${esc(t.college_code)} · ${esc(t.full_name || t.account_username)}</strong>${t.unread ? `<span class="msg-count">${t.unread}</span>` : ""}</span>
            <span class="msg-thread-snippet">${esc(t.last_body || "@" + t.account_username + " — no messages yet")}</span>
          </button>`
        )
        .join("") || '<p class="text-sm text-muted">No matching accounts.</p>';
  }

  async function loadThreads(pickFirst) {
    const res = await fetch("/api/messages/threads");
    if (!res.ok) return;
    threads = await res.json();
    if (pickFirst && !peerId && threads.length) peerId = threads[0].user_id;
    renderThreads();
    const active = threads.find((t) => t.user_id === peerId);
    document.getElementById("msgHeader").textContent = active
      ? `${active.college_code} — ${active.full_name || active.account_username} (@${active.account_username})`
      : "No college accounts registered yet";
  }

  async function loadMessages(forceScroll) {
    const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";
    const url = isAdmin ? (peerId ? `/api/messages?peer_id=${peerId}` : null) : "/api/messages";
    const box = document.getElementById("msgList");
    if (!url) {
      box.innerHTML = '<p class="msg-empty">College accounts will appear on the left once created.</p>';
      return;
    }
    const res = await fetch(url);
    if (!res.ok) return;
    const msgs = await res.json();
    const newest = msgs.length ? msgs[msgs.length - 1].message_id : 0;
    if (!forceScroll && newest === lastMsgId) return;
    lastMsgId = newest;
    box.innerHTML = msgs.length
      ? msgs
          .map((m) => {
            const mine = m.sender_id === currentUser.user_id;
            const who = mine ? "You" : `${m.sender_name || m.sender_username}${m.sender_unit ? " · " + m.sender_unit : ""}`;
            return `<div class="msg-bubble${mine ? " mine" : ""}">${esc(m.body)}<span class="msg-meta">${esc(who)} · ${esc(fmtTime(m.created_at))}</span></div>`;
          })
          .join("")
      : '<p class="msg-empty">No messages yet. Say hello below.</p>';
    box.scrollTop = box.scrollHeight;
    refreshUnread();
    if (isAdmin) loadThreads(false);
  }

  window.openMessagesModal = async function () {
    const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";
    document.getElementById("msgLayout").classList.toggle("msg-admin", isAdmin);
    document.getElementById("msgThreadList").classList.toggle("hidden", !isAdmin);
    document.getElementById("msgTitle").textContent = isAdmin ? "Private Messages — College Accounts" : "Private Messages — CSU NSRC";
    document.getElementById("msgHeader").textContent = "Private conversation with CSU NSRC";
    document.getElementById("msgError").classList.add("hidden");
    lastMsgId = 0;
    openModal("modalMessages");
    if (isAdmin) await loadThreads(true);
    await loadMessages(true);
    document.getElementById("msgInput").focus();
  };

  document.getElementById("msgThreads").addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-peer]");
    if (!btn) return;
    peerId = Number(btn.dataset.peer);
    lastMsgId = 0;
    renderThreads();
    const active = threads.find((t) => t.user_id === peerId);
    if (active) document.getElementById("msgHeader").textContent = `${active.college_code} — ${active.full_name || active.account_username} (@${active.account_username})`;
    await loadMessages(true);
  });
  document.getElementById("msgSearch").addEventListener("input", renderThreads);

  document.getElementById("msgInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      document.getElementById("msgForm").requestSubmit();
    }
  });

  document.getElementById("msgForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = document.getElementById("msgInput");
    const err = document.getElementById("msgError");
    const body = input.value.trim();
    err.classList.add("hidden");
    if (!body) return;
    const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";
    if (isAdmin && !peerId) return;
    const res = await fetch("/api/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipient_id: isAdmin ? peerId : null, body })
    });
    const data = await res.json();
    if (!res.ok) {
      err.textContent = data.error || "Could not send message.";
      err.classList.remove("hidden");
      return;
    }
    input.value = "";
    await loadMessages(true);
  });

  window.initAccountUi = function () {
    paintAccount();
    refreshUnread();
    clearInterval(msgTimer);
    msgTimer = setInterval(() => {
      refreshUnread();
      if (!document.getElementById("modalMessages").classList.contains("hidden")) loadMessages(false);
    }, 5000);
  };
  window.stopMessagePolling = () => clearInterval(msgTimer);
})();


// --- College portal: Relief Goods Inventory (stock + received/released log) ---
(function setupCollegeInventory() {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtQty = (n, unit) => `${Number(n || 0).toLocaleString()} ${esc(unit || "")}`.trim();
  const fmtDate = (s) => {
    if (!s) return "\u2014";
    const d = parseUtcDate(s);
    if (Number.isNaN(d.getTime())) return s;
    const datePart = d.toLocaleDateString("en-US", {
      timeZone: "Asia/Manila",
      month: "short",
      day: "numeric",
      year: "numeric"
    });
    const timePart = d.toLocaleTimeString("en-US", {
      timeZone: "Asia/Manila",
      hour: "numeric",
      minute: "2-digit",
      hour12: true
    });
    return `${datePart}, ${timePart} PHT`;
  };
  const fmtDay = (ymd) => {
    if (!ymd) return "\u2014";
    const [y, m, d] = ymd.split("-").map(Number);
    if (!y || !m || !d) return ymd;
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };
  const getTodayYmd = () => toPhtYmd(new Date().toISOString());
  const daysUntil = (ymd) => {
    if (!ymd) return null;
    const [ty, tm, td] = getTodayYmd().split("-").map(Number);
    const [y, m, d] = ymd.split("-").map(Number);
    if (!y || !m || !d) return null;
    return Math.round((new Date(y, m - 1, d) - new Date(ty, tm - 1, td)) / 86400000);
  };

  function renderExpiryPill(ymd) {
    if (!ymd) return `<span class="text-muted">\u2014</span>`;
    const diff = daysUntil(ymd);
    let cls = "";
    let badge = "";
    if (diff < 0) {
      cls = "is-expired";
      badge = `<span class="badge badge-expired">Expired</span>`;
    } else if (diff <= 14) {
      cls = "is-expiring";
      badge = `<span class="badge badge-expiring">${diff === 0 ? "Expires today" : `Expires in ${diff}d`}</span>`;
    }
    return `<span class="exp-readonly ${cls}">&#128197; ${fmtDay(ymd)}</span> ${badge}`;
  }

  let tab = "stock";
  const sort = {
    stock: { key: "item_name", dir: "asc" },
    log: { key: "recorded_at", dir: "desc" }
  };

  const COLS = {
    stock: [
      ["item_name", "Relief Item"],
      ["category", "Category"],
      ["quantity_on_hand", "Stock on Hand"],
      ["expiration_date", "Expiration Date"],
      ["total_received", "Total Received"],
      ["total_released", "Total Released"],
      ["last_received_at", "Last Received"],
      ["last_released_at", "Last Released"]
    ],
    log: [
      ["recorded_at", "Date & Time"],
      ["tx_type", "Type"],
      ["item_name", "Relief Item"],
      ["quantity", "Quantity"],
      ["source_or_recipient", "Received From / Released To"],
      ["recorded_by_name", "Recorded By"]
    ]
  };

  function cmp(a, b, key) {
    const va = a[key], vb = b[key];
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
    if (typeof va === "number" && typeof vb === "number") return va - vb;
    return String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: "base" });
  }

  function render() {
    const card = document.getElementById("collegeInventoryCard");
    if (!card) return;
    const q = document.getElementById("invSearch").value.trim().toLowerCase();
    const type = document.getElementById("invTypeFilter").value;
    const s = sort[tab];

    document.getElementById("invHead").innerHTML =
      "<tr>" +
      COLS[tab]
        .map(([k, label]) => {
          const active = s.key === k;
          const aria = active ? (s.dir === "asc" ? "ascending" : "descending") : "none";
          const arrow = active ? (s.dir === "asc" ? "▲" : "▼") : "⇅";
          return `<th aria-sort="${aria}"><button type="button" class="sort-btn" data-sort="${k}">${label} <span class="sort-ind" aria-hidden="true">${arrow}</span></button></th>`;
        })
        .join("") +
      "</tr>";

    const inc = allIncidents.find((i) => i.incident_id === activeIncidentId);
    const note = document.getElementById("invNote");
    const alertBox = document.getElementById("invExpiryAlert");

    if (tab === "stock") {
      if (note) note.textContent = "Current NSRC warehouse balance with expiration dates set by Central Admin, plus total received & released across all events. Click a column heading to sort.";
      const allItems = dashboardData.inventory || [];
      const expired = allItems.filter((i) => i.expiration_date && daysUntil(i.expiration_date) < 0);
      const expiringSoon = allItems.filter((i) => i.expiration_date && daysUntil(i.expiration_date) >= 0 && daysUntil(i.expiration_date) <= 14);
      if (alertBox) {
        if (expired.length || expiringSoon.length) {
          const msgs = [];
          if (expired.length) msgs.push(`<strong>Expired (${expired.length}):</strong> ${expired.map((i) => `${esc(i.item_name)} (${fmtDay(i.expiration_date)})`).join(", ")}`);
          if (expiringSoon.length) msgs.push(`<strong>Expiring within 14 days (${expiringSoon.length}):</strong> ${expiringSoon.map((i) => `${esc(i.item_name)} (${fmtDay(i.expiration_date)})`).join(", ")}`);
          alertBox.innerHTML = `&#9888; <strong>Expiration Alert:</strong> ${msgs.join(" &nbsp;|&nbsp; ")}`;
          alertBox.classList.remove("hidden");
        } else {
          alertBox.classList.add("hidden");
        }
      }

      const rows = allItems
        .filter((i) => `${i.item_name} ${i.category}`.toLowerCase().includes(q))
        .sort((a, b) => (s.dir === "asc" ? 1 : -1) * cmp(a, b, s.key));
      document.getElementById("invCount").textContent = `${rows.length} item(s)`;
      document.getElementById("invBody").innerHTML = rows.length
        ? rows
            .map(
              (i) => `<tr>
                <td><strong>${esc(i.item_name)}</strong></td>
                <td>${esc(i.category)}</td>
                <td><strong>${Number(i.quantity_on_hand || 0).toLocaleString()}</strong> ${esc(i.unit)}</td>
                <td>${renderExpiryPill(i.expiration_date)}</td>
                <td>${fmtQty(i.total_received, i.unit)}</td>
                <td>${fmtQty(i.total_released, i.unit)}</td>
                <td>${fmtDate(i.last_received_at)}</td>
                <td>${fmtDate(i.last_released_at)}</td>
              </tr>`
            )
            .join("")
        : `<tr><td colspan="8" class="text-muted">No relief items match your search.</td></tr>`;
    } else {
      if (alertBox) alertBox.classList.add("hidden");
      if (note) note.textContent = inc
        ? `Movements recorded under ${inc.title}. Switch Active Event in the top bar to view another incident.`
        : "Movements recorded under the selected incident.";
      const rows = (dashboardData.transactions || [])
        .filter((t) => (!type || t.tx_type === type) && `${t.item_name} ${t.source_or_recipient} ${t.institution_name || ""} ${t.recorded_by_name}`.toLowerCase().includes(q))
        .sort((a, b) => (s.dir === "asc" ? 1 : -1) * cmp(a, b, s.key));
      document.getElementById("invCount").textContent = `${rows.length} record(s)`;
      document.getElementById("invBody").innerHTML = rows.length
        ? rows
            .map((t) => {
              const incoming = t.tx_type === "IN";
              const who = incoming && t.institution_name ? `${t.institution_name} — ${t.source_or_recipient}` : t.source_or_recipient;
              return `<tr>
                <td>${fmtDate(t.recorded_at)}</td>
                <td><span class="badge ${incoming ? "badge-active" : "badge-Submitted"}">${incoming ? "Received (IN)" : "Released (OUT)"}</span></td>
                <td><strong>${esc(t.item_name)}</strong></td>
                <td>${incoming ? "+" : "-"}${fmtQty(t.quantity, t.unit)}</td>
                <td>${esc(who)}</td>
                <td>${esc(t.recorded_by_name)}</td>
              </tr>`;
            })
            .join("")
        : `<tr><td colspan="6" class="text-muted">No received or released movements recorded for this incident yet.</td></tr>`;
    }
  }

  document.querySelectorAll("[data-invtab]").forEach((btn) =>
    btn.addEventListener("click", () => {
      tab = btn.dataset.invtab;
      document.querySelectorAll("[data-invtab]").forEach((b) => b.classList.toggle("active", b === btn));
      document.getElementById("invTypeFilter").classList.toggle("hidden", tab !== "log");
      render();
    })
  );
  document.getElementById("invHead").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-sort]");
    if (!btn) return;
    const k = btn.dataset.sort;
    const s = sort[tab];
    s.dir = s.key === k && s.dir === "asc" ? "desc" : "asc";
    s.key = k;
    render();
  });
  document.getElementById("invSearch").addEventListener("input", render);
  document.getElementById("invTypeFilter").addEventListener("change", render);

  window.renderCollegeInventory = render;
})();


// --- Admin portal: Relief Goods Inventory with Expiration Dropdown Calendar & Arrival Dates ---
(function setupAdminReliefInventory() {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const DOW = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

  let openItemId = null;
  let calYear = new Date().getFullYear();
  let calMonth = new Date().getMonth();

  const getTodayYmd = () => toPhtYmd(new Date().toISOString());

  function parseYmd(ymd) {
    if (!ymd) return null;
    const [y, m, d] = ymd.split("-").map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }

  function formatDisplayDate(ymd) {
    const dt = parseYmd(ymd);
    if (!dt) return "Set Date";
    return dt.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }

  function daysUntil(ymd) {
    const dt = parseYmd(ymd);
    const todayDt = parseYmd(getTodayYmd());
    if (!dt || !todayDt) return null;
    return Math.round((dt - todayDt) / 86400000);
  }

  function buildCalendarHtml(item) {
    const firstDow = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const prevMonthDays = new Date(calYear, calMonth, 0).getDate();
    const todayYmd = getTodayYmd();
    const minYmd = item.date_arrived || "";

    let cells = DOW.map((d) => `<div class="exp-mini-dow">${d}</div>`).join("");

    for (let i = firstDow - 1; i >= 0; i--) {
      cells += `<button type="button" class="exp-mini-day muted" disabled>${prevMonthDays - i}</button>`;
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const ymd = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const isBeforeArrival = minYmd && ymd < minYmd;
      const isTarget = item.expiration_date === ymd;
      const isToday = ymd === todayYmd;
      const diff = daysUntil(ymd);
      const cls = [
        "exp-mini-day",
        isBeforeArrival ? "is-disabled" : "",
        isToday ? "today" : "",
        isTarget ? "exp-target" : "",
        isTarget && diff !== null && diff >= 0 && diff <= 14 ? "soon" : ""
      ].filter(Boolean).join(" ");
      cells += `<button type="button" class="${cls}" ${isBeforeArrival ? 'disabled title="Cannot expire before arrival date"' : `data-pick-date="${ymd}"`}>${day}</button>`;
    }

    const totalCells = firstDow + daysInMonth;
    const rem = totalCells % 7 === 0 ? 0 : 7 - (totalCells % 7);
    for (let nextDay = 1; nextDay <= rem; nextDay++) {
      cells += `<button type="button" class="exp-mini-day muted" disabled>${nextDay}</button>`;
    }

    return `
      <div class="exp-popover" data-exp-popover="${item.item_id}">
        <div class="exp-pop-head">
          <strong>${MONTHS[calMonth]} ${calYear}</strong>
          <div class="exp-pop-nav">
            <button type="button" data-cal-nav="-1" aria-label="Previous month">&lsaquo;</button>
            <button type="button" data-cal-nav="1" aria-label="Next month">&rsaquo;</button>
          </div>
        </div>
        <div class="exp-mini-grid">${cells}</div>
        <div class="exp-pop-foot">
          ${minYmd ? `<div class="text-muted" style="margin-bottom:0.35rem;">Arrived: <strong>${formatDisplayDate(minYmd)}</strong> (earlier dates locked)</div>` : ""}
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="text-muted">${item.expiration_date ? formatDisplayDate(item.expiration_date) : "No expiration"}</span>
            ${item.expiration_date ? `<button type="button" class="btn btn-ghost btn-sm" data-clear-exp="${item.item_id}">Clear</button>` : ""}
          </div>
        </div>
      </div>`;
  }

  async function saveExpirationDate(itemId, newDate) {
    const targetItem = (dashboardData.inventory || []).find((i) => i.item_id === itemId);
    if (targetItem && targetItem.date_arrived && newDate && newDate < targetItem.date_arrived) {
      alert(`Expiration date cannot be earlier than the arrival date (${formatDisplayDate(targetItem.date_arrived)}).`);
      return;
    }

    if (targetItem && targetItem._isHtmlSeed) {
      targetItem.expiration_date = newDate || null;
      openItemId = null;
      renderAdminReliefInventory();
      if (window.renderCollegeInventory) window.renderCollegeInventory();
      return;
    }

    const res = await fetch(`/api/inventory/${itemId}/expiration`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expiration_date: newDate || "" })
    });
    if (res.ok) {
      openItemId = null;
      await refreshDashboard();
    } else {
      const err = await res.json().catch(() => ({}));
      alert(err.error || "Could not update expiration date.");
    }
  }

  function renderAdminReliefInventory() {
    const tbody = document.getElementById("inventoryTableBody");
    const alertBox = document.getElementById("adminInvExpiryAlert");
    if (!tbody) return;

    const rawItems = dashboardData.inventory || [];
    const sortBy = (document.getElementById("adminInvSort") || {}).value || "listed_desc";
    const items = [...rawItems].sort((a, b) => {
      if (sortBy === "listed_asc") return (a.item_id || 0) - (b.item_id || 0);
      if (sortBy === "name") return String(a.item_name || "").localeCompare(String(b.item_name || ""));
      if (sortBy === "arrival_desc") return String(b.date_arrived || "").localeCompare(String(a.date_arrived || ""));
      if (sortBy === "exp_asc") {
        if (!a.expiration_date && !b.expiration_date) return 0;
        if (!a.expiration_date) return 1;
        if (!b.expiration_date) return -1;
        return String(a.expiration_date).localeCompare(String(b.expiration_date));
      }
      if (sortBy === "stock_asc") return Number(a.quantity_on_hand || 0) - Number(b.quantity_on_hand || 0);
      return (b.item_id || 0) - (a.item_id || 0);
    });
    const countEl = document.getElementById("adminInvCount");
    if (countEl) countEl.textContent = `Showing ${items.length} ${items.length === 1 ? "item" : "items"}`;
    const expired = items.filter((i) => i.expiration_date && daysUntil(i.expiration_date) < 0);
    const expiringSoon = items.filter((i) => i.expiration_date && daysUntil(i.expiration_date) >= 0 && daysUntil(i.expiration_date) <= 14);

    if (alertBox) {
      if (expired.length || expiringSoon.length) {
        const parts = [];
        if (expired.length) {
          parts.push(`<strong>Expired (${expired.length}):</strong> ${expired.map((i) => `${esc(i.item_name)} (${formatDisplayDate(i.expiration_date)})`).join(", ")}`);
        }
        if (expiringSoon.length) {
          parts.push(`<strong>Expiring within 14 days (${expiringSoon.length}):</strong> ${expiringSoon.map((i) => `${esc(i.item_name)} (${formatDisplayDate(i.expiration_date)})`).join(", ")}`);
        }
        alertBox.innerHTML = `&#9888; <strong>Inventory Expiration Warning:</strong> ${parts.join(" &nbsp;|&nbsp; ")}`;
        alertBox.classList.remove("hidden");
      } else {
        alertBox.classList.add("hidden");
      }
    }

    if (items.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-muted">No relief items registered yet. Click "+ Add Relief Item" to add stock.</td></tr>`;
      return;
    }

    tbody.innerHTML = items
      .map((i) => {
        const low = i.quantity_on_hand <= i.reorder_threshold;
        const diff = i.expiration_date ? daysUntil(i.expiration_date) : null;
        let trigClass = "";
        let statusBadge = "";

        if (diff !== null) {
          if (diff < 0) {
            trigClass = "is-expired";
            statusBadge = `<span class="badge badge-expired">Expired</span>`;
          } else if (diff <= 14) {
            trigClass = "is-expiring";
            statusBadge = `<span class="badge badge-expiring">${diff === 0 ? "Expires today" : `Expires in ${diff}d`}</span>`;
          }
        }

        const isOpen = openItemId === i.item_id;
        return `
        <tr>
          <td><strong>${esc(i.item_name)}</strong> ${low ? '<span class="badge badge-low">Low Stock</span>' : ""}</td>
          <td>${esc(i.category)}</td>
          <td>${esc(i.unit)}</td>
          <td>${i.reorder_threshold} ${esc(i.unit)}</td>
          <td><strong>${i.quantity_on_hand}</strong> ${esc(i.unit)}</td>
          <td>${i.date_arrived ? `<span class="arrived-pill">&#128230; ${formatDisplayDate(i.date_arrived)}</span>` : '<span class="text-muted">&mdash;</span>'}</td>
          <td class="nowrap">${formatPhtTimestamp(i.created_at || (i.date_arrived ? i.date_arrived + "T08:00:00+08:00" : ""))}</td>
          <td>
            <div class="exp-dropdown-wrap">
              <button type="button" class="exp-trigger ${trigClass}" data-exp-toggle="${i.item_id}" aria-expanded="${isOpen}">
                <span>&#128197; ${formatDisplayDate(i.expiration_date)}</span>
                <span aria-hidden="true">&#9662;</span>
              </button>
              ${statusBadge}
              ${isOpen ? buildCalendarHtml(i) : ""}
            </div>
          </td>
        </tr>`;
      })
      .join("");
  }

  document.addEventListener("click", (e) => {
    const toggleBtn = e.target.closest("[data-exp-toggle]");
    if (toggleBtn) {
      e.stopPropagation();
      const id = Number(toggleBtn.dataset.expToggle);
      if (openItemId === id) {
        openItemId = null;
      } else {
        openItemId = id;
        const item = (dashboardData.inventory || []).find((x) => x.item_id === id);
        const refDate = parseYmd(item && (item.expiration_date || item.date_arrived)) || parseYmd(getTodayYmd());
        calYear = refDate.getFullYear();
        calMonth = refDate.getMonth();
      }
      renderAdminReliefInventory();
      return;
    }

    const navBtn = e.target.closest("[data-cal-nav]");
    if (navBtn) {
      e.stopPropagation();
      calMonth += Number(navBtn.dataset.calNav);
      if (calMonth < 0) { calMonth = 11; calYear -= 1; }
      if (calMonth > 11) { calMonth = 0; calYear += 1; }
      renderAdminReliefInventory();
      return;
    }

    const pickBtn = e.target.closest("[data-pick-date]");
    if (pickBtn && openItemId !== null) {
      e.stopPropagation();
      saveExpirationDate(openItemId, pickBtn.dataset.pickDate);
      return;
    }

    const clearBtn = e.target.closest("[data-clear-exp]");
    if (clearBtn) {
      e.stopPropagation();
      saveExpirationDate(Number(clearBtn.dataset.clearExp), "");
      return;
    }

    if (!e.target.closest(".exp-dropdown-wrap") && openItemId !== null) {
      openItemId = null;
      renderAdminReliefInventory();
    }
  });

  const sortSel = document.getElementById("adminInvSort");
  if (sortSel) sortSel.addEventListener("change", renderAdminReliefInventory);

  window.renderAdminReliefInventory = renderAdminReliefInventory;
})();


// --- All Incidents Summary (print / Save as PDF) ---
(function setupIncidentSummary() {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let summaryIncidentId = null;
  let summaryData = null;

  function pickId() {
    if (summaryIncidentId && allIncidents.some((i) => i.incident_id === summaryIncidentId)) return summaryIncidentId;
    return activeIncidentId || (allIncidents[0] && allIncidents[0].incident_id) || null;
  }

  function render() {
    const hosts = document.querySelectorAll("[data-incident-summary]");
    if (!hosts.length) return;
    summaryIncidentId = pickId();

    const options = allIncidents.length
      ? allIncidents.map((i) => `<option value="${i.incident_id}"${i.incident_id === summaryIncidentId ? " selected" : ""}>${esc(i.title)} (${esc(i.hazard_type)}) — ${esc(i.status)}</option>`).join("")
      : '<option value="">No incident recorded yet</option>';

    const bar = `<div class="header-actions" style="margin-bottom:0.85rem">
      <select data-sum-select aria-label="Incident to summarize" style="min-width:260px">${options}</select>
      <button type="button" class="btn btn-primary" data-sum-action="print"${summaryIncidentId ? "" : " disabled"}>Print / Save as PDF</button>
      <button type="button" class="btn btn-outline" data-sum-action="csv"${summaryIncidentId ? "" : " disabled"}>Download CSV</button>
    </div>`;

    let body = '<p class="text-sm text-muted">Record an incident first to see its summary.</p>';
    if (summaryData && summaryData.incident) {
      const inc = summaryData.incident;
      const d = summaryData.data;
      const students = d.students || [];
      const inTx = (d.transactions || []).filter((t) => t.tx_type === "IN");
      const outTx = (d.transactions || []).filter((t) => t.tx_type === "OUT");
      const resolved = students.filter((s) => s.current_status === "Resolved").length;
      const sheltered = students.filter((s) => s.assigned_center_id).length;
      const dbReleased = outTx.reduce((a, b) => a + (b.quantity || 0), 0);
      const seedReleased = students.filter((s) => s._isHtmlSeed && s.relief_status === "Released").length;
      const released = dbReleased + seedReleased;
      const requested = students.filter((s) => s.impact_type === "Needs Relief" || (s.relief_status && s.relief_status !== "None")).length;
      const byCollege = {};
      students.forEach((s) => (byCollege[s.college_code] = (byCollege[s.college_code] || 0) + 1));
      const collegeText = Object.keys(byCollege).length
        ? Object.entries(byCollege).map(([c, n]) => `${c} (${n})`).join(", ")
        : "None recorded";

      body = `<div class="summary-box">
        <strong>${esc(inc.title)}</strong> &middot; ${esc(inc.hazard_type)} &middot; <span class="badge ${inc.status === "Active" ? "badge-active" : "badge-closed"}">${esc(inc.status)}</span>
        <div class="text-sm text-muted" style="margin-top:0.25rem">
          ${inc.incident_date ? `Date: ${esc(inc.incident_date)} &middot; ` : ""}<strong>${students.length}</strong> affected &middot; <strong>${sheltered}</strong> sheltered &middot; <strong>${resolved}</strong> resolved &middot; Relief released/requested: <strong>${released} / ${requested}</strong> &middot; Donations logged: <strong>${inTx.length}</strong>
        </div>
        <div class="text-sm" style="margin-top:0.35rem"><strong>By college:</strong> ${esc(collegeText)}</div>
      </div>`;
    }

    hosts.forEach((h) => (h.innerHTML = bar + body));
  }

  async function refresh() {
    const id = pickId();
    if (!id) {
      summaryData = null;
      return render();
    }
    const res = await fetch(`/api/dashboard/${id}`);
    if (res.ok) {
      const fetched = await res.json();
      const dbStudents = fetched.students || [];
      const dbStudentIds = new Set(dbStudents.map((s) => String(s.student_id).toUpperCase()));
      let seedForEvent = getHtmlSeedStudentsForIncident(id);
      if (currentUser && currentUser.role !== "CSU_NSRC_ADMIN" && currentUser.college_code) {
        seedForEvent = seedForEvent.filter((s) => s.college_code === currentUser.college_code);
      }
      const extraSeedStudents = seedForEvent.filter((s) => !dbStudentIds.has(String(s.student_id).toUpperCase()));
      fetched.students = [...dbStudents, ...extraSeedStudents];

      summaryData = { incident: allIncidents.find((i) => i.incident_id === id), data: fetched };
    }
    render();
  }

  document.addEventListener("change", (e) => {
    const sel = e.target.closest("[data-sum-select]");
    if (!sel) return;
    summaryIncidentId = Number(sel.value) || null;
    refresh();
  });

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-sum-action]");
    if (!btn || !summaryIncidentId) return;
    if (btn.dataset.sumAction === "csv") exportAftermathReport(summaryIncidentId);
    else if (window.openReportModal) window.openReportModal(summaryIncidentId);
  });

  window.refreshIncidentSummary = refresh;
})();


// --- Printable Summary Report (preview + Print / Save as PDF) ---
(function setupReport() {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const today = () => new Date().toLocaleDateString("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "long",
    day: "numeric"
  });

  const tbl = (headers, rows, empty) =>
    rows.length
      ? `<table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows
          .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
          .join("")}</tbody></table>`
      : `<p class="rpt-empty">${esc(empty)}</p>`;

  function buildReportHtml(inc, d) {
    const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";
    const scope = isAdmin ? "University-Wide (All 7 Colleges)" : `${currentUser.college_code} — ${currentUser.college_name}`;
    const students = d.students || [];
    const inTx = (d.transactions || []).filter((t) => t.tx_type === "IN");
    const outTx = (d.transactions || []).filter((t) => t.tx_type === "OUT");
    const resolved = students.filter((s) => s.current_status === "Resolved").length;
    const sheltered = students.filter((s) => s.assigned_center_id).length;
    const dbReleased = outTx.reduce((a, b) => a + (b.quantity || 0), 0);
    const seedReleased = students.filter((s) => s._isHtmlSeed && s.relief_status === "Released").length;
    const released = dbReleased + seedReleased;
    const requested = students.filter((s) => s.impact_type === "Needs Relief" || (s.relief_status && s.relief_status !== "None")).length;

    const kpis = isAdmin
      ? [
          ["Students Affected", students.length],
          ["Sheltered", sheltered],
          ["Resolved", resolved],
          ["Relief Released / Req.", `${released} / ${requested}`],
          ["Donations Logged", inTx.length]
        ]
      : [
          ["Students Affected", students.length],
          ["Evacuation", sheltered],
          ["Resolved", resolved],
          ["Relief Released / Req.", `${released} / ${requested}`],
          ["Evacuation Centers", (d.evacuation_centers || []).length]
        ];

    const collegeBlock = isAdmin
      ? `<h2>1. Summary by College</h2>` +
        tbl(
          ["College", "College Name", "Affected", "Pending", "In Progress", "Sheltered", "Resolved"],
          (d.college_stats || []).map((c) => [c.college_code, c.college_name, c.total_affected, c.submitted, c.in_progress, c.sheltered, c.resolved]),
          "No college data."
        )
      : "";

    let sec = isAdmin ? 2 : 1;
    const studentBlock =
      `<h2>${sec++}. Affected Students (${students.length})</h2>` +
      tbl(
        isAdmin
          ? ["College", "Student ID", "Full Name", "Program", "Address", "Boarding House", "Contact", "Impact", "Status", "Shelter"]
          : ["Student ID", "Full Name", "Program", "Address", "Boarding House", "Contact", "Impact", "Status", "Shelter"],
        students.map((s) => {
          const base = [s.student_id, s.full_name, s.program, s.address, s.boarding_house || "—", s.contact_number || "—", s.impact_type, s.current_status, s.center_name || "—"];
          return isAdmin ? [s.college_code, ...base] : base;
        }),
        "No affected students recorded for this incident."
      );

    const evacBlock =
      `<h2>${sec++}. Evacuation Centers</h2>` +
      tbl(
        ["Center", "Location", "Occupancy", "Status", "Amenities"],
        (d.evacuation_centers || []).map((c) => [c.name, c.location, `${c.current_occupancy} / ${c.max_capacity}`, c.status, c.amenities || "—"]),
        "No evacuation centers recorded."
      );

    const invBlock =
      `<h2>${sec++}. Relief Goods Stock</h2>` +
      tbl(
        ["Relief Item", "Category", "Stock on Hand", "Total Received", "Total Released"],
        (d.inventory || []).map((i) => [i.item_name, i.category, `${i.quantity_on_hand} ${i.unit}`, `${i.total_received || 0} ${i.unit}`, `${i.total_released || 0} ${i.unit}`]),
        "No relief items recorded."
      );

    const txBlock = isAdmin
      ? `<h2>${sec++}. External Donations Received (${inTx.length})</h2>` +
        tbl(
          ["Donor / Partner", "Item", "Quantity", "Reference / Notes", "Recorded By"],
          inTx.map((t) => [t.institution_name || "Walk-in / Direct", t.item_name, `${t.quantity} ${t.unit}`, t.source_or_recipient, t.recorded_by_name]),
          "No donations logged for this incident."
        ) +
        `<h2>${sec++}. Relief Goods Released (${outTx.length})</h2>` +
        tbl(
          ["Item", "Quantity", "Recipient", "Released By"],
          outTx.map((t) => [t.item_name, `${t.quantity} ${t.unit}`, t.source_or_recipient, t.recorded_by_name]),
          "No relief releases logged for this incident."
        )
      : "";

    const who = `${currentUser.full_name || currentUser.account_username || currentUser.username} (${currentUser.nsrc_unit || currentUser.username})`;
    return `<div class="rpt-head">
        <h1>Caraga State University — NSRC Incident Summary Report</h1>
        <p class="rpt-sub">National Service Reserve Corps &middot; Ampayon, Butuan City</p>
      </div>
      <table class="rpt-meta">
        <tr><td>Incident / Event</td><td><strong>${esc(inc.title)}</strong> (${esc(inc.hazard_type)}) — ${esc(inc.status)}</td></tr>
        <tr><td>Incident Date</td><td>${esc(inc.incident_date || "Not specified")}</td></tr>
        <tr><td>Report Scope</td><td>${esc(scope)}</td></tr>
        <tr><td>Prepared By</td><td>${esc(who)} &middot; ${esc(today())}</td></tr>
      </table>
      <h2>Overview</h2>
      <div class="rpt-kpis">${kpis.map(([l, v]) => `<div class="rpt-kpi"><span>${esc(l)}</span><b>${esc(v)}</b></div>`).join("")}</div>
      ${collegeBlock}${studentBlock}${evacBlock}${invBlock}${txBlock}
      <div class="rpt-sign">
        <div>Prepared by: <strong>${esc(currentUser.full_name || currentUser.username)}</strong><br>${esc(currentUser.nsrc_unit || currentUser.username)}</div>
        <div>Noted by: <strong>CSU NSRC Coordinator</strong><br>Caraga State University</div>
      </div>
      <p class="rpt-foot">Generated from the CSU NSRC Centralized Disaster &amp; Relief Tracking System.</p>`;
  }

  let reportIncidentId = null;

  window.openReportModal = async function (incidentId) {
    reportIncidentId = incidentId || activeIncidentId;
    if (!reportIncidentId) {
      alert("No incident selected.");
      return;
    }
    const inc = allIncidents.find((i) => i.incident_id === reportIncidentId);
    if (!inc) return;
    let d = dashboardData;
    if (reportIncidentId !== activeIncidentId) {
      const res = await fetch(`/api/dashboard/${reportIncidentId}`);
      if (!res.ok) return;
      d = await res.json();
    }
    document.getElementById("reportPaper").innerHTML = buildReportHtml(inc, d);
    document.getElementById("reportCsvBtn").classList.toggle("hidden", currentUser.role !== "CSU_NSRC_ADMIN");
    openModal("modalReport");
  };

  document.getElementById("reportPrintBtn").addEventListener("click", () => {
    const css = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
      .map((l) => `<link rel="stylesheet" href="${l.href}">`)
      .join("");
    const title = (allIncidents.find((i) => i.incident_id === reportIncidentId) || {}).title || "Incident";
    const w = window.open("", "_blank");
    if (!w) {
      document.getElementById("reportHint").textContent = "Pop-ups are blocked — allow pop-ups for this site, then click Print / Save as PDF again.";
      return;
    }
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>CSU NSRC Summary Report - ${title.replace(/</g, "")}</title>${css}
      <style>body{background:#fff;margin:12mm}@page{size:A4;margin:12mm}</style></head>
      <body><div class="rpt">${document.getElementById("reportPaper").innerHTML}</div></body></html>`);
    w.document.close();
    w.onload = () => {
      w.focus();
      w.print();
    };
  });

  document.getElementById("reportCsvBtn").addEventListener("click", () => exportAftermathReport(reportIncidentId));
})();


// --- Date-Only Table-Header Filter + PHT Calendar Picker + CSV Export ---
(function setupRecordFilter() {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const DOW = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

  let selectedDate = "";
  let calOpen = false;
  let calYear = 2026;
  let calMonth = 11;

  function fmtPrettyDay(ymd) {
    if (!ymd) return "All dates";
    const [y, m, d] = ymd.split("-").map(Number);
    if (!y || !m || !d) return ymd;
    return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  function getActiveDateSet(records) {
    return new Set(records.map((r) => r.submitted_ymd).filter(Boolean));
  }

  function renderCalendar(activeDates) {
    const cal = document.getElementById("fltCal");
    if (!cal) return;
    if (!calOpen) {
      cal.classList.add("hidden");
      return;
    }
    cal.classList.remove("hidden");

    const firstDow = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const prevMonthDays = new Date(calYear, calMonth, 0).getDate();

    let cells = DOW.map((d) => `<div class="cal-dow">${d}</div>`).join("");
    for (let i = firstDow - 1; i >= 0; i--) {
      cells += `<button type="button" class="cal-day muted no-data" disabled>${prevMonthDays - i}</button>`;
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const ymd = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const hasData = activeDates.has(ymd);
      const isSelected = selectedDate === ymd;
      if (hasData) {
        cells += `<button type="button" class="cal-day has-data${isSelected ? " selected" : ""}" data-cal-day="${ymd}">${day}</button>`;
      } else {
        cells += `<button type="button" class="cal-day no-data" disabled title="No submissions on this date">${day}</button>`;
      }
    }

    const total = firstDow + daysInMonth;
    const rem = total % 7 === 0 ? 0 : 7 - (total % 7);
    for (let nd = 1; nd <= rem; nd++) {
      cells += `<button type="button" class="cal-day muted no-data" disabled>${nd}</button>`;
    }

    cal.innerHTML = `
      <div class="cal-head">
        <strong>${MONTHS[calMonth]} ${calYear}</strong>
        <div class="cal-nav">
          <button type="button" data-cal-nav="-1" aria-label="Previous month">&lsaquo;</button>
          <button type="button" data-cal-nav="1" aria-label="Next month">&rsaquo;</button>
        </div>
      </div>
      <div class="cal-grid">${cells}</div>
      <div class="cal-legend">
        <span><i class="cal-dot cal-dot-green"></i>Has submissions</span>
        <span><i class="cal-dot cal-dot-gray"></i>No records</span>
      </div>
      ${selectedDate ? `<button type="button" class="cal-clear-btn" data-cal-clear="1">Show All Dates</button>` : ""}
    `;
  }

  function updateHeaderUi() {
    const btn = document.getElementById("fltDateBtn");
    const lbl = document.getElementById("fltDateLabel");
    if (!btn || !lbl) return;
    btn.classList.toggle("has-date", Boolean(selectedDate));
    btn.setAttribute("aria-expanded", String(calOpen));
    lbl.innerHTML = selectedDate ? `${esc(fmtPrettyDay(selectedDate))} &#128197;` : `All dates &#128197;`;
  }

  function getFiltered() {
    const records = getAllUnifiedRecords();
    const filtered = selectedDate ? records.filter((r) => r.submitted_ymd === selectedDate) : records;
    return { records, filtered };
  }

  function render() {
    const body = document.getElementById("fltBody");
    if (!body) return;
    const { records, filtered } = getFiltered();
    const activeDates = getActiveDateSet(records);

    updateHeaderUi();
    renderCalendar(activeDates);

    document.getElementById("fltCount").textContent = `Showing ${filtered.length} of ${records.length} student records`;
    body.innerHTML = filtered.length
      ? filtered
          .map((r) => {
            const badgeKey = r.current_status.split(" ")[0];
            return `<tr>
              <td class="nowrap">${esc(formatPhtTimestamp(r.submitted_at))}</td>
              <td><strong>${esc(r.incident_title)}</strong></td>
              <td><strong>${esc(r.college_code)}</strong></td>
              <td><code>${esc(r.student_id)}</code></td>
              <td><strong>${esc(r.full_name)}</strong></td>
              <td>${esc(r.program)}</td>
              <td>${esc(r.address)}</td>
              <td>${esc(r.impact_type)}</td>
              <td>${esc(r.relief_detail || r.relief_status || "None")}</td>
              <td><span class="badge badge-${badgeKey}">${esc(r.current_status)}</span></td>
            </tr>`;
          })
          .join("")
      : `<tr><td colspan="10" class="text-muted">No student records match the selected date.</td></tr>`;
  }

  document.addEventListener("click", (e) => {
    const dateBtn = e.target.closest("#fltDateBtn");
    if (dateBtn) {
      e.stopPropagation();
      calOpen = !calOpen;
      if (calOpen) {
        const ref = selectedDate || getAllUnifiedRecords()[0]?.submitted_ymd || toPhtYmd(new Date().toISOString());
        const [y, m] = ref.split("-").map(Number);
        if (y && m) { calYear = y; calMonth = m - 1; }
      }
      render();
      return;
    }

    const nav = e.target.closest("#fltCal [data-cal-nav]");
    if (nav) {
      e.stopPropagation();
      calMonth += Number(nav.dataset.calNav);
      if (calMonth < 0) { calMonth = 11; calYear -= 1; }
      if (calMonth > 11) { calMonth = 0; calYear += 1; }
      render();
      return;
    }

    const dayBtn = e.target.closest("#fltCal [data-cal-day]");
    if (dayBtn) {
      e.stopPropagation();
      selectedDate = dayBtn.dataset.calDay;
      calOpen = false;
      render();
      return;
    }

    const clearBtn = e.target.closest("#fltCal [data-cal-clear]");
    if (clearBtn) {
      e.stopPropagation();
      selectedDate = "";
      calOpen = false;
      render();
      return;
    }

    if (!e.target.closest("#fltDateWrap") && calOpen) {
      calOpen = false;
      render();
    }
  });

  document.getElementById("fltReset").addEventListener("click", () => {
    selectedDate = "";
    calOpen = false;
    render();
  });

  document.getElementById("fltCsv").addEventListener("click", () => {
    const { filtered } = getFiltered();
    const headers = [
      "Date & Time Submitted (PHT)",
      "Incident",
      "College",
      "Student ID",
      "Full Name",
      "Program",
      "Address",
      "Boarding House",
      "Contact",
      "Impact",
      "Relief Status",
      "Relief Goods",
      "NSRC Status",
      "Shelter"
    ];
    const csvCell = (val) => {
      const s = String(val ?? "");
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = filtered.map((r) => [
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
      r.relief_status || "None",
      r.relief_detail || "",
      r.current_status,
      r.center_name || ""
    ]);
    const csv = "\uFEFF" + [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = selectedDate || "all-dates";
    a.href = url;
    a.download = `csu-nsrc-filtered-records-${slug}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });

  window.refreshRecordFilter = render;
})();


// --- Ampayon Hazard Radar Map (CSU NSRC Command Theme + OpenStreetMap Tiles) ---
(function setupAmpayonHazardMap() {
  // Centered between CSU Main Campus (west of AH26) and Brgy. Ampayon residential zones (east/north)
  const AMPAYON_CENTER = [8.9562, 125.5982];

  // Accurate Pinned Coordinates:
  // - Safe Hubs: INSIDE Caraga State University (CSU) Main Campus
  // - Calamities (Recent & Past): OUTSIDE CSU Campus (Across Maharlika Hwy / Brgy. Ampayon Puroks)
  const ZONE_COORDS = {
    // Outside CSU Campus (Across Maharlika Highway / Brgy. Ampayon)
    "Ampayon Highway Boarding House Fire": [8.9558, 125.6002], // East across Maharlika Hwy (Outside CSU)
    "Ampayon Flood": [8.9596, 125.6018],                 // Purok 5–8 Low-Lying & Creekside Residential Zone (Outside CSU)
    "CSU Incident": [8.9522, 125.5956],                  // Off-Campus Student Boarding Zone, South Ampayon Perimeter
    "August 2025 Monsoon Surge": [8.9612, 125.5995],     // Northern Brgy. Ampayon / Tiniwisan Boundary
    "February 2025 Shear Line Flood": [8.9585, 125.6032],// Eastern Brgy. Ampayon Lowland Puroks
    "October 2024 Ampayon Flash Flood": [8.9574, 125.6009] // Purok 3–5 Off-Campus Drainage & Boarding Zone
  };

  // Safe Evacuation Centers INSIDE CSU Main Campus
  const CSU_SAFE_HUBS = [
    {
      id: "pin-csu-gym",
      kind: "shelter",
      badgeText: "Safe Hub",
      title: "CSU Main Gymnasium",
      subtitle: "Inside CSU Main Campus (West Sector), Brgy. Ampayon",
      date: "Open · 24/7 Primary Evacuation Hub",
      coords: [8.9554, 125.5969],
      radiusMeters: 0,
      affectedCount: 0,
      colleges: "All 7 CSU Colleges",
      notes: "Primary university evacuation center and NSRC relief distribution staging hub inside CSU."
    },
    {
      id: "pin-csu-library",
      kind: "shelter",
      badgeText: "Safe Hub",
      title: "CSU Library (HERO Learning Commons)",
      subtitle: "Inside CSU Main Campus (Academic Core), Brgy. Ampayon",
      date: "Open · Secondary Campus Safe Zone",
      coords: [8.9562, 125.5961],
      radiusMeters: 0,
      affectedCount: 0,
      colleges: "All 7 CSU Colleges",
      notes: "Secondary indoor safe zone and student command/charging station inside CSU Main Campus."
    }
  ];

  // Fallback coordinates OUTSIDE CSU campus for newly recorded incidents
  const OFF_CAMPUS_FALLBACK_COORDS = [
    [8.9544, 125.5997], // Purok 2 East Highway Commercial/Boarding Zone
    [8.9588, 125.6004], // Purok 5 Ampayon Interior
    [8.9528, 125.5979], // South Ampayon Highway Junction
    [8.9604, 125.5986]  // North Ampayon Residential Area
  ];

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

    // 1. Recent / Active Incident: Ampayon Highway Boarding House Fire (Outside CSU, East of Maharlika Hwy)
    const fireList = byTitle["Ampayon Highway Boarding House Fire"] || [];
    pins.push({
      id: "pin-ampayon-fire",
      kind: "recent",
      badgeText: "Active",
      title: "Ampayon Highway Boarding House Fire",
      subtitle: "Purok 2–3 Commercial & Boarding Strip, Brgy. Ampayon (Outside CSU)",
      date: "Dec 9–10, 2026",
      coords: ZONE_COORDS["Ampayon Highway Boarding House Fire"],
      radiusMeters: 85,
      affectedCount: fireList.length,
      colleges: [...new Set(fireList.map((r) => r.college_code))].join(", ") || "CCIS, CEGS, CHASS, COFES",
      notes: "Active boarding house fire response zone east of Maharlika Highway, outside CSU Main Campus."
    });

    // 2. Past Incident: Ampayon Flood (Outside CSU, Purok 5–8 Creekside)
    const floodList = byTitle["Ampayon Flood"] || [];
    pins.push({
      id: "pin-ampayon-flood",
      kind: "past",
      badgeText: "Past",
      title: "Ampayon Flood",
      subtitle: "Purok 5–8 Low-Lying & Creekside Zone, Brgy. Ampayon (Outside CSU)",
      date: "Jun 14, 2026 & Nov 18, 2025",
      coords: ZONE_COORDS["Ampayon Flood"],
      radiusMeters: 120,
      affectedCount: floodList.length,
      colleges: [...new Set(floodList.map((r) => r.college_code))].join(", ") || "CAA, CED, CCIS",
      notes: "Recurring off-campus flood-prone residential & boarding house zone in Brgy. Ampayon."
    });

    // 3. Past Incident: Off-Campus Perimeter Incident (Outside CSU)
    const csuList = byTitle["CSU Incident"] || [];
    pins.push({
      id: "pin-csu-incident",
      kind: "past",
      badgeText: "Past",
      title: "CSU Incident",
      subtitle: "South Ampayon Off-Campus Boarding Perimeter, KM 7 NH1",
      date: "Nov 26, 2026",
      coords: ZONE_COORDS["CSU Incident"],
      radiusMeters: 90,
      affectedCount: csuList.length,
      colleges: [...new Set(csuList.map((r) => r.college_code))].join(", ") || "CEGS, CMNS, CHASS, COFES",
      notes: "Past off-campus emergency response along South Ampayon boarding houses; all cases resolved."
    });

    // 4. Historical Past Incidents from Seeded Records (All Outside CSU)
    const historicalEvents = [
      {
        title: "August 2025 Monsoon Surge",
        subtitle: "North Brgy. Ampayon – Tiniwisan Boundary (Outside CSU)",
        date: "Aug 22, 2025",
        notes: "Monsoon surge affecting off-campus student residences north of CSU."
      },
      {
        title: "February 2025 Shear Line Flood",
        subtitle: "Purok 6 & East Brgy. Ampayon Lowlands (Outside CSU)",
        date: "Feb 04, 2025",
        notes: "Heavy shear-line rainfall flooding off-campus boarding houses."
      },
      {
        title: "October 2024 Ampayon Flash Flood",
        subtitle: "Purok 3–5 Off-Campus Drainage Sector, Brgy. Ampayon",
        date: "Oct 15, 2024",
        notes: "2024 historical flash flood log outside campus gates."
      }
    ];

    historicalEvents.forEach((ev, idx) => {
      const list = byTitle[ev.title] || [];
      if (list.length > 0) {
        pins.push({
          id: `pin-hist-${idx}`,
          kind: "past",
          badgeText: "Past",
          title: ev.title,
          subtitle: ev.subtitle,
          date: ev.date,
          coords: ZONE_COORDS[ev.title],
          radiusMeters: 95,
          affectedCount: list.length,
          colleges: [...new Set(list.map((r) => r.college_code))].join(", "),
          notes: ev.notes
        });
      }
    });

    // 5. Safe Zones / Evacuation Hubs INSIDE CSU Main Campus (CSU Gym & CSU Library)
    CSU_SAFE_HUBS.forEach((hub) => pins.push({ ...hub }));

    // Include any dynamically added Evacuation Centers from Admin Panel (pinned inside CSU)
    (dashboardData.evacuation_centers || []).forEach((c, idx) => {
      const alreadyExists = pins.some((p) => p.title.toLowerCase() === c.name.trim().toLowerCase());
      if (!alreadyExists) {
        pins.push({
          id: `pin-center-${c.center_id}`,
          kind: "shelter",
          badgeText: "Safe Hub",
          title: c.name,
          subtitle: `${c.location} (Inside CSU Campus)`,
          date: `${c.status} · ${c.current_occupancy}/${c.max_capacity} occupancy`,
          coords: [8.9558 + idx * 0.0004, 125.5965 - idx * 0.0004],
          radiusMeters: 0,
          affectedCount: c.current_occupancy || 0,
          colleges: "All 7 CSU Colleges",
          notes: c.amenities || "University-designated evacuation center inside CSU."
        });
      }
    });

    // Include any newly recorded incidents created by Admin (using exact pinned coordinates when provided)
    (allIncidents || []).forEach((inc, idx) => {
      const exists = pins.some((p) => p.title.toLowerCase() === inc.title.trim().toLowerCase());
      if (!exists) {
        const isRecent = inc.status === "Active";
        const hasExactCoords = inc.latitude != null && inc.longitude != null;
        const fallback = OFF_CAMPUS_FALLBACK_COORDS[idx % OFF_CAMPUS_FALLBACK_COORDS.length];
        const coords = hasExactCoords ? [Number(inc.latitude), Number(inc.longitude)] : fallback;
        const locationLabel = inc.location_name || `${inc.hazard_type} · Off-Campus Brgy. Ampayon Sector`;

        pins.push({
          id: `pin-inc-${inc.incident_id}`,
          kind: isRecent ? "recent" : "past",
          badgeText: isRecent ? "Active" : "Past",
          title: inc.title,
          subtitle: locationLabel,
          date: inc.incident_date || "Recorded Event",
          coords,
          radiusMeters: 90,
          affectedCount: inc.student_count || 0,
          colleges: "CSU NSRC Monitored",
          notes: `${inc.hazard_type} incident pinned at ${locationLabel}${hasExactCoords ? ` (${coords[0].toFixed(5)}, ${coords[1].toFixed(5)})` : ""}.`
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

    // Subtle boundary highlight showing CSU Main Campus Safe Zone perimeter
    L.polygon(
      [
        [8.9583, 125.5944],
        [8.9583, 125.5977],
        [8.9539, 125.5977],
        [8.9539, 125.5944]
      ],
      {
        color: "#14532d",
        weight: 2,
        dashArray: "6 6",
        fillColor: "#22c55e",
        fillOpacity: 0.06
      }
    )
      .bindTooltip("Caraga State University (CSU) Main Campus — Safe Zone Perimeter", {
        direction: "top"
      })
      .addTo(map);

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


// Start Session Check on Load
checkSession();
