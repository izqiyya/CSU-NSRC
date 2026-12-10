import os
from datetime import datetime
from functools import wraps
import psycopg2
from psycopg2.extras import RealDictCursor
from flask import Flask, request, jsonify, render_template, session
from werkzeug.security import generate_password_hash, check_password_hash

app = Flask(__name__)
app.secret_key = os.environ.get("SECRET_KEY", "csu-nsrc-secret-key-2026")

DATABASE_URL = os.environ.get(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/csu_nsrc"
)


def get_db():
    return psycopg2.connect(DATABASE_URL, cursor_factory=RealDictCursor)


def init_db():
    db = get_db()
    cur = db.cursor()
    schema_statements = [
        """
        CREATE TABLE IF NOT EXISTS users (
            user_id SERIAL PRIMARY KEY,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            full_name TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('CSU_NSRC_ADMIN', 'CDRRMO_PERSONNEL', 'BARANGAY_OFFICIAL'))
        );
        """,
        """
        CREATE TABLE IF NOT EXISTS incidents (
            incident_id SERIAL PRIMARY KEY,
            title TEXT NOT NULL,
            hazard_type TEXT NOT NULL,
            incident_date TEXT,
            location TEXT DEFAULT '',
            latitude DOUBLE PRECISION NULL,
            longitude DOUBLE PRECISION NULL,
            status TEXT DEFAULT 'Active' CHECK(status IN ('Active', 'Closed'))
        );
        """,
        "ALTER TABLE incidents ADD COLUMN IF NOT EXISTS location TEXT DEFAULT '';",
        "ALTER TABLE incidents ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION NULL;",
        "ALTER TABLE incidents ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION NULL;",
        """
        CREATE TABLE IF NOT EXISTS student_needs (
            need_id SERIAL PRIMARY KEY,
            incident_id INTEGER NOT NULL REFERENCES incidents(incident_id) ON DELETE CASCADE,
            student_name TEXT NOT NULL,
            student_id_number TEXT,
            college TEXT,
            location_type TEXT NOT NULL CHECK(location_type IN ('On-Campus', 'Off-Campus (Ampayon)')),
            specific_location TEXT NOT NULL,
            contact_number TEXT,
            need_category TEXT NOT NULL,
            need_details TEXT NOT NULL,
            urgency TEXT DEFAULT 'High',
            status TEXT DEFAULT 'Pending' CHECK(status IN ('Pending', 'In Progress', 'Fulfilled')),
            fulfilled_by TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        """,
        """
        CREATE TABLE IF NOT EXISTS inventory_items (
            item_id SERIAL PRIMARY KEY,
            item_name TEXT NOT NULL,
            category TEXT NOT NULL,
            unit TEXT NOT NULL,
            quantity INTEGER NOT NULL DEFAULT 0,
            reorder_level INTEGER NOT NULL DEFAULT 10,
            last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        """,
        """
        CREATE TABLE IF NOT EXISTS inventory_logs (
            log_id SERIAL PRIMARY KEY,
            item_id INTEGER NOT NULL REFERENCES inventory_items(item_id) ON DELETE CASCADE,
            action_type TEXT NOT NULL,
            quantity_change INTEGER NOT NULL,
            remarks TEXT,
            performed_by TEXT,
            logged_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        """
    ]
    for stmt in schema_statements:
        cur.execute(stmt)

    # Seed default accounts if empty
    cur.execute("SELECT COUNT(*) AS count FROM users;")
    if cur.fetchone()["count"] == 0:
        default_users = [
            ("nsrc_admin", generate_password_hash("nsrc2026"), "CSU NSRC Coordinator", "CSU_NSRC_ADMIN"),
            ("cdrrmo_butuan", generate_password_hash("cdrrmo2026"), "Butuan CDRRMO Responder", "CDRRMO_PERSONNEL"),
            ("brgy_ampayon", generate_password_hash("ampayon2026"), "Brgy. Ampayon DRRM Officer", "BARANGAY_OFFICIAL"),
        ]
        cur.executemany(
            "INSERT INTO users (username, password_hash, full_name, role) VALUES (%s, %s, %s, %s);",
            default_users,
        )

    # Seed initial incidents if empty
    cur.execute("SELECT COUNT(*) AS count FROM incidents;")
    if cur.fetchone()["count"] == 0:
        cur.executemany(
            """
            INSERT INTO incidents (title, hazard_type, incident_date, location, latitude, longitude, status)
            VALUES (%s, %s, %s, %s, %s, %s, %s);
            """,
            [
                (
                    "Severe Tropical Storm Kristine (2024)",
                    "Typhoon",
                    "October 22–26, 2024",
                    "Purok 2–3 Commercial & Boarding Strip, Brgy. Ampayon",
                    8.9558,
                    125.6002,
                    "Closed",
                ),
                (
                    "Typhoon Tino (2025)",
                    "Typhoon",
                    "November 4–7, 2025",
                    "Purok 5–8 Creekside & Low-Lying Zone, Brgy. Ampayon",
                    8.9596,
                    125.6018,
                    "Active",
                ),
            ],
        )

    # Seed initial relief inventory if empty
    cur.execute("SELECT COUNT(*) AS count FROM inventory_items;")
    if cur.fetchone()["count"] == 0:
        cur.executemany(
            "INSERT INTO inventory_items (item_name, category, unit, quantity, reorder_level) VALUES (%s, %s, %s, %s, %s);",
            [
                ("Bottled Drinking Water (6L)", "Water & Hydration", "Gallons", 120, 30),
                ("Ready-to-Eat Food Packs", "Food Supply", "Packs", 180, 40),
                ("Hygiene & Sanitation Kits", "Hygiene", "Kits", 75, 20),
                ("Sleeping Mats & Blankets", "Shelter & Bedding", "Sets", 45, 15),
                ("Basic First Aid Kits", "Medical", "Kits", 25, 10),
            ],
        )

    db.commit()
    db.close()


def login_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if "user_id" not in session:
            return jsonify({"error": "Authentication required."}), 401
        return f(*args, **kwargs)
    return decorated


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/session")
def get_session():
    if "user_id" in session:
        return jsonify({
            "authenticated": True,
            "user_id": session["user_id"],
            "username": session["username"],
            "full_name": session["full_name"],
            "role": session["role"],
        })
    return jsonify({"authenticated": False})


@app.route("/api/login", methods=["POST"])
def login():
    data = request.json or {}
    username = data.get("username", "").strip()
    password = data.get("password", "")

    db = get_db()
    cur = db.cursor()
    cur.execute("SELECT * FROM users WHERE username = %s;", (username,))
    user = cur.fetchone()
    db.close()

    if user and check_password_hash(user["password_hash"], password):
        session["user_id"] = user["user_id"]
        session["username"] = user["username"]
        session["full_name"] = user["full_name"]
        session["role"] = user["role"]
        return jsonify({
            "message": "Login successful.",
            "full_name": user["full_name"],
            "role": user["role"],
        })

    return jsonify({"error": "Invalid username or password."}), 401


@app.route("/api/logout", methods=["POST"])
def logout():
    session.clear()
    return jsonify({"message": "Logged out."})


@app.route("/api/incidents", methods=["GET", "POST"])
@login_required
def handle_incidents():
    db = get_db()
    cur = db.cursor()
    if request.method == "POST":
        if session.get("role") != "CSU_NSRC_ADMIN":
            db.close()
            return jsonify({"error": "Only CSU NSRC Admin can declare incidents."}), 403
        data = request.json or {}
        lat = data.get("latitude")
        lng = data.get("longitude")
        lat_val = float(lat) if lat not in (None, "") else None
        lng_val = float(lng) if lng not in (None, "") else None

        cur.execute(
            """
            INSERT INTO incidents (title, hazard_type, incident_date, location, latitude, longitude, status)
            VALUES (%s, %s, %s, %s, %s, %s, 'Active')
            RETURNING incident_id;
            """,
            (
                data["title"].strip(),
                data["hazard_type"],
                data.get("incident_date", "").strip(),
                data.get("location", "").strip(),
                lat_val,
                lng_val,
            ),
        )
        new_id = cur.fetchone()["incident_id"]
        db.commit()
        db.close()
        return jsonify({"message": "Incident recorded.", "incident_id": new_id}), 201

    cur.execute("""
        SELECT i.*,
               COUNT(sn.need_id) AS student_count,
               SUM(CASE WHEN sn.status = 'Pending' THEN 1 ELSE 0 END) AS pending_count,
               SUM(CASE WHEN sn.status = 'Fulfilled' THEN 1 ELSE 0 END) AS fulfilled_count
        FROM incidents i
        LEFT JOIN student_needs sn ON i.incident_id = sn.incident_id
        GROUP BY i.incident_id
        ORDER BY i.incident_id DESC;
    """)
    incidents = cur.fetchall()
    db.close()
    return jsonify([dict(row) for row in incidents])


@app.route("/api/incidents/<int:incident_id>/status", methods=["PATCH"])
@login_required
def toggle_incident_status(incident_id):
    if session.get("role") != "CSU_NSRC_ADMIN":
        return jsonify({"error": "Unauthorized."}), 403
    data = request.json or {}
    db = get_db()
    cur = db.cursor()
    cur.execute(
        "UPDATE incidents SET status = %s WHERE incident_id = %s;",
        (data["status"], incident_id),
    )
    db.commit()
    db.close()
    return jsonify({"message": "Incident status updated."})


@app.route("/api/needs", methods=["GET", "POST"])
@login_required
def handle_needs():
    db = get_db()
    cur = db.cursor()
    if request.method == "POST":
        if session.get("role") != "CSU_NSRC_ADMIN":
            db.close()
            return jsonify({"error": "Only CSU NSRC Admin can log affected student records."}), 403
        data = request.json or {}
        cur.execute(
            """
            INSERT INTO student_needs (
                incident_id, student_name, student_id_number, college,
                location_type, specific_location, contact_number,
                need_category, need_details, urgency, status
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'Pending');
            """,
            (
                int(data["incident_id"]),
                data["student_name"].strip(),
                data.get("student_id_number", "").strip(),
                data.get("college", "").strip(),
                data["location_type"],
                data["specific_location"].strip(),
                data.get("contact_number", "").strip(),
                data["need_category"],
                data["need_details"].strip(),
                data.get("urgency", "High"),
            ),
        )
        db.commit()
        db.close()
        return jsonify({"message": "Student need recorded."}), 201

    incident_id = request.args.get("incident_id")
    location_type = request.args.get("location_type")
    status = request.args.get("status")

    query = """
        SELECT sn.*, i.title AS incident_title, i.hazard_type
        FROM student_needs sn
        JOIN incidents i ON sn.incident_id = i.incident_id
        WHERE 1=1
    """
    params = []
    if incident_id and incident_id != "ALL":
        query += " AND sn.incident_id = %s"
        params.append(int(incident_id))
    if location_type and location_type != "ALL":
        query += " AND sn.location_type = %s"
        params.append(location_type)
    if status and status != "ALL":
        query += " AND sn.status = %s"
        params.append(status)

    query += " ORDER BY sn.need_id DESC;"
    cur.execute(query, params)
    rows = cur.fetchall()
    db.close()
    return jsonify([dict(r) for r in rows])


@app.route("/api/needs/<int:need_id>/status", methods=["PATCH"])
@login_required
def update_need_status(need_id):
    data = request.json or {}
    new_status = data.get("status")
    actor = f"{session.get('full_name')} ({session.get('role')})"

    db = get_db()
    cur = db.cursor()
    cur.execute(
        """
        UPDATE student_needs
        SET status = %s,
            fulfilled_by = %s,
            updated_at = CURRENT_TIMESTAMP
        WHERE need_id = %s;
        """,
        (new_status, actor if new_status in ("In Progress", "Fulfilled") else None, need_id),
    )
    db.commit()
    db.close()
    return jsonify({"message": "Assistance status updated."})


@app.route("/api/needs/<int:need_id>", methods=["DELETE"])
@login_required
def delete_need(need_id):
    if session.get("role") != "CSU_NSRC_ADMIN":
        return jsonify({"error": "Only CSU NSRC Admin can delete records."}), 403
    db = get_db()
    cur = db.cursor()
    cur.execute("DELETE FROM student_needs WHERE need_id = %s;", (need_id,))
    db.commit()
    db.close()
    return jsonify({"message": "Record deleted."})


@app.route("/api/inventory", methods=["GET", "POST"])
@login_required
def handle_inventory():
    db = get_db()
    cur = db.cursor()
    if request.method == "POST":
        if session.get("role") != "CSU_NSRC_ADMIN":
            db.close()
            return jsonify({"error": "Only CSU NSRC Admin can add inventory items."}), 403
        data = request.json or {}
        qty = int(data.get("quantity", 0))
        cur.execute(
            """
            INSERT INTO inventory_items (item_name, category, unit, quantity, reorder_level)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING item_id;
            """,
            (
                data["item_name"].strip(),
                data["category"].strip(),
                data["unit"].strip(),
                qty,
                int(data.get("reorder_level", 10)),
            ),
        )
        item_id = cur.fetchone()["item_id"]
        cur.execute(
            """
            INSERT INTO inventory_logs (item_id, action_type, quantity_change, remarks, performed_by)
            VALUES (%s, 'INITIAL STOCK', %s, 'Item added to CSU NSRC stockroom', %s);
            """,
            (item_id, qty, session.get("full_name")),
        )
        db.commit()
        db.close()
        return jsonify({"message": "Inventory item added."}), 201

    cur.execute("SELECT * FROM inventory_items ORDER BY category, item_name;")
    items = cur.fetchall()
    cur.execute("""
        SELECT l.*, i.item_name, i.unit
        FROM inventory_logs l
        JOIN inventory_items i ON l.item_id = i.item_id
        ORDER BY l.log_id DESC LIMIT 30;
    """)
    logs = cur.fetchall()
    db.close()
    return jsonify({
        "items": [dict(x) for x in items],
        "logs": [dict(y) for y in logs],
    })


@app.route("/api/inventory/<int:item_id>/adjust", methods=["POST"])
@login_required
def adjust_inventory(item_id):
    if session.get("role") != "CSU_NSRC_ADMIN":
        return jsonify({"error": "Only CSU NSRC Admin can adjust stock levels."}), 403
    data = request.json or {}
    action_type = data.get("action_type")
    amount = int(data.get("amount", 0))
    remarks = data.get("remarks", "").strip()

    if amount <= 0:
        return jsonify({"error": "Quantity must be greater than zero."}), 400

    db = get_db()
    cur = db.cursor()
    cur.execute("SELECT * FROM inventory_items WHERE item_id = %s;", (item_id,))
    item = cur.fetchone()
    if not item:
        db.close()
        return jsonify({"error": "Item not found."}), 404

    if action_type == "DISPATCH":
        if item["quantity"] < amount:
            db.close()
            return jsonify({"error": "Insufficient stock for dispatch."}), 400
        delta = -amount
    else:
        delta = amount

    new_qty = item["quantity"] + delta
    cur.execute(
        "UPDATE inventory_items SET quantity = %s, last_updated = CURRENT_TIMESTAMP WHERE item_id = %s;",
        (new_qty, item_id),
    )
    cur.execute(
        """
        INSERT INTO inventory_logs (item_id, action_type, quantity_change, remarks, performed_by)
        VALUES (%s, %s, %s, %s, %s);
        """,
        (item_id, action_type, delta, remarks or action_type, session.get("full_name")),
    )
    db.commit()
    db.close()
    return jsonify({"message": "Stock updated.", "new_quantity": new_qty})


if __name__ == "__main__":
    init_db()
    app.run(host="0.0.0.0", port=5000, debug=True)
