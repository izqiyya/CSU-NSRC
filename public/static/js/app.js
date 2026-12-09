let currentUser = null;
let incidents = [];
let activeIncidentId = null;
let dashboardData = null;

// --- API Helper ---
async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Request failed");
  }
  return data;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// --- Session & Auth ---
async function checkSession() {
  const res = await api("/api/session");
  if (res.authenticated) {
    currentUser = res.user;
    showWorkspace();
  } else {
    document.getElementById("loginView").classList.remove("hidden");
    document.getElementById("appView").classList.add("hidden");
  }
}

document.getElementById("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = document.getElementById("loginError");
  err.textContent = "";
  try {
    await api("/api/login", {
      method: "POST",
      body: JSON.stringify({
        username: document.getElementById("usernameInput").value,
        account_username: document.getElementById("accountUserInput").value,
        password: document.getElementById("passwordInput").value,
      }),
    });
    await checkSession();
  } catch (error) {
    err.textContent = error.message;
  }
});

// Switch between Sign In and Create Account on the landing card
document.querySelectorAll(".auth-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    const mode = tab.dataset.auth;
    document.querySelectorAll(".auth-tab").forEach((t) => t.classList.toggle("active", t === tab));
    document.getElementById("loginForm").classList.toggle("hidden", mode !== "login");
    document.getElementById("registerForm").classList.toggle("hidden", mode !== "register");
    document.getElementById("loginError").textContent = "";
    document.getElementById("registerError").textContent = "";
    document.getElementById("registerSuccess").textContent = "";
  });
});

function toggleAdminCodeField() {
  const isNsrc = document.getElementById("regEntity").value === "CSU-NSRC";
  document.getElementById("adminCodeField").classList.toggle("hidden", !isNsrc);
  document.getElementById("nsrcUnitField").classList.toggle("hidden", !isNsrc);
  document.getElementById("regAdminCode").required = isNsrc;
  document.getElementById("regUnit").required = isNsrc;
  if (!isNsrc) document.getElementById("regAdminCode").value = "";
}
document.getElementById("regEntity").addEventListener("change", toggleAdminCodeField);
toggleAdminCodeField();

document.getElementById("registerForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = document.getElementById("registerError");
  const ok = document.getElementById("registerSuccess");
  err.textContent = "";
  ok.textContent = "";
  const entity = document.getElementById("regEntity").value;
  const username = document.getElementById("regUsername").value.trim();
  try {
    const res = await api("/api/register", {
      method: "POST",
      body: JSON.stringify({
        full_name: document.getElementById("regName").value,
        entity,
        unit: document.getElementById("regUnit").value,
        username,
        email: document.getElementById("regEmail").value,
        password: document.getElementById("regPassword").value,
        admin_code: document.getElementById("regAdminCode").value,
      }),
    });
    e.target.reset();
    toggleAdminCodeField();
    document.querySelector('.auth-tab[data-auth="login"]').click();
    document.getElementById("usernameInput").value = entity;
    document.getElementById("accountUserInput").value = username;
    document.getElementById("loginError").textContent = "";
    alert(res.message || "Account created. You can sign in now.");
  } catch (error) {
    err.textContent = error.message;
  }
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
  stopMessagePolling();
  await api("/api/logout", { method: "POST" });
  currentUser = null;
  location.reload();
});

async function showWorkspace() {
  document.getElementById("loginView").classList.add("hidden");
  document.getElementById("appView").classList.remove("hidden");

  const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";
  document.body.classList.toggle("is-admin", isAdmin);
  document.body.classList.toggle("is-college", !isAdmin);

  document.getElementById("userRoleLabel").textContent = isAdmin ? "CENTRAL ADMIN" : "COLLEGE FOCAL";
  document.getElementById("userNameLabel").textContent = currentUser.username;
  document.getElementById("userSubLabel").textContent = isAdmin
    ? "CSU NSRC Operations"
    : currentUser.college_name;

  document.querySelectorAll(".admin-only").forEach((el) => {
    el.classList.toggle("hidden", !isAdmin);
  });

  document.querySelectorAll(".college-only").forEach((el) => {
    el.classList.toggle("hidden", isAdmin);
  });

  // Populate college dropdown for Admin when submitting a student
  const adminCollegeSel = document.getElementById("studentCollegeSelect");
  adminCollegeSel.innerHTML = `
    <option value="1">CAA - College of Agriculture and Agri-Industries</option>
    <option value="2">CCIS - College of Computing and Information Sciences</option>
    <option value="3">CED - College of Education</option>
    <option value="4">CEGS - College of Engineering and Geosciences</option>
    <option value="5">CHASS - College of Humanities and Social Sciences</option>
    <option value="6">CMNS - College of Mathematics and Natural Sciences</option>
    <option value="7">COFES - College of Forestry and Environmental Sciences</option>
  `;
  document.getElementById("adminCollegeSelectWrap").classList.toggle("hidden", !isAdmin);

  populateAccountSettings();
  startMessagePolling();
  await loadIncidents();
}

// --- Account Settings ---
function populateAccountSettings() {
  if (!currentUser) return;
  const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";
  document.getElementById("accountCurrentUser").textContent = currentUser.username;
  document.getElementById("accountFullName").textContent = currentUser.full_name;
  document.getElementById("accountUnit").textContent = isAdmin
    ? "CSU NSRC Central Operations"
    : `${currentUser.college_code} — ${currentUser.college_name}`;
  document.getElementById("newUsernameInput").value = currentUser.username;
}

document.getElementById("changeUsernameForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("usernameMsg");
  msg.className = "form-feedback";
  msg.textContent = "";
  const fd = new FormData(e.target);
  try {
    const res = await api("/api/account/username", {
      method: "PATCH",
      body: JSON.stringify(Object.fromEntries(fd.entries())),
    });
    currentUser.username = res.username;
    document.getElementById("userNameLabel").textContent = res.username;
    populateAccountSettings();
    document.getElementById("usernameConfirmPw").value = "";
    msg.classList.add("ok");
    msg.textContent = res.message;
  } catch (error) {
    msg.classList.add("err");
    msg.textContent = error.message;
  }
});

document.getElementById("changePasswordForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("passwordMsg");
  msg.className = "form-feedback";
  msg.textContent = "";
  const fd = new FormData(e.target);
  const payload = Object.fromEntries(fd.entries());
  if (payload.new_password !== payload.confirm_password) {
    msg.classList.add("err");
    msg.textContent = "New passwords do not match.";
    return;
  }
  try {
    const res = await api("/api/account/password", {
      method: "PATCH",
      body: JSON.stringify({
        current_password: payload.current_password,
        new_password: payload.new_password,
      }),
    });
    e.target.reset();
    msg.classList.add("ok");
    msg.textContent = res.message;
  } catch (error) {
    msg.classList.add("err");
    msg.textContent = error.message;
  }
});

// --- Navigation ---
document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");

    const sectionId = btn.dataset.section;
    document.getElementById("pageTitle").textContent = btn.textContent.replace(/\d+$/, "").trim();
    document.querySelectorAll(".content-section").forEach((sec) => {
      sec.classList.toggle("active", sec.id === `sec-${sectionId}`);
    });
    if (sectionId === "messages") openMessagesView();
  });
});

// --- Incidents & Dashboard Refresh ---
async function loadIncidents() {
  incidents = await api("/api/incidents");
  const select = document.getElementById("incidentSelect");

  if (incidents.length === 0) {
    select.innerHTML = `<option value="">No Active Incidents</option>`;
    activeIncidentId = null;
    renderEmptyDashboard();
    return;
  }

  select.innerHTML = incidents
    .map(
      (inc) =>
        `<option value="${inc.incident_id}">${escapeHtml(inc.title)} (${escapeHtml(inc.hazard_type)} - ${escapeHtml(inc.status)})</option>`
    )
    .join("");

  if (!activeIncidentId || !incidents.some((i) => i.incident_id === activeIncidentId)) {
    activeIncidentId = incidents[0].incident_id;
  }
  select.value = activeIncidentId;
  await refreshDashboard();
}

document.getElementById("incidentSelect").addEventListener("change", async (e) => {
  activeIncidentId = Number(e.target.value);
  await refreshDashboard();
});

function renderEmptyDashboard() {
  document.getElementById("kpiAffected").textContent = "0";
  document.getElementById("kpiSubmitted").textContent = "0";
  document.getElementById("kpiAssisted").textContent = "0";
  document.getElementById("kpiShelterCap").textContent = "0 / 0";
  document.getElementById("kpiReliefStock").textContent = "0";
  document.getElementById("collegeChart").innerHTML = `<p class="muted">No incident recorded yet. Click "+ Record Incident" to begin.</p>`;
  document.getElementById("overviewCenters").innerHTML = `<p class="muted">No evacuation centers added yet.</p>`;
  document.getElementById("studentsTableBody").innerHTML = `<tr><td colspan="8" class="muted">No active incident selected.</td></tr>`;
  document.getElementById("centersGrid").innerHTML = `<p class="muted">No evacuation centers added yet.</p>`;
  // Keep default seed relief goods rendered accurately
  renderSeedInventoryOnBoot();
  document.getElementById("partnersList").innerHTML = `<p class="muted">No partner institutions added yet.</p>`;
  document.getElementById("transactionsTableBody").innerHTML = `<tr><td colspan="7" class="muted">No relief transactions recorded yet.</td></tr>`;
}

async function refreshDashboard() {
  if (!activeIncidentId) {
    renderEmptyDashboard();
    return;
  }
  dashboardData = await api(`/api/dashboard/${activeIncidentId}`);
  if (!dashboardData.inventory || dashboardData.inventory.length === 0) {
    dashboardData.inventory = getHtmlSeedInventory();
  }
  renderOverview();
  renderStudentsTable();
  renderCenters();
  renderRelief();
}

function getHtmlSeedInventory() {
  const rows = document.querySelectorAll("#invBody tr");
  return Array.from(rows).map((tr, idx) => {
    const cells = tr.querySelectorAll("td");
    const stock = Number(tr.dataset.stock || parseInt(cells[2]?.textContent || "0", 10) || 0);
    const unit = tr.dataset.unit || (cells[2]?.textContent || "").replace(/[0-9,\s]/g, "").trim() || "units";
    const reorder = Number(tr.dataset.reorder || 20);
    return {
      item_id: Number(tr.dataset.itemId || idx + 1),
      item_name: cells[0]?.textContent.trim() || `Item ${idx + 1}`,
      category: cells[1]?.textContent.trim() || "Food",
      quantity_on_hand: stock,
      unit,
      reorder_threshold: reorder,
      total_received: parseInt(cells[3]?.textContent || String(stock), 10) || stock,
      total_released: parseInt(cells[4]?.textContent || "0", 10) || 0,
      date_arrived: tr.dataset.arrived || "2026-12-01",
      created_at: tr.dataset.inputted || "2026-12-01T08:00:00",
      inputted_by: "CSU-NSRC",
      expiration_date: tr.dataset.exp || null,
      _isHtmlSeed: true,
    };
  });
}

// --- Render Overview ---
function renderOverview() {
  const { college_stats, students, evacuation_centers, inventory } = dashboardData;

  const totalAffected = students.length;
  const submitted = students.filter((s) => s.current_status === "Submitted").length;
  const assisted = students.filter((s) =>
    ["Action in Progress", "Assisted / Sheltered", "Resolved"].includes(s.current_status)
  ).length;

  const totalCap = evacuation_centers.reduce((sum, c) => sum + c.max_capacity, 0);
  const totalOcc = evacuation_centers.reduce((sum, c) => sum + c.current_occupancy, 0);
  const totalStock = inventory.reduce((sum, i) => sum + i.quantity_on_hand, 0);

  document.getElementById("kpiAffected").textContent = totalAffected;
  document.getElementById("kpiSubmitted").textContent = submitted;
  document.getElementById("kpiAssisted").textContent = assisted;
  document.getElementById("kpiShelterCap").textContent = `${totalOcc} / ${totalCap}`;
  document.getElementById("kpiReliefStock").textContent = totalStock.toLocaleString();

  // College Breakdown Bar Chart
  const maxCollege = Math.max(1, ...college_stats.map((c) => c.total_affected));
  document.getElementById("collegeChart").innerHTML = college_stats
    .map((c) => {
      const pct = Math.round((c.total_affected / maxCollege) * 100);
      return `
        <div class="bar-row">
          <div class="bar-label">
            <span><strong>${escapeHtml(c.college_code)}</strong> &mdash; ${escapeHtml(c.college_name)}</span>
            <strong>${c.total_affected} students</strong>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    })
    .join("");

  // Overview Evacuation Centers
  document.getElementById("overviewCenters").innerHTML = evacuation_centers.length
    ? evacuation_centers
        .map((c) => {
          const pct = Math.min(100, Math.round((c.current_occupancy / c.max_capacity) * 100));
          return `
            <div class="list-item">
              <div>
                <strong>${escapeHtml(c.name)}</strong>
                <div class="muted" style="font-size:0.8rem">${escapeHtml(c.location)}</div>
              </div>
              <div style="text-align:right">
                <span class="status-pill status-${c.status.replace(/\s+/g, "-")}">${escapeHtml(c.status)}</span>
                <div style="font-size:0.82rem;margin-top:4px">${c.current_occupancy} / ${c.max_capacity} (${pct}%)</div>
              </div>
            </div>
          `;
        })
        .join("")
    : `<p class="muted">No evacuation centers configured yet.</p>`;
}

// --- Render Affected Students ---
function renderStudentsTable() {
  const query = document.getElementById("studentSearch").value.toLowerCase();
  const collegeVal = document.getElementById("collegeFilter").value;
  const statusVal = document.getElementById("statusFilter").value;
  const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";

  const filtered = dashboardData.students.filter((s) => {
    const matchText =
      s.student_id.toLowerCase().includes(query) ||
      s.full_name.toLowerCase().includes(query) ||
      s.address.toLowerCase().includes(query) ||
      (s.boarding_house || "").toLowerCase().includes(query);
    const matchCollege = !isAdmin || collegeVal === "ALL" || s.college_code === collegeVal;
    const matchStatus = statusVal === "ALL" || s.current_status === statusVal;
    return matchText && matchCollege && matchStatus;
  });

  const tbody = document.getElementById("studentsTableBody");
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="muted">No student records match the current filters.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((s) => {
      const statusClass = "status-" + s.current_status.replace(/[^a-zA-Z]/g, "-");
      const bhHtml = s.boarding_house
        ? `<div class="muted" style="font-size:0.78rem">BH/Dorm: ${escapeHtml(s.boarding_house)}</div>`
        : "";
      return `
        <tr>
          <td><strong>${escapeHtml(s.student_id)}</strong></td>
          <td>
            <strong>${escapeHtml(s.full_name)}</strong>
            <div class="muted" style="font-size:0.78rem">${escapeHtml(s.program)}</div>
          </td>
          <td><strong>${escapeHtml(s.college_code)}</strong></td>
          <td>
            ${escapeHtml(s.address)}
            ${bhHtml}
            <div class="muted" style="font-size:0.78rem">${escapeHtml(s.contact_number || "No contact")}</div>
          </td>
          <td>${escapeHtml(s.impact_type)}</td>
          <td>${escapeHtml(s.center_name || "Unassigned")}</td>
          <td><span class="status-pill ${statusClass}">${escapeHtml(s.current_status)}</span></td>
          <td>
            <div class="btn-row">
              <button class="btn-outline" style="padding:5px 9px;font-size:0.78rem" onclick="openEditStudent(${s.record_id})">Edit</button>
              <button class="btn-outline" style="padding:5px 9px;font-size:0.78rem" onclick="viewLogs(${s.record_id}, '${escapeHtml(s.full_name)}')">History</button>
              ${
                isAdmin
                  ? `<button class="btn-primary" style="padding:5px 9px;font-size:0.78rem" onclick="openUpdateCase(${s.record_id})">Update</button>`
                  : ""
              }
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}

document.getElementById("studentSearch").addEventListener("input", renderStudentsTable);
document.getElementById("collegeFilter").addEventListener("change", renderStudentsTable);
document.getElementById("statusFilter").addEventListener("change", renderStudentsTable);

// --- Render Evacuation Centers ---
function renderCenters() {
  const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";
  const grid = document.getElementById("centersGrid");

  if (!dashboardData.evacuation_centers.length) {
    grid.innerHTML = `<p class="muted">No evacuation centers recorded yet.</p>`;
    return;
  }

  grid.innerHTML = dashboardData.evacuation_centers
    .map((c) => {
      const pct = Math.min(100, Math.round((c.current_occupancy / c.max_capacity) * 100));
      return `
        <div class="center-card">
          <div style="display:flex;justify-content:space-between;align-items:start;gap:8px">
            <div>
              <h4 style="margin-bottom:2px">${escapeHtml(c.name)}</h4>
              <span class="muted" style="font-size:0.82rem">${escapeHtml(c.location)}</span>
            </div>
            <span class="status-pill status-${c.status.replace(/\s+/g, "-")}">${escapeHtml(c.status)}</span>
          </div>
          <div style="margin:12px 0 6px;font-size:0.85rem">
            Occupancy: <strong>${c.current_occupancy} / ${c.max_capacity}</strong> (${pct}%)
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${pct}%;background:${pct >= 85 ? "#b91c1c" : "#0b4f2f"}"></div>
          </div>
          <p class="muted" style="font-size:0.8rem;margin-top:10px">${escapeHtml(c.amenities || "Standard shelter facilities")}</p>
          ${
            isAdmin
              ? `<div class="btn-row" style="margin-top:12px">
                  <button class="btn-outline" style="padding:5px 10px;font-size:0.78rem" onclick="adjustOccupancy(${c.center_id}, -1)">-1 Occupant</button>
                  <button class="btn-outline" style="padding:5px 10px;font-size:0.78rem" onclick="adjustOccupancy(${c.center_id}, 1)">+1 Occupant</button>
                </div>`
              : ""
          }
        </div>
      `;
    })
    .join("");
}

async function adjustOccupancy(centerId, delta) {
  try {
    await api(`/api/centers/${centerId}/occupancy`, {
      method: "PATCH",
      body: JSON.stringify({ delta }),
    });
    await refreshDashboard();
  } catch (err) {
    alert(err.message);
  }
}

// --- Render Relief Goods, Expiration Calendar & Partners ---
let openCalItemId = null;
let calViewDate = new Date();

function toYMD(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseYMD(ymdStr) {
  if (!ymdStr) return null;
  const clean = String(ymdStr).slice(0, 10);
  const parts = clean.split("-").map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function formatInputTimestamp(rawTs) {
  if (!rawTs) return "Not recorded";
  const dt = new Date(rawTs);
  if (isNaN(dt.getTime())) return String(rawTs);
  return dt.toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function getArrivedYMD(item) {
  if (item.date_arrived) return String(item.date_arrived).slice(0, 10);
  if (item.last_received_at) {
    const dt = new Date(item.last_received_at);
    if (!isNaN(dt.getTime())) return toYMD(dt);
  }
  if (item.created_at) {
    const dt = new Date(item.created_at);
    if (!isNaN(dt.getTime())) return toYMD(dt);
  }
  return toYMD(new Date());
}

function getExpiryStatus(expStr) {
  if (!expStr) {
    return { label: "No expiry set", badgeClass: "badge-none", badgeText: "Set Date" };
  }
  const exp = parseYMD(expStr);
  if (!exp) {
    return { label: "No expiry set", badgeClass: "badge-none", badgeText: "Set Date" };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  exp.setHours(0, 0, 0, 0);

  const diffDays = Math.round((exp - today) / (1000 * 60 * 60 * 24));
  const label = exp.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });

  if (diffDays < 0) {
    return { label, badgeClass: "badge-expired", badgeText: "Expired" };
  }
  if (diffDays === 0) {
    return { label, badgeClass: "badge-expiring", badgeText: "Expires today" };
  }
  if (diffDays <= 14) {
    return { label, badgeClass: "badge-expiring", badgeText: `Expires in ${diffDays}d` };
  }
  return { label, badgeClass: "badge-valid", badgeText: "Valid" };
}

function renderCollegeInventory() {
  const tbody = document.getElementById("invBody");
  if (!tbody) return;
  const list = (dashboardData && dashboardData.inventory) || getHtmlSeedInventory();

  tbody.innerHTML = list
    .map((i) => {
      const low = i.quantity_on_hand <= i.reorder_threshold;
      const exp = getExpiryStatus(i.expiration_date);
      const stockOnHand = Number(i.quantity_on_hand ?? 0);
      const received = i.total_received ?? stockOnHand;
      const released = i.total_released ?? 0;
      const inputtedDisplay = formatInputTimestamp(i.created_at || i.last_received_at);
      const inputtedBy = i.inputted_by ? `<div class="muted" style="font-size:0.74rem">by ${escapeHtml(i.inputted_by)}</div>` : "";
      const expHtml = i.expiration_date
        ? `${escapeHtml(exp.label)} <span class="badge ${exp.badgeClass}">${escapeHtml(exp.badgeText)}</span>`
        : `<span class="muted">Not set</span>`;
      return `
        <tr data-item-id="${i.item_id}" data-arrived="${escapeHtml(getArrivedYMD(i))}" data-inputted="${escapeHtml(i.created_at || "")}" data-exp="${escapeHtml(i.expiration_date || "")}" data-stock="${stockOnHand}" data-unit="${escapeHtml(i.unit)}" data-reorder="${i.reorder_threshold}">
          <td><strong>${escapeHtml(i.item_name)}</strong></td>
          <td>${escapeHtml(i.category)}</td>
          <td><strong>${stockOnHand} ${escapeHtml(i.unit)}</strong></td>
          <td>${received} ${escapeHtml(i.unit)}</td>
          <td>${released} ${escapeHtml(i.unit)}</td>
          <td>
            <span>${escapeHtml(inputtedDisplay)}</span>
            ${inputtedBy}
          </td>
          <td>${expHtml}</td>
          <td><span class="status-pill ${low ? "status-Submitted" : "status-Resolved"}">${low ? "Low Stock" : "In Stock"}</span></td>
        </tr>
      `;
    })
    .join("");
}

function renderAdminReliefInventory() {
  const tbody = document.getElementById("inventoryTableBody");
  if (!tbody) return;
  const list = (dashboardData && dashboardData.inventory) || getHtmlSeedInventory();

  tbody.innerHTML = list
    .map((i) => {
      const low = i.quantity_on_hand <= i.reorder_threshold;
      const exp = getExpiryStatus(i.expiration_date);
      const arrivedYmd = getArrivedYMD(i);
      const arrivedDt = parseYMD(arrivedYmd);
      const arrivedLabel = arrivedDt
        ? arrivedDt.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })
        : arrivedYmd;
      const inputtedDisplay = formatInputTimestamp(i.created_at || i.last_received_at);
      const inputtedBy = i.inputted_by ? `<div class="muted" style="font-size:0.74rem">by ${escapeHtml(i.inputted_by)}</div>` : "";
      return `
        <tr data-item-id="${i.item_id}" data-arrived="${escapeHtml(arrivedYmd)}" data-inputted="${escapeHtml(i.created_at || "")}" data-exp="${escapeHtml(i.expiration_date || "")}" data-stock="${i.quantity_on_hand}" data-unit="${escapeHtml(i.unit)}" data-reorder="${i.reorder_threshold}">
          <td><strong>${escapeHtml(i.item_name)}</strong></td>
          <td>${escapeHtml(i.category)}</td>
          <td><strong>${i.quantity_on_hand} ${escapeHtml(i.unit)}</strong></td>
          <td>
            <span>${escapeHtml(inputtedDisplay)}</span>
            ${inputtedBy}
          </td>
          <td>${escapeHtml(arrivedLabel)}</td>
          <td class="exp-cell">
            <button type="button" class="exp-trigger" data-exp-item="${i.item_id}" title="Click to view or set expiration date">
              <span class="exp-date-text">${escapeHtml(exp.label)}</span>
              <span class="badge ${exp.badgeClass}">${escapeHtml(exp.badgeText)}</span>
              <span class="exp-cal-icon">&#128197;</span>
            </button>
          </td>
          <td><span class="status-pill ${low ? "status-Submitted" : "status-Resolved"}">${low ? "Low Stock" : "In Stock"}</span></td>
        </tr>
      `;
    })
    .join("");
}

function renderSeedInventoryOnBoot() {
  renderCollegeInventory();
  renderAdminReliefInventory();
}

function buildAdminMiniCalendarHtml(item) {
  const y = calViewDate.getFullYear();
  const mo = calViewDate.getMonth();
  const arrivedYmd = getArrivedYMD(item);
  const arrivedDate = parseYMD(arrivedYmd);
  const arrivedLabel = arrivedDate
    ? arrivedDate.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })
    : arrivedYmd;
  const selectedYmd = item.expiration_date ? String(item.expiration_date).slice(0, 10) : "";
  const todayObj = new Date();
  todayObj.setHours(0, 0, 0, 0);
  const todayYmd = toYMD(todayObj);

  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const minYear = Math.min(todayObj.getFullYear() - 2, arrivedDate ? arrivedDate.getFullYear() - 1 : todayObj.getFullYear() - 2);
  const maxYear = Math.max(todayObj.getFullYear() + 6, selectedYmd ? Number(selectedYmd.slice(0, 4)) + 2 : todayObj.getFullYear() + 6);

  const monthOptionsHtml = monthNames
    .map((name, idx) => `<option value="${idx}" ${idx === mo ? "selected" : ""}>${name}</option>`)
    .join("");

  let yearOptionsHtml = "";
  for (let yr = minYear; yr <= maxYear; yr++) {
    yearOptionsHtml += `<option value="${yr}" ${yr === y ? "selected" : ""}>${yr}</option>`;
  }

  // Accurate first weekday (0=Sun..6=Sat) & total days in target month
  const firstDay = new Date(y, mo, 1).getDay();
  const daysInMonth = new Date(y, mo + 1, 0).getDate();
  const totalCells = Math.ceil((firstDay + daysInMonth) / 7) * 7;

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    .map((d) => `<div class="exp-cal-dow">${d}</div>`)
    .join("");

  let cells = "";
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(y, mo, 1 - firstDay + i);
    const ymd = toYMD(d);
    const isOther = d.getMonth() !== mo;
    const isSelected = ymd === selectedYmd;
    const isToday = ymd === todayYmd;
    const isArrived = ymd === arrivedYmd;
    const isBeforeArrival = arrivedYmd && ymd < arrivedYmd;
    const cls = [
      "exp-cal-day",
      isOther ? "is-other-month" : "",
      isSelected ? "is-selected" : "",
      isToday ? "is-today" : "",
      isArrived ? "is-arrived" : "",
      isBeforeArrival ? "is-disabled" : "",
    ].filter(Boolean).join(" ");

    const dayTitle = isBeforeArrival
      ? `Before arrival at NSRC (${arrivedLabel})`
      : isArrived
      ? `Arrived at NSRC (${arrivedLabel}) - Click to set expiration`
      : isToday
      ? `Today (${ymd}) - Click to set expiration`
      : `Select ${ymd}`;

    cells += `<button type="button" class="${cls}" data-exp-date="${ymd}" ${isBeforeArrival ? "disabled" : ""} title="${escapeHtml(dayTitle)}">${d.getDate()}</button>`;
  }

  const inputtedDisplay = formatInputTimestamp(item.created_at || item.last_received_at);

  return `
    <div class="exp-cal-top">
      <strong class="exp-cal-item-title">${escapeHtml(item.item_name)}</strong>
      <div class="exp-cal-meta">
        <span>Stock on Hand: <strong>${item.quantity_on_hand} ${escapeHtml(item.unit)}</strong></span>
        <span>Arrived: <strong>${escapeHtml(arrivedLabel)}</strong></span>
      </div>
      <div class="exp-cal-meta" style="margin-top:2px">
        <span>Inputted: <strong>${escapeHtml(inputtedDisplay)}</strong></span>
      </div>
    </div>
    <div class="exp-cal-head">
      <button type="button" class="exp-cal-nav" data-exp-nav="-1" title="Previous month" aria-label="Previous month">&lsaquo; Prev</button>
      <div class="exp-cal-selects">
        <select class="exp-cal-select" data-exp-month-select aria-label="Select month">${monthOptionsHtml}</select>
        <select class="exp-cal-select" data-exp-year-select aria-label="Select year">${yearOptionsHtml}</select>
      </div>
      <button type="button" class="exp-cal-nav" data-exp-nav="1" title="Next month" aria-label="Next month">Next &rsaquo;</button>
    </div>
    <div class="exp-cal-quickbar">
      <button type="button" class="exp-cal-jump" data-exp-jump="today">Jump to Today</button>
      <button type="button" class="exp-cal-jump" data-exp-jump="arrived">Arrival Month</button>
    </div>
    <div class="exp-cal-grid">
      ${dayNames}
      ${cells}
    </div>
    <div class="exp-cal-legend">
      <span><i class="dot dot-today"></i>Today</span>
      <span><i class="dot dot-arrived"></i>Arrived</span>
      <span><i class="dot dot-selected"></i>Expiry</span>
    </div>
    <div class="exp-cal-foot">
      <button type="button" class="exp-cal-clear" data-exp-clear="1">Clear Expiration</button>
      <button type="button" class="exp-cal-close" data-exp-close="1">Close</button>
    </div>
  `;
}

function closeExpCalendar() {
  openCalItemId = null;
  document.getElementById("expCalendarPopover").classList.add("hidden");
}

function openExpCalendar(itemId, anchorEl) {
  const item = (dashboardData?.inventory || getHtmlSeedInventory()).find((i) => i.item_id === itemId);
  if (!item) return;

  openCalItemId = itemId;
  const parsedExp = parseYMD(item.expiration_date);
  calViewDate = parsedExp || new Date();
  calViewDate.setDate(1);

  const pop = document.getElementById("expCalendarPopover");
  pop.innerHTML = buildAdminMiniCalendarHtml(item);
  pop.classList.remove("hidden");

  const rect = anchorEl.getBoundingClientRect();
  const popW = 296;
  const popH = pop.offsetHeight || 360;
  const left = Math.max(12, Math.min(window.innerWidth - popW - 12, rect.right - popW));
  const top = rect.bottom + popH + 8 > window.innerHeight
    ? Math.max(12, rect.top - popH - 6)
    : rect.bottom + 6;
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
}

async function saveItemExpiration(itemId, newDate) {
  const list = (dashboardData && dashboardData.inventory) || getHtmlSeedInventory();
  const target = list.find((i) => i.item_id === itemId);
  if (target) {
    const arrivedYmd = getArrivedYMD(target);
    if (newDate && arrivedYmd && newDate < arrivedYmd) {
      alert(`Expiration date cannot be earlier than arrival at NSRC office (${arrivedYmd}).`);
      return;
    }
    if (target._isHtmlSeed) {
      target.expiration_date = newDate;
      if (dashboardData) dashboardData.inventory = list;
      closeExpCalendar();
      renderAdminReliefInventory();
      renderCollegeInventory();
      return;
    }
  }
  try {
    await api(`/api/inventory/${itemId}/expiration`, {
      method: "PATCH",
      body: JSON.stringify({ expiration_date: newDate }),
    });
    closeExpCalendar();
    await refreshDashboard();
  } catch (err) {
    alert(err.message);
  }
}

document.getElementById("inventoryTableBody").addEventListener("click", (e) => {
  const trigger = e.target.closest(".exp-trigger");
  if (!trigger) return;
  e.stopPropagation();
  const itemId = Number(trigger.dataset.expItem);
  if (openCalItemId === itemId) {
    closeExpCalendar();
  } else {
    openExpCalendar(itemId, trigger);
  }
});

document.getElementById("expCalendarPopover").addEventListener("click", (e) => {
  e.stopPropagation();
  if (!openCalItemId) return;
  const item = (dashboardData?.inventory || getHtmlSeedInventory()).find((i) => i.item_id === openCalItemId);
  if (!item) return;

  const nav = e.target.closest("[data-exp-nav]");
  if (nav) {
    calViewDate = new Date(calViewDate.getFullYear(), calViewDate.getMonth() + Number(nav.dataset.expNav), 1);
    document.getElementById("expCalendarPopover").innerHTML = buildAdminMiniCalendarHtml(item);
    return;
  }

  const jump = e.target.closest("[data-exp-jump]");
  if (jump) {
    if (jump.dataset.expJump === "today") {
      const now = new Date();
      calViewDate = new Date(now.getFullYear(), now.getMonth(), 1);
    } else if (jump.dataset.expJump === "arrived") {
      const arr = parseYMD(getArrivedYMD(item)) || new Date();
      calViewDate = new Date(arr.getFullYear(), arr.getMonth(), 1);
    }
    document.getElementById("expCalendarPopover").innerHTML = buildAdminMiniCalendarHtml(item);
    return;
  }

  const dayBtn = e.target.closest("[data-exp-date]");
  if (dayBtn) {
    saveItemExpiration(openCalItemId, dayBtn.dataset.expDate);
    return;
  }

  if (e.target.closest("[data-exp-clear]")) {
    saveItemExpiration(openCalItemId, null);
    return;
  }

  if (e.target.closest("[data-exp-close]")) {
    closeExpCalendar();
  }
});

document.getElementById("expCalendarPopover").addEventListener("change", (e) => {
  if (!openCalItemId) return;
  const item = (dashboardData?.inventory || getHtmlSeedInventory()).find((i) => i.item_id === openCalItemId);
  if (!item) return;

  if (e.target.matches("[data-exp-month-select]")) {
    calViewDate = new Date(calViewDate.getFullYear(), Number(e.target.value), 1);
    document.getElementById("expCalendarPopover").innerHTML = buildAdminMiniCalendarHtml(item);
  } else if (e.target.matches("[data-exp-year-select]")) {
    calViewDate = new Date(Number(e.target.value), calViewDate.getMonth(), 1);
    document.getElementById("expCalendarPopover").innerHTML = buildAdminMiniCalendarHtml(item);
  }
});

document.addEventListener("click", (e) => {
  if (openCalItemId && !e.target.closest("#expCalendarPopover") && !e.target.closest(".exp-trigger")) {
    closeExpCalendar();
  }
});

function renderRelief() {
  const { inventory, partners, transactions } = dashboardData;

  renderCollegeInventory();
  renderAdminReliefInventory();

  document.getElementById("partnersList").innerHTML = partners.length
    ? partners
        .map(
          (p) => `
          <div class="list-item">
            <div>
              <strong>${escapeHtml(p.institution_name)}</strong>
              <div class="muted" style="font-size:0.8rem">${escapeHtml(p.partner_type)} &bull; ${escapeHtml(p.contact_person || "No focal person")}</div>
            </div>
            <span class="muted" style="font-size:0.8rem">${escapeHtml(p.contact_details || "")}</span>
          </div>
        `
        )
        .join("")
    : `<p class="muted">No partner institutions registered yet.</p>`;

  document.getElementById("transactionsTableBody").innerHTML = transactions.length
    ? transactions
        .map(
          (t) => `
          <tr>
            <td><span class="status-pill ${t.tx_type === "IN" ? "status-Resolved" : "status-Action-in-Progress"}">${t.tx_type}</span></td>
            <td><strong>${escapeHtml(t.item_name)}</strong></td>
            <td>${t.quantity} ${escapeHtml(t.unit)}</td>
            <td>${escapeHtml(t.source_or_recipient)}</td>
            <td>${escapeHtml(t.institution_name || "Direct / Internal")}</td>
            <td>${escapeHtml(t.recorded_by_name)}</td>
            <td class="muted">${escapeHtml(formatInputTimestamp(t.logged_at))}</td>
          </tr>
        `
        )
        .join("")
    : `<tr><td colspan="7" class="muted">No relief transactions recorded for this incident yet.</td></tr>`;
}

// --- Modals & Form Submissions ---
function openModal(modalId) {
  document.getElementById("modalBackdrop").classList.remove("hidden");
  document.querySelectorAll(".modal-box").forEach((m) => m.classList.add("hidden"));
  document.getElementById(modalId).classList.remove("hidden");
}

function closeModals() {
  document.getElementById("modalBackdrop").classList.add("hidden");
  document.querySelectorAll(".modal-box").forEach((m) => m.classList.add("hidden"));
}

document.querySelectorAll(".close-modal").forEach((btn) => btn.addEventListener("click", closeModals));

document.getElementById("newIncidentBtn").addEventListener("click", () => openModal("modalIncident"));
document.getElementById("openSubmitStudentBtn").addEventListener("click", () => {
  if (!activeIncidentId) return alert("Please wait for CSU NSRC Admin to record an active incident first.");
  openModal("modalStudent");
});
document.getElementById("openAddCenterBtn").addEventListener("click", () => openModal("modalCenter"));
document.getElementById("openAddPartnerBtn").addEventListener("click", () => openModal("modalPartner"));
document.getElementById("openAddItemBtn").addEventListener("click", () => {
  const today = toYMD(new Date());
  const arrivedInput = document.getElementById("addItemArrivedInput");
  const expInput = document.getElementById("addItemExpInput");
  arrivedInput.value = today;
  expInput.value = "";
  expInput.min = today;
  openModal("modalItem");
});

document.getElementById("addItemArrivedInput").addEventListener("change", (e) => {
  const expInput = document.getElementById("addItemExpInput");
  expInput.min = e.target.value;
  if (expInput.value && expInput.value < e.target.value) {
    expInput.value = e.target.value;
  }
});

document.getElementById("openTxModalBtn").addEventListener("click", () => {
  if (!activeIncidentId) return alert("Please record an active incident first.");
  if (!dashboardData.inventory.length) return alert("Please add at least one relief item first.");

  document.getElementById("txItemSelect").innerHTML = dashboardData.inventory
    .map((i) => `<option value="${i.item_id}">${escapeHtml(i.item_name)} (Stock: ${i.quantity_on_hand} ${escapeHtml(i.unit)})</option>`)
    .join("");

  document.getElementById("txPartnerSelect").innerHTML =
    `<option value="">-- Direct / None --</option>` +
    dashboardData.partners
      .map((p) => `<option value="${p.partner_id}">${escapeHtml(p.institution_name)}</option>`)
      .join("");

  openModal("modalTx");
});

function openUpdateCase(recordId) {
  const student = dashboardData.students.find((s) => s.record_id === recordId);
  if (!student) return;

  document.getElementById("updateRecordId").value = recordId;
  document.getElementById("updateCaseStudentLabel").textContent =
    `${student.student_id} — ${student.full_name} (${student.college_code})`;
  document.getElementById("updateStatusSelect").value = student.current_status;

  const centerSel = document.getElementById("updateCenterSelect");
  centerSel.innerHTML =
    `<option value="">-- Keep Current / Unassigned --</option>` +
    dashboardData.evacuation_centers
      .map(
        (c) =>
          `<option value="${c.center_id}">${escapeHtml(c.name)} (${c.current_occupancy}/${c.max_capacity})</option>`
      )
      .join("");

  openModal("modalUpdateCase");
}

function openEditStudent(recordId) {
  const student = dashboardData.students.find((s) => s.record_id === recordId);
  if (!student) return;

  document.getElementById("editRecordId").value = recordId;
  document.getElementById("editStudentLabel").textContent =
    `Student ID: ${student.student_id} (${student.college_code}) • Current Status: ${student.current_status}`;
  document.getElementById("editFullName").value = student.full_name;
  document.getElementById("editProgram").value = student.program;
  document.getElementById("editAddress").value = student.address;
  document.getElementById("editBoardingHouse").value = student.boarding_house || "";
  document.getElementById("editContactNumber").value = student.contact_number || "";
  document.getElementById("editImpactType").value = student.impact_type;

  openModal("modalEditStudent");
}

async function viewLogs(recordId, studentName) {
  const logs = await api(`/api/students/${recordId}/logs`);
  document.getElementById("logsStudentLabel").textContent = `Audit trail for ${studentName}`;
  document.getElementById("logsContainer").innerHTML = logs
    .map(
      (l) => `
      <div class="list-item" style="flex-direction:column;align-items:flex-start;gap:4px">
        <div style="display:flex;justify-content:space-between;width:100%">
          <strong>${escapeHtml(l.status)}</strong>
          <span class="muted" style="font-size:0.78rem">${escapeHtml(l.logged_at)}</span>
        </div>
        <div style="font-size:0.86rem">${escapeHtml(l.action_taken)}</div>
        <span class="muted" style="font-size:0.76rem">Updated by: ${escapeHtml(l.username)}</span>
      </div>
    `
    )
    .join("");
  openModal("modalLogs");
}

// Form Handlers
document.getElementById("incidentForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const res = await api("/api/incidents", {
      method: "POST",
      body: JSON.stringify(Object.fromEntries(fd.entries())),
    });
    activeIncidentId = res.incident_id;
    e.target.reset();
    closeModals();
    await loadIncidents();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("studentForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = Object.fromEntries(fd.entries());
  payload.incident_id = activeIncidentId;
  try {
    await api("/api/students", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    e.target.reset();
    closeModals();
    await refreshDashboard();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("editStudentForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = Object.fromEntries(fd.entries());
  try {
    await api(`/api/students/${payload.record_id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    e.target.reset();
    closeModals();
    await refreshDashboard();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("updateCaseForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = Object.fromEntries(fd.entries());
  try {
    await api(`/api/students/${payload.record_id}/status`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    e.target.reset();
    closeModals();
    await refreshDashboard();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("centerForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await api("/api/centers", {
      method: "POST",
      body: JSON.stringify(Object.fromEntries(fd.entries())),
    });
    e.target.reset();
    closeModals();
    await refreshDashboard();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("partnerForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await api("/api/partners", {
      method: "POST",
      body: JSON.stringify(Object.fromEntries(fd.entries())),
    });
    e.target.reset();
    closeModals();
    await refreshDashboard();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("itemForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = Object.fromEntries(fd.entries());
  payload.incident_id = activeIncidentId;
  try {
    await api("/api/inventory", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    e.target.reset();
    closeModals();
    await refreshDashboard();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("txForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = Object.fromEntries(fd.entries());
  payload.incident_id = activeIncidentId;
  try {
    await api("/api/inventory/transactions", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    e.target.reset();
    closeModals();
    await refreshDashboard();
  } catch (err) {
    alert(err.message);
  }
});

// Close Incident & Export CSV
document.getElementById("closeIncidentBtn").addEventListener("click", async () => {
  if (!activeIncidentId) return;
  if (!confirm("Mark this incident as Closed?")) return;
  await api(`/api/incidents/${activeIncidentId}/close`, { method: "PATCH" });
  await loadIncidents();
});

document.getElementById("exportReportBtn").addEventListener("click", () => {
  if (!activeIncidentId) return alert("No incident selected.");
  window.location.href = `/api/incidents/${activeIncidentId}/export`;
});

// --- Private Messaging (college <-> CSU NSRC admins only) ---
let selectedThreadId = null;
let msgPollTimer = null;

function setUnreadBadge(n) {
  const badge = document.getElementById("msgUnreadBadge");
  if (!badge) return;
  badge.textContent = n > 99 ? "99+" : String(n);
  badge.classList.toggle("hidden", !n);
}

async function refreshUnreadBadge() {
  if (!currentUser) return;
  try {
    const res = await api("/api/messages/unread");
    setUnreadBadge(res.unread || 0);
  } catch (_) {}
}

function startMessagePolling() {
  stopMessagePolling();
  refreshUnreadBadge();
  msgPollTimer = setInterval(() => {
    const inMessages = document.getElementById("sec-messages").classList.contains("active");
    if (inMessages) {
      if (currentUser?.role === "CSU_NSRC_ADMIN") loadAdminThreads(false);
      else loadThreadMessages(null, false);
    } else {
      refreshUnreadBadge();
    }
  }, 5000);
}

function stopMessagePolling() {
  if (msgPollTimer) {
    clearInterval(msgPollTimer);
    msgPollTimer = null;
  }
}

async function openMessagesView() {
  if (!currentUser) return;
  const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";
  if (isAdmin) {
    await loadAdminThreads(true);
  } else {
    document.getElementById("msgChatTitle").textContent = "CSU NSRC Central Office";
    document.getElementById("msgChatSub").textContent =
      `Private channel for ${currentUser.college_code} (${currentUser.username}) and CSU NSRC admins.`;
    await loadThreadMessages(null, true);
  }
}

async function loadAdminThreads(autoOpen) {
  const threads = await api("/api/messages/threads");
  const list = document.getElementById("msgThreadList");
  if (!threads.length) {
    list.innerHTML = `<p class="muted" style="padding:10px">No college accounts found.</p>`;
    return;
  }
  if (!selectedThreadId && autoOpen) selectedThreadId = threads[0].user_id;

  list.innerHTML = threads
    .map((t) => {
      const active = t.user_id === selectedThreadId ? "active" : "";
      const preview = t.last_body ? escapeHtml(t.last_body) : "No messages yet";
      const badge = t.unread > 0 ? `<span class="unread-badge">${t.unread}</span>` : "";
      return `
        <button type="button" class="thread-item ${active}" data-thread="${t.user_id}">
          <div class="thread-top">
            <strong>${escapeHtml(t.college_code || t.username)}</strong>
            ${badge}
          </div>
          <div class="thread-preview">${preview}</div>
        </button>
      `;
    })
    .join("");

  list.querySelectorAll(".thread-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedThreadId = Number(btn.dataset.thread);
      loadAdminThreads(false);
    });
  });

  const current = threads.find((t) => t.user_id === selectedThreadId);
  if (current) {
    document.getElementById("msgChatTitle").textContent = `${current.college_code} — ${current.full_name}`;
    document.getElementById("msgChatSub").textContent =
      "Private conversation. Other colleges cannot see these messages.";
    await loadThreadMessages(selectedThreadId, false);
  }
}

async function loadThreadMessages(threadId, scrollBottom) {
  const url = threadId ? `/api/messages?with=${threadId}` : "/api/messages";
  const rows = await api(url);
  const box = document.getElementById("msgHistory");
  const wasNearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;

  if (!rows.length) {
    box.innerHTML = `<p class="muted msg-empty">No messages yet. Send a message below to start the conversation.</p>`;
  } else {
    box.innerHTML = rows
      .map((m) => {
        const mine = m.sender_id === currentUser.user_id;
        const when = m.created_at ? new Date(m.created_at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
        return `
          <div class="msg-bubble ${mine ? "mine" : "theirs"}">
            <div class="msg-meta">${escapeHtml(m.username)} &bull; ${escapeHtml(when)}</div>
            <div class="msg-body">${escapeHtml(m.body)}</div>
          </div>
        `;
      })
      .join("");
    if (scrollBottom || wasNearBottom) box.scrollTop = box.scrollHeight;
  }
  refreshUnreadBadge();
}

document.getElementById("msgForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("msgInput");
  const body = input.value.trim();
  if (!body) return;
  const isAdmin = currentUser.role === "CSU_NSRC_ADMIN";
  if (isAdmin && !selectedThreadId) return;

  try {
    await api("/api/messages", {
      method: "POST",
      body: JSON.stringify(isAdmin ? { to_user_id: selectedThreadId, body } : { body }),
    });
    input.value = "";
    if (isAdmin) await loadAdminThreads(false);
    else await loadThreadMessages(null, true);
  } catch (err) {
    alert(err.message);
  }
});

// Boot
renderSeedInventoryOnBoot();
checkSession();
