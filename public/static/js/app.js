/* =========================================================
   CSU NSRC — Frontend Application Controller
   Dedicated Views:
   1. CSU-NSRC Central Office Command Center (Admin)
   2. College Focal Workspace (7 Colleges)
   ========================================================= */

let currentUser = null;
let allIncidents = [];
let activeIncidentId = null;
let dashboardData = null;
let currentAdminView = "command";
let activeChatUserId = null;
let chatPollTimer = null;

// --- Boot & Session Check ---
document.addEventListener("DOMContentLoaded", async () => {
  await checkSession();
});

async function checkSession() {
  const res = await fetch("/api/session");
  const data = await res.json();
  if (data.authenticated) {
    currentUser = data.user;
    showWorkspace();
    await loadIncidents();
  } else {
    showLoginGate();
  }
}

function showLoginGate() {
  document.getElementById("loginGate").classList.remove("hidden");
  document.getElementById("appWorkspace").classList.add("hidden");
}

function showWorkspace() {
  document.getElementById("loginGate").classList.add("hidden");
  document.getElementById("appWorkspace").classList.remove("hidden");

  const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";
  document.getElementById("userRoleBadge").textContent = isAdmin ? "CENTRAL COMMAND" : `${currentUser.college_code} FOCAL`;
  document.getElementById("userDisplayName").textContent = currentUser.username;

  // Admin-only topbar controls
  document.querySelectorAll(".admin-only").forEach((el) => {
    el.classList.toggle("hidden", !isAdmin);
  });

  // Switch between Dedicated NSRC Command Center and Dedicated College Focal Portal
  const nsrcWorkspace = document.getElementById("nsrcAdminWorkspace");
  const focalWorkspace = document.getElementById("collegeFocalWorkspace");

  if (isAdmin) {
    nsrcWorkspace.classList.remove("hidden");
    focalWorkspace.classList.add("hidden");
    switchAdminView("command");
  } else {
    nsrcWorkspace.classList.add("hidden");
    focalWorkspace.classList.remove("hidden");
    document.getElementById("focalCollegeCodeBadge").textContent = `${currentUser.college_code} DISASTER FOCAL PORTAL`;
    document.getElementById("focalCollegeFullName").textContent = currentUser.college_name || currentUser.username;
  }

  refreshUnreadMessagesBadge();
  if (chatPollTimer) clearInterval(chatPollTimer);
  chatPollTimer = setInterval(pollMessagesAndUnread, 6000);
}

// --- Auth Tabs, Sign-In, Sign-Up, and Account Settings ---
function switchAuthTab(tab) {
  const signIn = tab === "signin";
  document.getElementById("tabSignIn").classList.toggle("active", signIn);
  document.getElementById("tabSignUp").classList.toggle("active", !signIn);
  document.getElementById("loginForm").classList.toggle("hidden", !signIn);
  document.getElementById("signupForm").classList.toggle("hidden", signIn);
  document.getElementById("loginError").classList.add("hidden");
  document.getElementById("signupError").classList.add("hidden");
  document.getElementById("signupSuccess").classList.add("hidden");
}

function togglePasswordVisibility(inputId, btn) {
  const input = document.getElementById(inputId);
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  btn.textContent = show ? "Hide" : "Show";
}

function onSignupEntityChange() {
  const isAdmin = document.getElementById("signupEntity").value === "CSU-NSRC";
  document.getElementById("signupAdminFields").classList.toggle("hidden", !isAdmin);
  document.getElementById("signupUnit").required = isAdmin;
  document.getElementById("signupAdminCode").required = isAdmin;
  if (!isAdmin) {
    document.getElementById("signupUnit").value = "";
    document.getElementById("signupAdminCode").value = "";
  }
}

document.getElementById("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errBox = document.getElementById("loginError");
  errBox.classList.add("hidden");

  const username = document.getElementById("loginUser").value;
  const account_username = document.getElementById("loginAccountUser").value.trim();
  const password = document.getElementById("loginPass").value;

  const res = await fetch("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, account_username, password }),
  });
  const data = await res.json();

  if (!res.ok) {
    errBox.textContent = data.error || "Login failed.";
    errBox.classList.remove("hidden");
    return;
  }

  document.getElementById("loginPass").value = "";
  await checkSession();
});

document.getElementById("signupForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errBox = document.getElementById("signupError");
  const okBox = document.getElementById("signupSuccess");
  errBox.classList.add("hidden");
  okBox.classList.add("hidden");

  const entity = document.getElementById("signupEntity").value;
  const unit = document.getElementById("signupUnit").value;
  const admin_code = document.getElementById("signupAdminCode").value;
  const full_name = document.getElementById("signupFullName").value.trim();
  const username = document.getElementById("signupUsername").value.trim();
  const email = document.getElementById("signupEmail").value.trim();
  const password = document.getElementById("signupPassword").value;
  const confirm = document.getElementById("signupPasswordConfirm").value;

  if (password !== confirm) {
    errBox.textContent = "Passwords do not match.";
    errBox.classList.remove("hidden");
    return;
  }

  const res = await fetch("/api/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entity, unit, admin_code, full_name, username, email, password }),
  });
  const data = await res.json();

  if (!res.ok) {
    errBox.textContent = data.error || "Sign-up failed.";
    errBox.classList.remove("hidden");
    return;
  }

  document.getElementById("signupForm").reset();
  onSignupEntityChange();
  switchAuthTab("signin");
  document.getElementById("loginUser").value = entity;
  document.getElementById("loginAccountUser").value = username;
  const loginErr = document.getElementById("loginError");
  loginErr.textContent = data.message || "Account created. Sign in below.";
  loginErr.style.background = "var(--success-soft)";
  loginErr.style.color = "var(--success)";
  loginErr.style.borderColor = "#86efac";
  loginErr.classList.remove("hidden");
  setTimeout(() => {
    loginErr.removeAttribute("style");
  }, 6000);
});

function openAccountModal() {
  document.getElementById("accountSignedInAs").textContent =
    `Signed in as ${currentUser.full_name} (${currentUser.username})`;
  document.getElementById("newUsernameInput").value = currentUser.username;
  document.getElementById("usernameConfirmPass").value = "";
  document.getElementById("currentPasswordInput").value = "";
  document.getElementById("newPasswordInput").value = "";
  document.getElementById("confirmNewPasswordInput").value = "";
  document.getElementById("usernameChangeMsg").classList.add("hidden");
  document.getElementById("passwordChangeMsg").classList.add("hidden");
  openModal("modalAccount");
}

function showAccountFeedback(elId, ok, text) {
  const el = document.getElementById(elId);
  el.className = ok ? "success-box" : "error-box";
  el.textContent = text;
  el.classList.remove("hidden");
}

async function submitUsernameChange(e) {
  e.preventDefault();
  const new_username = document.getElementById("newUsernameInput").value.trim();
  const password = document.getElementById("usernameConfirmPass").value;
  const res = await fetch("/api/account/username", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ new_username, password }),
  });
  const data = await res.json();
  if (!res.ok) {
    showAccountFeedback("usernameChangeMsg", false, data.error || "Could not update username.");
    return;
  }
  currentUser.username = data.username;
  document.getElementById("userDisplayName").textContent = data.username;
  document.getElementById("accountSignedInAs").textContent =
    `Signed in as ${currentUser.full_name} (${currentUser.username})`;
  document.getElementById("usernameConfirmPass").value = "";
  showAccountFeedback("usernameChangeMsg", true, data.message);
}

async function submitPasswordChange(e) {
  e.preventDefault();
  const current_password = document.getElementById("currentPasswordInput").value;
  const new_password = document.getElementById("newPasswordInput").value;
  const confirm = document.getElementById("confirmNewPasswordInput").value;
  if (new_password !== confirm) {
    showAccountFeedback("passwordChangeMsg", false, "New passwords do not match.");
    return;
  }
  const res = await fetch("/api/account/password", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ current_password, new_password }),
  });
  const data = await res.json();
  if (!res.ok) {
    showAccountFeedback("passwordChangeMsg", false, data.error || "Could not update password.");
    return;
  }
  document.getElementById("changePasswordForm").reset();
  showAccountFeedback("passwordChangeMsg", true, data.message);
}

async function handleLogout() {
  if (chatPollTimer) { clearInterval(chatPollTimer); chatPollTimer = null; }
  await fetch("/api/logout", { method: "POST" });
  currentUser = null;
  activeIncidentId = null;
  dashboardData = null;
  showLoginGate();
}

// --- Admin Sidebar Module Switching ---
function switchAdminView(viewName) {
  currentAdminView = viewName;
  document.querySelectorAll(".nsrc-nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.adminView === viewName);
  });
  document.querySelectorAll(".admin-module").forEach((mod) => {
    mod.classList.toggle("hidden", mod.id !== `adminView-${viewName}`);
  });
  if (viewName === "messages") {
    loadAdminThreads();
  }
  if (viewName === "hazard-map" && window.renderAmpayonRadarMap) {
    window.renderAmpayonRadarMap();
  }
}

// --- Incidents Management ---
async function loadIncidents() {
  const res = await fetch("/api/incidents");
  allIncidents = await res.json();

  const selector = document.getElementById("incidentSelector");
  const banner = document.getElementById("noIncidentBanner");

  if (!allIncidents.length) {
    selector.innerHTML = `<option value="">-- No Incidents Recorded --</option>`;
    activeIncidentId = null;
    banner.classList.remove("hidden");
    renderEmptyState();
    return;
  }

  banner.classList.add("hidden");
  selector.innerHTML = allIncidents
    .map(
      (inc) =>
        `<option value="${inc.incident_id}">[${inc.status}] ${escapeHtml(inc.title)} (${escapeHtml(inc.hazard_type)})</option>`
    )
    .join("");

  if (!activeIncidentId || !allIncidents.some((i) => i.incident_id === activeIncidentId)) {
    activeIncidentId = allIncidents[0].incident_id;
  }
  selector.value = activeIncidentId;

  renderAdminIncidentsRegistry();
  await loadDashboard(activeIncidentId);
}

document.getElementById("incidentSelector").addEventListener("change", async (e) => {
  if (!e.target.value) return;
  activeIncidentId = Number(e.target.value);
  await loadDashboard(activeIncidentId);
});

async function selectIncidentFromRegistry(incidentId) {
  activeIncidentId = incidentId;
  document.getElementById("incidentSelector").value = incidentId;
  await loadDashboard(incidentId);
  switchAdminView("command");
}

async function closeSelectedIncident() {
  if (!activeIncidentId) return;
  if (!confirm("Mark this calamity incident as Closed?")) return;
  await fetch(`/api/incidents/${activeIncidentId}/close`, { method: "PATCH" });
  await loadIncidents();
}

async function closeIncidentById(incidentId) {
  if (!confirm("Mark this calamity incident as Closed?")) return;
  await fetch(`/api/incidents/${incidentId}/close`, { method: "PATCH" });
  await loadIncidents();
}

async function deleteSelectedIncident() {
  if (!activeIncidentId) return;
  await deleteIncidentById(activeIncidentId);
}

async function deleteIncidentById(incidentId) {
  const inc = allIncidents.find((i) => i.incident_id === incidentId);
  const label = inc ? inc.title : `Incident #${incidentId}`;
  if (!confirm(`Delete "${label}" and its affected student and relief transaction records? This cannot be undone.`)) return;
  const res = await fetch(`/api/incidents/${incidentId}`, { method: "DELETE" });
  const data = await res.json();
  if (!res.ok) {
    alert(data.error || "Failed to delete incident.");
    return;
  }
  if (activeIncidentId === incidentId) {
    activeIncidentId = null;
  }
  await loadIncidents();
}

function renderAdminIncidentsRegistry() {
  const tbody = document.getElementById("adminIncidentsTableBody");
  if (!tbody) return;

  if (!allIncidents.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-state">No incidents recorded yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = allIncidents
    .map((inc) => {
      const hasCoords = inc.latitude != null && inc.longitude != null;
      const locHtml = inc.location_label
        ? `<div><strong>${escapeHtml(inc.location_label)}</strong></div>` +
          (hasCoords ? `<span class="text-muted text-sm">${Number(inc.latitude).toFixed(5)}, ${Number(inc.longitude).toFixed(5)}</span>` : "")
        : (hasCoords
            ? `<span class="text-muted text-sm">${Number(inc.latitude).toFixed(5)}, ${Number(inc.longitude).toFixed(5)}</span>`
            : `<span class="text-muted text-sm">Brgy. Ampayon, Butuan City</span>`);

      return `
      <tr>
        <td><strong>${escapeHtml(inc.title)}</strong></td>
        <td>${escapeHtml(inc.hazard_type)}</td>
        <td>${locHtml}</td>
        <td>${escapeHtml(inc.incident_date || "—")}</td>
        <td><strong>${inc.student_count || 0}</strong> students</td>
        <td><span class="badge ${inc.status === "Active" ? "badge-submitted" : "badge-resolved"}">${escapeHtml(inc.status)}</span></td>
        <td>
          <div class="action-btn-group">
            <button class="btn btn-ghost btn-sm" onclick="selectIncidentFromRegistry(${inc.incident_id})">Open Command</button>
            ${hasCoords ? `<button class="btn btn-ghost btn-sm" onclick="viewIncidentOnMap(${inc.incident_id})">View Pin</button>` : ""}
            ${inc.status === "Active" ? `<button class="btn btn-primary btn-sm" onclick="closeIncidentById(${inc.incident_id})">Close</button>` : ""}
            <button class="btn btn-danger btn-sm" onclick="deleteIncidentById(${inc.incident_id})">Delete</button>
          </div>
        </td>
      </tr>
    `;
    })
    .join("");
}

function viewIncidentOnMap(incidentId) {
  const inc = allIncidents.find((i) => i.incident_id === incidentId);
  switchAdminView("hazard-map");
  if (inc && inc.latitude != null && inc.longitude != null && window.focusAmpayonPin) {
    setTimeout(() => {
      window.focusAmpayonPin(`pin-inc-${inc.incident_id}`, [Number(inc.latitude), Number(inc.longitude)]);
    }, 150);
  }
}

// --- Load & Render Role-Specific Dashboards ---
function renderEmptyState() {
  if (currentUser.role === "CSU_NSRC_ADMIN") {
    document.getElementById("adminKpiTotal").textContent = "0";
    document.getElementById("adminKpiSubmitted").textContent = "0";
    document.getElementById("adminKpiProgress").textContent = "0";
    document.getElementById("adminKpiResolved").textContent = "0";
    document.getElementById("adminKpiStock").textContent = "0";
    document.getElementById("adminCollegeMatrixGrid").innerHTML = `<div class="empty-state">Record a calamity incident to initialize the 7-college command matrix.</div>`;
    document.getElementById("adminStudentsTableBody").innerHTML = `<tr><td colspan="8" class="empty-state">No active incident selected.</td></tr>`;
    if (window.renderAmpayonRadarMap) window.renderAmpayonRadarMap();
  } else {
    document.getElementById("focalKpiTotal").textContent = "0";
    document.getElementById("focalKpiSubmitted").textContent = "0";
    document.getElementById("focalKpiProgress").textContent = "0";
    document.getElementById("focalKpiResolved").textContent = "0";
    document.getElementById("focalStudentsTableBody").innerHTML = `<tr><td colspan="8" class="empty-state">Waiting for CSU NSRC Admin to record an active incident.</td></tr>`;
  }
}

async function loadDashboard(incidentId) {
  const res = await fetch(`/api/dashboard/${incidentId}`);
  dashboardData = await res.json();

  if (currentUser.role === "CSU_NSRC_ADMIN") {
    renderAdminDashboard();
  } else {
    renderCollegeFocalDashboard();
  }
}

// =========================================================
// A. RENDER DEDICATED CSU-NSRC CENTRAL OFFICE DASHBOARD
// =========================================================
function renderAdminDashboard() {
  const students = dashboardData.students;
  const total = students.length;
  const submitted = students.filter((s) => s.current_status === "Submitted").length;
  const inProgress = students.filter((s) => ["Received / Verified", "Action in Progress"].includes(s.current_status)).length;
  const resolved = students.filter((s) => ["Assisted / Sheltered", "Resolved"].includes(s.current_status)).length;
  const totalStock = dashboardData.inventory.reduce((sum, item) => sum + Number(item.quantity_on_hand || 0), 0);

  document.getElementById("adminKpiTotal").textContent = total;
  document.getElementById("adminKpiSubmitted").textContent = submitted;
  document.getElementById("adminKpiProgress").textContent = inProgress;
  document.getElementById("adminKpiResolved").textContent = resolved;
  document.getElementById("adminKpiStock").textContent = totalStock;

  renderAdminCollegeMatrix();
  renderAdminStudentsTable();
  renderAdminCenters();
  renderAdminLogistics();
  renderAdminPartners();
  if (window.renderAmpayonRadarMap) {
    window.renderAmpayonRadarMap();
  }
}

function renderAdminCollegeMatrix() {
  const grid = document.getElementById("adminCollegeMatrixGrid");
  grid.innerHTML = dashboardData.college_stats
    .map(
      (c) => `
      <div class="college-card" onclick="filterByCollege('${c.college_code}')">
        <div class="college-card-top">
          <span class="college-code">${escapeHtml(c.college_code)}</span>
          <span class="college-total">${c.total_affected}</span>
        </div>
        <div class="college-name">${escapeHtml(c.college_name)}</div>
        <div class="college-pills">
          <span class="mini-pill pill-sub">Pending: ${c.submitted}</span>
          <span class="mini-pill pill-prog">Active: ${c.in_progress}</span>
          <span class="mini-pill pill-done">Done: ${Number(c.sheltered) + Number(c.resolved)}</span>
        </div>
      </div>
    `
    )
    .join("");
}

function filterByCollege(code) {
  document.getElementById("adminFilterCollege").value = code;
  renderAdminStudentsTable();
}

function renderAdminStudentsTable() {
  const tbody = document.getElementById("adminStudentsTableBody");
  const collegeFilter = document.getElementById("adminFilterCollege").value;
  const statusFilter = document.getElementById("adminFilterStatus").value;
  const query = document.getElementById("adminSearchStudent").value.trim().toLowerCase();

  let list = dashboardData.students;
  if (collegeFilter !== "ALL") list = list.filter((s) => s.college_code === collegeFilter);
  if (statusFilter !== "ALL") list = list.filter((s) => s.current_status === statusFilter);
  if (query) {
    list = list.filter(
      (s) =>
        s.student_id.toLowerCase().includes(query) ||
        s.full_name.toLowerCase().includes(query) ||
        s.address.toLowerCase().includes(query) ||
        (s.boarding_house || "").toLowerCase().includes(query)
    );
  }

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="empty-state">No affected student records match the current filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map(
      (s) => `
      <tr>
        <td><strong>${escapeHtml(s.college_code)}</strong></td>
        <td>
          <strong>${escapeHtml(s.full_name)}</strong>
          <span class="block text-muted text-sm">ID: ${escapeHtml(s.student_id)}</span>
        </td>
        <td>${escapeHtml(s.program)}</td>
        <td>
          ${s.boarding_house ? `<strong>BH: ${escapeHtml(s.boarding_house)}</strong><br/>` : ""}
          ${escapeHtml(s.address)}
          ${s.contact_number ? `<span class="block text-muted text-sm">${escapeHtml(s.contact_number)}</span>` : ""}
        </td>
        <td>${escapeHtml(s.impact_type)}</td>
        <td>${renderStatusBadge(s.current_status)}</td>
        <td>${s.center_name ? escapeHtml(s.center_name) : '<span class="text-muted">Unassigned</span>'}</td>
        <td>
          <div class="action-btn-group">
            <button class="btn btn-primary btn-sm" onclick="openStatusModal(${s.record_id})">Verify / Update</button>
            <button class="btn btn-ghost btn-sm" onclick="openEditStudentModal(${s.record_id})">Edit</button>
            <button class="btn btn-ghost btn-sm" onclick="openLogsModal(${s.record_id}, '${escapeJs(s.full_name)}')">Logs</button>
          </div>
        </td>
      </tr>
    `
    )
    .join("");
}

function renderAdminCenters() {
  const grid = document.getElementById("adminCentersGrid");
  const centers = dashboardData.evacuation_centers;

  if (!centers.length) {
    grid.innerHTML = `<div class="empty-state">No evacuation centers configured yet. Click "+ Add Evacuation Center" to create one.</div>`;
    return;
  }

  grid.innerHTML = centers
    .map((c) => {
      const pct = Math.min(100, Math.round((c.current_occupancy / c.max_capacity) * 100));
      const barClass = pct >= 100 ? "full" : pct >= 85 ? "warn" : "";
      const badgeClass = c.status === "Full" ? "badge-low" : c.status === "Near Full" ? "badge-submitted" : "badge-ok";
      return `
        <div class="center-card">
          <div class="center-top">
            <div>
              <strong>${escapeHtml(c.name)}</strong>
              <span class="block text-muted text-sm">${escapeHtml(c.location)}</span>
            </div>
            <span class="badge ${badgeClass}">${escapeHtml(c.status)}</span>
          </div>
          <div class="progress-bar"><div class="progress-fill ${barClass}" style="width:${pct}%"></div></div>
          <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.82rem;">
            <span><strong>${c.current_occupancy}</strong> / ${c.max_capacity} occupied (${pct}%)</span>
            <span>Assigned: <strong>${c.assigned_students_count}</strong></span>
          </div>
          <p class="text-muted text-sm" style="margin-top:0.45rem;">${escapeHtml(c.amenities || "Standard campus shelter")}</p>
          <div class="action-btn-group" style="margin-top:0.75rem;">
            <button class="btn btn-ghost btn-sm" onclick="adjustOccupancy(${c.center_id}, 1)">+1 Person</button>
            <button class="btn btn-ghost btn-sm" onclick="adjustOccupancy(${c.center_id}, -1)">-1 Person</button>
          </div>
        </div>
      `;
    })
    .join("");
}

function formatExpirationCell(item) {
  const exp = item.expiration_date;
  const editBtn = `<button type="button" class="exp-edit-btn" onclick="editItemExpiration(${item.item_id}, '${exp || ""}')" title="Set or update expiration date">${exp ? "Edit" : "+ Set"}</button>`;
  if (!exp) {
    return `<div class="exp-cell"><span class="badge badge-exp-none">Non-perishable</span>${editBtn}</div>`;
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expDate = new Date(exp + "T00:00:00");
  const days = Math.round((expDate - today) / 86400000);
  let badgeClass = "badge-ok";
  let note = "";
  if (days < 0) {
    badgeClass = "badge-expired";
    note = " (Expired)";
  } else if (days <= 30) {
    badgeClass = "badge-exp-urgent";
    note = days === 0 ? " (Today)" : ` (${days}d left)`;
  } else if (days <= 90) {
    badgeClass = "badge-exp-warn";
    note = ` (${days}d left)`;
  }
  return `<div class="exp-cell"><span class="badge ${badgeClass}">${escapeHtml(exp)}${note}</span>${editBtn}</div>`;
}

function formatIsoDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
}

function formatArrivalCell(item) {
  const arrived = item.date_arrived || formatIsoDate(item.last_received_at);
  if (!arrived) {
    return `<span class="text-muted text-sm">Not logged</span>`;
  }
  return `<strong>${escapeHtml(arrived)}</strong>`;
}

function formatInputtedByCell(item) {
  const who = item.inputted_by || "CSU-NSRC";
  const when = formatIsoDate(item.created_at) || item.date_arrived || "";
  if (!when) {
    return `<strong>${escapeHtml(who)}</strong>`;
  }
  return `<strong>${escapeHtml(who)}</strong><span class="block text-muted text-sm">${escapeHtml(when)}</span>`;
}

async function editItemExpiration(itemId, currentExp) {
  const item = (dashboardData.inventory || []).find((x) => x.item_id === itemId);
  const arrived = item ? (item.date_arrived || formatIsoDate(item.last_received_at)) : "";
  const label = item ? item.item_name : "this item";
  const hint = arrived ? `
Arrived at NSRC office: ${arrived} (expiration cannot be earlier).` : "";
  const entered = prompt(
    `Expiration date for "${label}" (YYYY-MM-DD).
Leave blank and press OK to mark as non-perishable.${hint}`,
    currentExp || ""
  );
  if (entered === null) return;
  const trimmed = entered.trim();
  if (trimmed && !/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    alert("Please enter the date as YYYY-MM-DD (for example, 2026-12-31).");
    return;
  }
  if (trimmed && arrived && trimmed < arrived) {
    alert(`Expiration date (${trimmed}) cannot be earlier than the arrival date at the NSRC office (${arrived}).`);
    return;
  }
  const res = await fetch(`/api/inventory/${itemId}/expiration`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ expiration_date: trimmed || null }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert(data.error || "Could not update expiration date.");
    return;
  }
  await loadDashboard(activeIncidentId);
}

function renderAdminLogistics() {
  const invBody = document.getElementById("adminInventoryTableBody");
  const txBody = document.getElementById("adminTransactionsTableBody");
  const inv = dashboardData.inventory;
  const txs = dashboardData.transactions;

  invBody.innerHTML = inv.length
    ? inv
        .map((item) => {
          const isLow = item.quantity_on_hand <= item.reorder_threshold;
          const received = item.total_received ?? item.quantity_on_hand;
          const released = item.total_released ?? 0;
          return `
            <tr>
              <td><strong>${escapeHtml(item.item_name)}</strong></td>
              <td>${escapeHtml(item.category)}</td>
              <td>${formatInputtedByCell(item)}</td>
              <td>${formatArrivalCell(item)}</td>
              <td>${formatExpirationCell(item)}</td>
              <td><strong>${received}</strong> ${escapeHtml(item.unit)}</td>
              <td><strong>${released}</strong> ${escapeHtml(item.unit)}</td>
              <td><strong>${item.quantity_on_hand}</strong> ${escapeHtml(item.unit)}</td>
              <td><span class="badge ${isLow ? "badge-low" : "badge-ok"}">${isLow ? "Low Stock" : "Adequate"}</span></td>
            </tr>
          `;
        })
        .join("")
    : `<tr><td colspan="9" class="empty-state">No relief items in inventory yet.</td></tr>`;

  txBody.innerHTML = txs.length
    ? txs
        .map(
          (t) => `
          <tr>
            <td><span class="badge ${t.tx_type === "IN" ? "badge-ok" : "badge-submitted"}">${t.tx_type}</span></td>
            <td>${escapeHtml(t.item_name)}</td>
            <td><strong>${t.quantity}</strong> ${escapeHtml(t.unit)}</td>
            <td>
              ${escapeHtml(t.source_or_recipient)}
              ${t.institution_name ? `<span class="block text-muted text-sm">Partner: ${escapeHtml(t.institution_name)}</span>` : ""}
            </td>
          </tr>
        `
        )
        .join("")
    : `<tr><td colspan="4" class="empty-state">No relief stock movements logged for this incident yet.</td></tr>`;

  // Populate transaction modal selects
  document.getElementById("txItemSelect").innerHTML = inv.length
    ? inv.map((i) => `<option value="${i.item_id}">${escapeHtml(i.item_name)} (On hand: ${i.quantity_on_hand} ${escapeHtml(i.unit)})</option>`).join("")
    : `<option value="" disabled selected>-- Add an inventory item first --</option>`;

  document.getElementById("txPartnerSelect").innerHTML =
    `<option value="">-- Direct / Internal CSU Stock --</option>` +
    dashboardData.partners.map((p) => `<option value="${p.partner_id}">${escapeHtml(p.institution_name)}</option>`).join("");
}

function renderAdminPartners() {
  const tbody = document.getElementById("adminPartnersTableBody");
  const partners = dashboardData.partners;
  tbody.innerHTML = partners.length
    ? partners
        .map(
          (p) => `
          <tr>
            <td><strong>${escapeHtml(p.institution_name)}</strong></td>
            <td>${escapeHtml(p.partner_type)}</td>
            <td>${escapeHtml(p.contact_person || "—")}</td>
            <td>${escapeHtml(p.contact_details || "—")}</td>
          </tr>
        `
        )
        .join("")
    : `<tr><td colspan="4" class="empty-state">No partner institutions registered yet.</td></tr>`;
}

// =========================================================
// B. RENDER DEDICATED COLLEGE FOCAL DASHBOARD (7 COLLEGES)
// =========================================================
function renderCollegeFocalDashboard() {
  const students = dashboardData.students;
  const total = students.length;
  const submitted = students.filter((s) => s.current_status === "Submitted").length;
  const inProgress = students.filter((s) => ["Received / Verified", "Action in Progress"].includes(s.current_status)).length;
  const resolved = students.filter((s) => ["Assisted / Sheltered", "Resolved"].includes(s.current_status)).length;

  document.getElementById("focalKpiTotal").textContent = total;
  document.getElementById("focalKpiSubmitted").textContent = submitted;
  document.getElementById("focalKpiProgress").textContent = inProgress;
  document.getElementById("focalKpiResolved").textContent = resolved;

  renderFocalStudentsTable();
  renderFocalCentersList();
}

function renderFocalStudentsTable() {
  const tbody = document.getElementById("focalStudentsTableBody");
  const statusFilter = document.getElementById("focalFilterStatus").value;
  const query = document.getElementById("focalSearchStudent").value.trim().toLowerCase();

  let list = dashboardData.students;
  if (statusFilter !== "ALL") list = list.filter((s) => s.current_status === statusFilter);
  if (query) {
    list = list.filter(
      (s) =>
        s.student_id.toLowerCase().includes(query) ||
        s.full_name.toLowerCase().includes(query) ||
        s.address.toLowerCase().includes(query) ||
        (s.boarding_house || "").toLowerCase().includes(query)
    );
  }

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="empty-state">No submitted student reports for ${escapeHtml(currentUser.college_code)} yet. Click "+ Submit Affected Student" to report.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map(
      (s) => `
      <tr>
        <td><strong>${escapeHtml(s.student_id)}</strong></td>
        <td><strong>${escapeHtml(s.full_name)}</strong></td>
        <td>${escapeHtml(s.program)}</td>
        <td>
          ${s.boarding_house ? `<strong>BH: ${escapeHtml(s.boarding_house)}</strong><br/>` : ""}
          ${escapeHtml(s.address)}
          ${s.contact_number ? `<span class="block text-muted text-sm">${escapeHtml(s.contact_number)}</span>` : ""}
        </td>
        <td>${escapeHtml(s.impact_type)}</td>
        <td>${renderStatusBadge(s.current_status)}</td>
        <td>${s.center_name ? escapeHtml(s.center_name) : '<span class="text-muted">Pending NSRC</span>'}</td>
        <td>
          <div class="action-btn-group">
            <button class="btn btn-primary btn-sm" onclick="openEditStudentModal(${s.record_id})">Update Report</button>
            <button class="btn btn-ghost btn-sm" onclick="openLogsModal(${s.record_id}, '${escapeJs(s.full_name)}')">NSRC Updates</button>
          </div>
        </td>
      </tr>
    `
    )
    .join("");
}

function renderFocalCentersList() {
  const container = document.getElementById("focalCentersList");
  const centers = dashboardData.evacuation_centers;

  if (!centers.length) {
    container.innerHTML = `<div class="empty-state">No evacuation centers opened yet by CSU NSRC.</div>`;
    return;
  }

  container.innerHTML = centers
    .map((c) => {
      const pct = Math.min(100, Math.round((c.current_occupancy / c.max_capacity) * 100));
      const barClass = pct >= 100 ? "full" : pct >= 85 ? "warn" : "";
      const badgeClass = c.status === "Full" ? "badge-low" : c.status === "Near Full" ? "badge-submitted" : "badge-ok";
      return `
        <div class="center-card">
          <div class="center-top">
            <div>
              <strong>${escapeHtml(c.name)}</strong>
              <span class="block text-muted text-sm">${escapeHtml(c.location)}</span>
            </div>
            <span class="badge ${badgeClass}">${escapeHtml(c.status)}</span>
          </div>
          <div class="progress-bar"><div class="progress-fill ${barClass}" style="width:${pct}%"></div></div>
          <div style="font-size:0.8rem;">
            <strong>${c.current_occupancy}</strong> / ${c.max_capacity} occupied (${pct}%)
          </div>
          <p class="text-muted text-sm" style="margin-top:0.35rem;">${escapeHtml(c.amenities || "Standard campus shelter")}</p>
        </div>
      `;
    })
    .join("");
}

// =========================================================
// C. MODALS & FORM SUBMISSIONS
// =========================================================
function openModal(id) {
  document.getElementById(id).classList.remove("hidden");
}

function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
}

function openAddInventoryModal() {
  const form = document.getElementById("inventoryItemForm");
  form.reset();
  document.getElementById("inventoryItemError").classList.add("hidden");
  const todayPht = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
  const arrivedInput = document.getElementById("newItemDateArrived");
  const expInput = document.getElementById("newItemExpirationDate");
  arrivedInput.min = todayPht;
  arrivedInput.value = todayPht;
  expInput.min = todayPht;
  openModal("modalInventoryItem");
}

document.getElementById("newItemDateArrived").addEventListener("change", (e) => {
  const arrived = e.target.value;
  const expInput = document.getElementById("newItemExpirationDate");
  expInput.min = arrived || "";
  if (arrived && expInput.value && expInput.value < arrived) {
    expInput.value = "";
  }
});

// 1. Submit New Affected Student
function openSubmitStudentModal() {
  if (!activeIncidentId) {
    alert("CSU NSRC Central Admin must record a calamity incident first.");
    return;
  }
  document.getElementById("studentForm").reset();
  document.getElementById("studentFormError").classList.add("hidden");
  const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";
  document.getElementById("studentCollegeSelectWrap").classList.toggle("hidden", !isAdmin);
  document.getElementById("studentCollegeId").required = isAdmin;
  openModal("modalStudent");
}

document.getElementById("studentForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errBox = document.getElementById("studentFormError");
  errBox.classList.add("hidden");

  const payload = Object.fromEntries(new FormData(e.target).entries());
  payload.incident_id = activeIncidentId;

  const res = await fetch("/api/students", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();

  if (!res.ok) {
    errBox.textContent = data.error || "Failed to submit student report.";
    errBox.classList.remove("hidden");
    return;
  }

  closeModal("modalStudent");
  await loadDashboard(activeIncidentId);
});

// 2. Edit / Update Submitted Student Record (College Focal & Admin)
function openEditStudentModal(recordId) {
  const student = dashboardData.students.find((s) => s.record_id === recordId);
  if (!student) return;

  document.getElementById("editRecordId").value = recordId;
  document.getElementById("editStudentMeta").innerHTML = `<strong>${escapeHtml(student.college_code)}</strong> &bull; Student ID: <strong>${escapeHtml(student.student_id)}</strong> &bull; Current Status: <strong>${escapeHtml(student.current_status)}</strong>`;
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
  const recordId = document.getElementById("editRecordId").value;

  const payload = {
    full_name: document.getElementById("editFullName").value,
    program: document.getElementById("editProgram").value,
    address: document.getElementById("editAddress").value,
    boarding_house: document.getElementById("editBoardingHouse").value,
    contact_number: document.getElementById("editContactNumber").value,
    impact_type: document.getElementById("editImpactType").value,
    update_note: document.getElementById("editUpdateNote").value,
  };

  const res = await fetch(`/api/students/${recordId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (res.ok) {
    closeModal("modalEditStudent");
    await loadDashboard(activeIncidentId);
  }
});

// 3. CSU NSRC Status Update & Shelter Assignment
function openStatusModal(recordId) {
  const student = dashboardData.students.find((s) => s.record_id === recordId);
  if (!student) return;

  document.getElementById("statusRecordId").value = recordId;
  document.getElementById("statusStudentSummary").innerHTML =
    `<strong>[${escapeHtml(student.college_code)}] ${escapeHtml(student.full_name)}</strong> (${escapeHtml(student.student_id)})<br/>` +
    `${student.boarding_house ? `Boarding House: <strong>${escapeHtml(student.boarding_house)}</strong> &bull; ` : ""}` +
    `Impact: ${escapeHtml(student.impact_type)}`;
  document.getElementById("statusSelect").value = student.current_status;
  document.getElementById("statusActionNote").value = "";
  document.getElementById("statusError").classList.add("hidden");

  const centerSel = document.getElementById("statusCenterSelect");
  centerSel.innerHTML =
    `<option value="">-- No Shelter Assignment --</option>` +
    dashboardData.evacuation_centers
      .map(
        (c) =>
          `<option value="${c.center_id}" ${student.assigned_center_id === c.center_id ? "selected" : ""}>${escapeHtml(c.name)} (${c.current_occupancy}/${c.max_capacity})</option>`
      )
      .join("");

  openModal("modalStatus");
}

document.getElementById("statusForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errBox = document.getElementById("statusError");
  errBox.classList.add("hidden");

  const recordId = document.getElementById("statusRecordId").value;
  const payload = {
    status: document.getElementById("statusSelect").value,
    assigned_center_id: document.getElementById("statusCenterSelect").value || null,
    action_taken: document.getElementById("statusActionNote").value,
  };

  const res = await fetch(`/api/students/${recordId}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();

  if (!res.ok) {
    errBox.textContent = data.error || "Update failed.";
    errBox.classList.remove("hidden");
    return;
  }

  closeModal("modalStatus");
  await loadDashboard(activeIncidentId);
});

// 4. Audit Logs Viewer
async function openLogsModal(recordId, studentName) {
  document.getElementById("logsStudentTitle").textContent = `Official Action History for ${studentName}`;
  const timeline = document.getElementById("logsTimeline");
  timeline.innerHTML = `<p class="text-muted text-sm">Loading audit trail...</p>`;
  openModal("modalLogs");

  const res = await fetch(`/api/students/${recordId}/logs`);
  const logs = await res.json();

  timeline.innerHTML = logs.length
    ? logs
        .map(
          (l) => `
          <div class="timeline-item">
            <strong>${escapeHtml(l.status)}</strong>
            <p class="text-sm">${escapeHtml(l.action_taken)}</p>
            <span class="timeline-meta">By ${escapeHtml(l.username)} &bull; ${escapeHtml(l.logged_at)}</span>
          </div>
        `
        )
        .join("")
    : `<p class="text-muted text-sm">No action logs recorded yet.</p>`;
}

// 5. Record & Pin New Incident (CSU NSRC Admin)
document.getElementById("incidentForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errBox = document.getElementById("incidentFormError");
  if (errBox) errBox.classList.add("hidden");

  const payload = Object.fromEntries(new FormData(e.target).entries());
  const lat = parseFloat(payload.latitude);
  const lng = parseFloat(payload.longitude);

  if (Number.isNaN(lat) || Number.isNaN(lng)) {
    if (errBox) {
      errBox.textContent = "Please click on the Brgy. Ampayon map or enter valid Latitude and Longitude coordinates.";
      errBox.classList.remove("hidden");
    }
    return;
  }

  const res = await fetch("/api/incidents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    if (errBox) {
      errBox.textContent = data.error || "Could not pin incident.";
      errBox.classList.remove("hidden");
    }
    return;
  }

  e.target.reset();
  closeModal("modalIncident");
  activeIncidentId = data.incident_id;
  await loadIncidents();

  if (currentAdminView !== "hazard-map") {
    switchAdminView("hazard-map");
  } else if (window.renderAmpayonRadarMap) {
    window.renderAmpayonRadarMap();
  }
  if (window.focusAmpayonPin) {
    window.focusAmpayonPin(`pin-inc-${data.incident_id}`, [lat, lng]);
  }
});

// 6. Add Evacuation Center
document.getElementById("centerForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  const res = await fetch("/api/centers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (res.ok) {
    e.target.reset();
    closeModal("modalCenter");
    await loadDashboard(activeIncidentId);
  }
});

async function adjustOccupancy(centerId, delta) {
  await fetch(`/api/centers/${centerId}/occupancy`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ delta }),
  });
  await loadDashboard(activeIncidentId);
}

// 7. Add Relief Inventory Item
document.getElementById("inventoryItemForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errBox = document.getElementById("inventoryItemError");
  errBox.classList.add("hidden");
  const payload = Object.fromEntries(new FormData(e.target).entries());
  payload.incident_id = activeIncidentId;
  const res = await fetch("/api/inventory", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    errBox.textContent = data.error || "Could not save relief item.";
    errBox.classList.remove("hidden");
    return;
  }
  e.target.reset();
  closeModal("modalInventoryItem");
  await loadDashboard(activeIncidentId);
});

// 8. Record Relief Stock-In / Release
document.getElementById("transactionForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errBox = document.getElementById("txError");
  errBox.classList.add("hidden");

  const payload = Object.fromEntries(new FormData(e.target).entries());
  payload.incident_id = activeIncidentId;

  const res = await fetch("/api/inventory/transactions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();

  if (!res.ok) {
    errBox.textContent = data.error || "Transaction failed.";
    errBox.classList.remove("hidden");
    return;
  }

  e.target.reset();
  closeModal("modalTransaction");
  await loadDashboard(activeIncidentId);
});

// 9. Register Partner Institution
document.getElementById("partnerForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  const res = await fetch("/api/partners", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (res.ok) {
    e.target.reset();
    closeModal("modalPartner");
    await loadDashboard(activeIncidentId);
  }
});

// 10. Export Aftermath Report CSV
function exportAftermathReport() {
  if (!activeIncidentId) {
    alert("Please record or select a calamity incident first.");
    return;
  }
  window.location.href = `/api/incidents/${activeIncidentId}/export`;
}

// =========================================================
// D. PRIVATE MESSAGING (COLLEGE FOCALS <-> CSU-NSRC)
// =========================================================
async function refreshUnreadMessagesBadge() {
  if (!currentUser) return;
  const res = await fetch("/api/messages/unread");
  if (!res.ok) return;
  const { unread } = await res.json();
  const badgeId = currentUser.role === "CSU_NSRC_ADMIN" ? "adminMsgBadge" : "focalMsgBadge";
  const badge = document.getElementById(badgeId);
  if (!badge) return;
  badge.textContent = unread;
  badge.classList.toggle("hidden", !unread);
}

async function pollMessagesAndUnread() {
  if (!currentUser) return;
  await refreshUnreadMessagesBadge();
  if (currentUser.role === "CSU_NSRC_ADMIN" && currentAdminView === "messages") {
    await loadAdminThreads(true);
    if (activeChatUserId) await loadChatMessages("adminChatMessages", activeChatUserId);
  } else if (currentUser.role === "COLLEGE_FOCAL" && !document.getElementById("modalFocalMessages").classList.contains("hidden")) {
    await loadChatMessages("focalChatMessages", null);
  }
}

async function loadAdminThreads(keepSelection = false) {
  const res = await fetch("/api/messages/threads");
  if (!res.ok) return;
  const threads = await res.json();
  const list = document.getElementById("adminThreadList");

  if (!threads.length) {
    list.innerHTML = `<div class="empty-state">No college accounts found.</div>`;
    return;
  }

  if (!keepSelection || !threads.some((t) => t.user_id === activeChatUserId)) {
    activeChatUserId = threads[0].user_id;
  }

  list.innerHTML = threads
    .map(
      (t) => `
      <button type="button" class="chat-thread-btn ${t.user_id === activeChatUserId ? "active" : ""}" onclick="selectAdminThread(${t.user_id}, '${escapeJs(t.username)}', '${escapeJs(t.full_name)}')">
        <div>
          <strong>${escapeHtml(t.username)}</strong>
          <small>${t.last_body ? escapeHtml(t.last_body) : "No messages yet"}</small>
        </div>
        ${t.unread ? `<span class="nav-unread-pill">${t.unread}</span>` : ""}
      </button>
    `
    )
    .join("");

  const current = threads.find((t) => t.user_id === activeChatUserId);
  if (current) {
    document.getElementById("adminChatHeader").textContent = `Private thread with ${current.username} (${current.full_name})`;
    document.getElementById("adminChatInput").disabled = false;
    document.getElementById("adminChatSend").disabled = false;
    await loadChatMessages("adminChatMessages", activeChatUserId);
  }
}

async function selectAdminThread(userId, username, fullName) {
  activeChatUserId = userId;
  document.getElementById("adminChatHeader").textContent = `Private thread with ${username} (${fullName})`;
  document.getElementById("adminChatInput").disabled = false;
  document.getElementById("adminChatSend").disabled = false;
  await loadAdminThreads(true);
}

async function openFocalMessagesModal() {
  openModal("modalFocalMessages");
  await loadChatMessages("focalChatMessages", null);
  document.getElementById("focalChatInput").focus();
}

function closeFocalMessagesModal() {
  closeModal("modalFocalMessages");
}

async function loadChatMessages(containerId, withUserId) {
  const url = withUserId ? `/api/messages?with=${withUserId}` : "/api/messages";
  const res = await fetch(url);
  if (!res.ok) return;
  const rows = await res.json();
  const box = document.getElementById(containerId);
  const wasAtBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;

  box.innerHTML = rows.length
    ? rows
        .map((m) => {
          const mine = m.sender_id === currentUser.user_id;
          return `
            <div class="chat-bubble ${mine ? "mine" : "theirs"}">
              <div>${escapeHtml(m.body)}</div>
              <span class="chat-bubble-meta">${mine ? "You" : escapeHtml(m.username)} &bull; ${escapeHtml(String(m.created_at).replace("T", " ").slice(0, 16))}</span>
            </div>
          `;
        })
        .join("")
    : `<div class="empty-state">No messages yet. Start the conversation below.</div>`;

  if (wasAtBottom || rows.length <= 20) {
    box.scrollTop = box.scrollHeight;
  }
  refreshUnreadMessagesBadge();
}

async function sendChatMessage(e, isAdmin) {
  e.preventDefault();
  const input = document.getElementById(isAdmin ? "adminChatInput" : "focalChatInput");
  const body = input.value.trim();
  if (!body) return;

  const payload = isAdmin ? { to_user_id: activeChatUserId, body } : { body };
  const res = await fetch("/api/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json();
    alert(err.error || "Message failed to send.");
    return;
  }
  input.value = "";
  if (isAdmin) {
    await loadAdminThreads(true);
  } else {
    await loadChatMessages("focalChatMessages", null);
  }
}

// --- Helpers ---
function renderStatusBadge(status) {
  const map = {
    Submitted: "badge-submitted",
    "Received / Verified": "badge-verified",
    "Action in Progress": "badge-progress",
    "Assisted / Sheltered": "badge-sheltered",
    Resolved: "badge-resolved",
  };
  return `<span class="badge ${map[status] || "badge-submitted"}">${escapeHtml(status)}</span>`;
}

function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeJs(str) {
  return String(str || "").replace(/\/g, "\\").replace(/'/g, "\'");
}

// =========================================================
// E. BRGY. AMPAYON, BUTUAN CITY HAZARD RADAR MAP & PIN PICKER
// =========================================================
(function setupAmpayonHazardMap() {
  const AMPAYON_CENTER = [8.9562, 125.5982];

  // Historical & Baseline Ampayon / CSU Perimeter Incident Reference Pins
  const AMPAYON_BASE_INCIDENTS = [
    {
      id: "amp-past-1",
      kind: "past",
      badgeText: "Past",
      title: "Typhoon Odette & Shear Line Boarding House Surge",
      subtitle: "Purok 2–3 Highway Boarding Strip, Brgy. Ampayon",
      date: "Dec 2021 – Jan 2022 (Historical Record)",
      coords: [8.9558, 125.6002],
      radiusMeters: 130,
      affectedCount: 48,
      colleges: "CEGS, CCIS, CAA, CED",
      notes: "Roof damage & power outage across off-campus student boarding houses along Maharlika Highway."
    },
    {
      id: "amp-past-2",
      kind: "past",
      badgeText: "Past",
      title: "Ampayon Creek & Lowland Flash Flood",
      subtitle: "Purok 5–8 Creekside Lowlands, Brgy. Ampayon",
      date: "Feb 2024 (Shear Line Trough)",
      coords: [8.9596, 125.6018],
      radiusMeters: 150,
      affectedCount: 34,
      colleges: "COFES, CAA, CHASS, CMNS",
      notes: "Knee-to-waist floodwaters stranded student boarders; NSRC deployed rescue & relief packs."
    },
    {
      id: "amp-past-3",
      kind: "past",
      badgeText: "Past",
      title: "South Ampayon Commercial & Dormitory Fire Alert",
      subtitle: "South Ampayon Boarding Perimeter, KM 7 NH1",
      date: "Oct 2024 (Past Incident)",
      coords: [8.9522, 125.5956],
      radiusMeters: 95,
      affectedCount: 12,
      colleges: "CEGS, CCIS",
      notes: "Electrical fire contained near student dormitories; temporary shelter provided at CSU Gym."
    },
    {
      id: "amp-past-4",
      kind: "past",
      badgeText: "Past",
      title: "Tiniwisan–Ampayon Drainage Overflow",
      subtitle: "North Brgy. Ampayon Boundary, Butuan City",
      date: "Jan 2025 (Past Incident)",
      coords: [8.9612, 125.5995],
      radiusMeters: 110,
      affectedCount: 19,
      colleges: "CED, CHASS, CMNS",
      notes: "Heavy rainfall caused culvert overflow affecting commuter & boarding students."
    }
  ];

  // Fallback coordinates in Brgy. Ampayon if a legacy incident has no saved coordinates
  const OFF_CAMPUS_FALLBACK_COORDS = [
    [8.9579, 125.6009],
    [8.9541, 125.5994],
    [8.9601, 125.5979],
    [8.9533, 125.6015],
    [8.9588, 125.6024]
  ];

  let map = null;
  let markerLayer = null;
  let activeFilter = "ALL";
  let selectedPinId = null;
  const markerLookup = {};

  function buildPins() {
    const pins = [...AMPAYON_BASE_INCIDENTS];

    (allIncidents || []).forEach((inc, idx) => {
      const exists = pins.some((p) => p.title.toLowerCase() === inc.title.trim().toLowerCase());
      if (!exists) {
        const isRecent = inc.status === "Active";
        const hasExactCoords =
          inc.latitude != null &&
          inc.longitude != null &&
          !Number.isNaN(Number(inc.latitude)) &&
          !Number.isNaN(Number(inc.longitude));
        const coords = hasExactCoords
          ? [Number(inc.latitude), Number(inc.longitude)]
          : OFF_CAMPUS_FALLBACK_COORDS[idx % OFF_CAMPUS_FALLBACK_COORDS.length];
        const subtitle = inc.location_label
          ? `${inc.location_label} (${inc.hazard_type})`
          : `${inc.hazard_type} · Brgy. Ampayon, Butuan City`;

        pins.push({
          id: `pin-inc-${inc.incident_id}`,
          kind: isRecent ? "recent" : "past",
          badgeText: isRecent ? "Active" : "Past",
          title: inc.title,
          subtitle,
          date: inc.incident_date || (isRecent ? "Active / Recent Incident" : "Past Incident"),
          coords,
          radiusMeters: Number(inc.radius_meters) || 90,
          affectedCount: inc.student_count || 0,
          colleges: "CSU NSRC Monitored",
          notes: `${inc.hazard_type} incident pinned at ${coords[0].toFixed(5)}, ${coords[1].toFixed(5)} in Brgy. Ampayon, Butuan City.`
        });
      }
    });

    return pins;
  }

  function createRadarIcon(kind) {
    return L.divIcon({
      className: "",
      html: `<div class="radar-marker-wrap ${kind}"><span class="radar-ring"></span><span class="radar-core"></span></div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
      popupAnchor: [0, -12]
    });
  }

  function ensureMap() {
    const container = document.getElementById("ampayonRadarMap");
    if (!container || typeof L === "undefined") return false;

    if (!map) {
      map = L.map("ampayonRadarMap").setView(AMPAYON_CENTER, 15);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors | Brgy. Ampayon, Butuan City",
        maxZoom: 19
      }).addTo(map);

      // Highlight Caraga State University (CSU) Main Campus Perimeter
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
          fillOpacity: 0.12
        }
      )
        .addTo(map)
        .bindPopup("<strong>Caraga State University (CSU) — Main Campus</strong><br/>Brgy. Ampayon, Butuan City");

      markerLayer = L.layerGroup().addTo(map);
    }

    setTimeout(() => {
      if (map) map.invalidateSize();
    }, 80);
    return true;
  }

  function renderPinsAndSidebar() {
    const allPins = buildPins();
    const filtered = activeFilter === "ALL" ? allPins : allPins.filter((p) => p.kind === activeFilter);

    const countEl = document.getElementById("hazardPinCount");
    if (countEl) countEl.textContent = `${filtered.length} Pin${filtered.length === 1 ? "" : "s"}`;

    if (markerLayer) {
      markerLayer.clearLayers();
      Object.keys(markerLookup).forEach((k) => delete markerLookup[k]);

      filtered.forEach((pin) => {
        const color = pin.kind === "recent" ? "#dc2626" : "#2563eb";
        L.circle(pin.coords, {
          radius: pin.radiusMeters,
          color,
          weight: 1.5,
          fillColor: color,
          fillOpacity: pin.kind === "recent" ? 0.16 : 0.1
        }).addTo(markerLayer);

        const marker = L.marker(pin.coords, { icon: createRadarIcon(pin.kind) }).addTo(markerLayer);
        marker.bindPopup(`
          <div style="min-width:210px;font-family:inherit;">
            <strong style="display:block;font-size:0.9rem;margin-bottom:2px;">${escapeHtml(pin.title)}</strong>
            <span style="display:inline-block;padding:1px 7px;border-radius:999px;font-size:0.7rem;font-weight:700;background:${pin.kind === "recent" ? "#fee2e2;color:#b91c1c" : "#dbeafe;color:#1d4ed8"};margin-bottom:4px;">
              ${pin.kind === "recent" ? "Recent / Active Incident" : "Past Incident"}
            </span>
            <div style="font-size:0.78rem;color:#334155;"><strong>Location:</strong> ${escapeHtml(pin.subtitle)}</div>
            <div style="font-size:0.78rem;color:#334155;"><strong>Date:</strong> ${escapeHtml(pin.date)}</div>
            <div style="font-size:0.78rem;color:#334155;"><strong>Affected Students:</strong> ${pin.affectedCount} (${escapeHtml(pin.colleges)})</div>
            <p style="font-size:0.76rem;color:#475569;margin-top:4px;">${escapeHtml(pin.notes)}</p>
          </div>
        `);
        marker.on("click", () => {
          selectedPinId = pin.id;
          highlightCard(pin.id);
        });
        markerLookup[pin.id] = marker;
      });
    }

    const sidebar = document.getElementById("hazardIncidentCards");
    if (!sidebar) return;

    if (!filtered.length) {
      sidebar.innerHTML = `<div class="empty-state">No incidents match this filter in Brgy. Ampayon.</div>`;
      return;
    }

    sidebar.innerHTML = filtered
      .map(
        (pin) => `
        <div class="hazard-pin-card ${pin.kind} ${selectedPinId === pin.id ? "selected" : ""}" data-pin-id="${pin.id}">
          <div class="hazard-pin-top">
            <span class="badge ${pin.kind === "recent" ? "badge-low" : "badge-verified"}">
              ${pin.kind === "recent" ? "Recent / Active" : "Past Incident"}
            </span>
            <span class="text-muted text-sm"><strong>${pin.affectedCount}</strong> students</span>
          </div>
          <h4>${escapeHtml(pin.title)}</h4>
          <div class="hazard-pin-meta">
            <span><strong>Location:</strong> ${escapeHtml(pin.subtitle)}</span>
            <span><strong>Date:</strong> ${escapeHtml(pin.date)}</span>
            <span>${escapeHtml(pin.notes)}</span>
          </div>
        </div>
      `
      )
      .join("");

    sidebar.querySelectorAll(".hazard-pin-card").forEach((card) => {
      card.addEventListener("click", () => {
        const pinId = card.getAttribute("data-pin-id");
        const target = filtered.find((p) => p.id === pinId);
        selectedPinId = pinId;
        highlightCard(pinId);
        if (target && map && markerLookup[pinId]) {
          map.flyTo(target.coords, 16, { duration: 0.6 });
          markerLookup[pinId].openPopup();
        }
      });
    });
  }

  function highlightCard(pinId) {
    document.querySelectorAll(".hazard-pin-card").forEach((el) => {
      el.classList.toggle("selected", el.getAttribute("data-pin-id") === pinId);
    });
  }

  document.querySelectorAll(".map-filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".map-filter-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeFilter = btn.getAttribute("data-map-filter") || "ALL";
      renderPinsAndSidebar();
    });
  });

  window.renderAmpayonRadarMap = function () {
    if (ensureMap()) {
      renderPinsAndSidebar();
    }
  };

  window.focusAmpayonPin = function (pinId, coords) {
    selectedPinId = pinId;
    highlightCard(pinId);
    if (map && coords) {
      map.flyTo(coords, 17, { duration: 0.7 });
      if (markerLookup[pinId]) {
        markerLookup[pinId].openPopup();
      }
    }
  };

  // --- Interactive Pin Picker Map inside Modal 4 (#modalIncident) ---
  let pickerMap = null;
  let pickerMarker = null;
  let pickerCircle = null;

  function setPickerPosition(lat, lng, shouldReverseGeocode = true, fly = true) {
    const latInput = document.getElementById("incLatitude");
    const lngInput = document.getElementById("incLongitude");
    const radiusInput = document.getElementById("incRadiusMeters");
    const statusEl = document.getElementById("pinCoordStatus");
    const labelInput = document.getElementById("incLocationLabel");

    const fixedLat = Number(lat.toFixed(6));
    const fixedLng = Number(lng.toFixed(6));
    const radius = Number(radiusInput ? radiusInput.value : 90) || 90;

    if (latInput) latInput.value = fixedLat;
    if (lngInput) lngInput.value = fixedLng;

    if (pickerMarker) pickerMarker.setLatLng([fixedLat, fixedLng]);
    if (pickerCircle) {
      pickerCircle.setLatLng([fixedLat, fixedLng]);
      pickerCircle.setRadius(radius);
    }
    if (pickerMap && fly) {
      pickerMap.flyTo([fixedLat, fixedLng], Math.max(pickerMap.getZoom(), 16), { duration: 0.45 });
    }
    if (statusEl) {
      statusEl.innerHTML = `Pinned at: <strong>${fixedLat.toFixed(6)}, ${fixedLng.toFixed(6)}</strong> &middot; Impact Radius: <strong>${radius}m</strong>`;
    }

    if (shouldReverseGeocode && labelInput) {
      labelInput.placeholder = "Detecting Brgy. Ampayon street / purok...";
      fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${fixedLat}&lon=${fixedLng}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((geo) => {
          if (!geo || !geo.address) return;
          const a = geo.address;
          const parts = [
            a.amenity || a.building || a.road || a.neighbourhood || a.suburb || a.quarter,
            a.village || "Brgy. Ampayon",
            a.city || "Butuan City"
          ].filter(Boolean);
          const uniqueParts = [...new Set(parts)];
          labelInput.value = uniqueParts.join(", ");
        })
        .catch(() => {
          if (!labelInput.value) {
            labelInput.value = `Brgy. Ampayon, Butuan City (${fixedLat.toFixed(4)}, ${fixedLng.toFixed(4)})`;
          }
        });
    }
  }

  window.updatePinPickerMarkerStyle = function () {
    const statusSel = document.getElementById("incStatusSelect");
    const isPast = statusSel && statusSel.value === "Closed";
    const kind = isPast ? "past" : "recent";
    const color = isPast ? "#2563eb" : "#dc2626";
    if (pickerMarker) pickerMarker.setIcon(createRadarIcon(kind));
    if (pickerCircle) pickerCircle.setStyle({ color, fillColor: color });
  };

  window.jumpPinPreset = function (lat, lng, label) {
    const labelInput = document.getElementById("incLocationLabel");
    if (labelInput) labelInput.value = label;
    setPickerPosition(lat, lng, false, true);
  };

  window.syncPinFromInputs = function () {
    const lat = parseFloat(document.getElementById("incLatitude")?.value);
    const lng = parseFloat(document.getElementById("incLongitude")?.value);
    if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
      setPickerPosition(lat, lng, false, true);
    }
  };

  window.openPinIncidentModal = function () {
    const form = document.getElementById("incidentForm");
    if (form) form.reset();
    document.getElementById("incidentFormError")?.classList.add("hidden");

    const dateInput = document.getElementById("incDateInput");
    if (dateInput && !dateInput.value) {
      dateInput.value = new Date().toLocaleDateString("en-US", {
        timeZone: "Asia/Manila",
        month: "short",
        day: "numeric",
        year: "numeric"
      });
    }

    openModal("modalIncident");

    setTimeout(() => {
      if (!pickerMap && typeof L !== "undefined") {
        pickerMap = L.map("incidentPinPickerMap").setView(AMPAYON_CENTER, 16);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; OpenStreetMap",
          maxZoom: 19
        }).addTo(pickerMap);

        // CSU Main Campus reference outline
        L.polygon(
          [
            [8.9583, 125.5944],
            [8.9583, 125.5977],
            [8.9539, 125.5977],
            [8.9539, 125.5944]
          ],
          { color: "#14532d", weight: 1.5, dashArray: "5 5", fillColor: "#22c55e", fillOpacity: 0.08 }
        ).addTo(pickerMap);

        pickerCircle = L.circle(AMPAYON_CENTER, {
          radius: 90,
          color: "#dc2626",
          weight: 2,
          fillColor: "#dc2626",
          fillOpacity: 0.18
        }).addTo(pickerMap);

        pickerMarker = L.marker(AMPAYON_CENTER, {
          draggable: true,
          icon: createRadarIcon("recent")
        }).addTo(pickerMap);

        pickerMap.on("click", (ev) => {
          setPickerPosition(ev.latlng.lat, ev.latlng.lng, true, false);
        });

        pickerMarker.on("dragend", () => {
          const pos = pickerMarker.getLatLng();
          setPickerPosition(pos.lat, pos.lng, true, false);
        });
      }

      if (pickerMap) {
        pickerMap.invalidateSize();
        updatePinPickerMarkerStyle();
        setPickerPosition(8.9562, 125.5998, true, true);
      }
    }, 120);
  };
})();
