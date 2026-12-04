import sqlite3
import os
import json
from datetime import datetime

from contextvars import ContextVar

_WORKSPACE_DIR = os.getenv("WORKSPACE_DIR", os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
STORAGE_DIR = os.getenv("STORAGE_DIR", os.path.join(_WORKSPACE_DIR, "storage"))
# The one Athena database. It lives in storage/ (the persistent volume in Docker), never in the code tree.
DB_PATH = os.getenv("DB_PATH", os.path.join(STORAGE_DIR, "life_dashboard.db"))

class ManagedConnection(sqlite3.Connection):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._is_request_scoped = False

    def close(self):
        if self._is_request_scoped:
            pass
        else:
            super().close()

    def _force_close(self):
        super().close()

_db_conn_var: ContextVar[sqlite3.Connection] = ContextVar("db_conn")

def create_new_connection():
    conn = sqlite3.connect(DB_PATH, timeout=30.0, check_same_thread=False, factory=ManagedConnection)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    return conn

def get_db_connection():
    try:
        conn = _db_conn_var.get()
        try:
            conn.execute("SELECT 1;")
            return conn
        except (sqlite3.ProgrammingError, sqlite3.OperationalError):
            pass
    except LookupError:
        pass
    return create_new_connection()

JOB_LEADS_SQL = """
    CREATE TABLE IF NOT EXISTS {name} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date_found TEXT NOT NULL,
        company TEXT NOT NULL,
        role TEXT NOT NULL,
        location TEXT,
        salary_range TEXT,
        job_description TEXT,
        job_url TEXT UNIQUE NOT NULL,
        source TEXT NOT NULL,
        status TEXT CHECK(status IN ('lead', 'ignored', 'applied')) DEFAULT 'lead',
        is_remote INTEGER DEFAULT 0,
        tier INTEGER DEFAULT 1,
        match_score INTEGER DEFAULT 0,
        created_by TEXT -- MCP token name, or NULL when added from the dashboard
    );
"""

JOB_APPLICATIONS_SQL = """
    CREATE TABLE IF NOT EXISTS {name} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date_applied TEXT NOT NULL, -- YYYY-MM-DD
        company TEXT NOT NULL,
        role TEXT NOT NULL,
        salary_range TEXT,
        status TEXT CHECK(status IN ('applied', 'interviewing', 'offered', 'rejected', 'withdrawn')) DEFAULT 'applied',
        job_description_url TEXT,
        notes TEXT,
        resume_file_id INTEGER REFERENCES processed_files(id) ON DELETE SET NULL,
        lead_id INTEGER REFERENCES job_leads(id) ON DELETE SET NULL,
        recruiter_name TEXT,
        recruiter_email TEXT,
        created_by TEXT -- MCP token name, or NULL when added from the dashboard
    );
"""

# Columns/tables from the retired job discovery, tailoring and outreach features.
RETIRED_APPLICATION_COLUMNS = ("cold_email_draft", "outreach_status", "tailored_bullets", "cover_letter")
RETIRED_TABLES = ("career_search_profiles", "outreach_logs")

def _table_columns(cursor, table):
    cursor.execute(f"PRAGMA table_info({table});")
    return [row['name'] for row in cursor.fetchall()]

def _table_exists(cursor, table):
    cursor.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?;", (table,))
    return cursor.fetchone() is not None

def _rebuild_table(conn, table, create_sql):
    """
    Recreate `table` with `create_sql`, copying the columns both versions share.
    Uses SQLite's create-new/copy/drop/rename procedure so foreign keys in other
    tables keep pointing at `table`. Caller must have committed and turned foreign keys off.
    """
    cursor = conn.cursor()
    new_name = f"{table}_new"
    cursor.execute(f"DROP TABLE IF EXISTS {new_name};")
    cursor.execute(create_sql.format(name=new_name))
    shared = [c for c in _table_columns(cursor, new_name) if c in set(_table_columns(cursor, table))]
    cols = ", ".join(shared)
    cursor.execute(f"INSERT INTO {new_name} ({cols}) SELECT {cols} FROM {table};")
    cursor.execute(f"DROP TABLE {table};")
    cursor.execute(f"ALTER TABLE {new_name} RENAME TO {table};")

def retire_job_hunt_schema(conn):
    """
    One-time migration: back up and remove the job discovery/tailoring/outreach data
    (search profiles, outreach logs, tailoring columns, job_leads.profile_id).
    Returns the backup path, or None when there was nothing to retire.
    """
    cursor = conn.cursor()
    app_cols = _table_columns(cursor, "job_applications")
    lead_cols = _table_columns(cursor, "job_leads")
    leads_need_rebuild = "profile_id" in lead_cols or "created_by" not in lead_cols
    apps_need_rebuild = any(c in app_cols for c in RETIRED_APPLICATION_COLUMNS) or "created_by" not in app_cols
    retired_tables = [t for t in RETIRED_TABLES if _table_exists(cursor, t)]
    if not (leads_need_rebuild or apps_need_rebuild or retired_tables):
        return None

    backup = {}
    for table in ["job_applications", "job_leads", *retired_tables]:
        cursor.execute(f"SELECT * FROM {table};")
        backup[table] = [dict(row) for row in cursor.fetchall()]
    os.makedirs(STORAGE_DIR, exist_ok=True)
    backup_path = os.path.join(STORAGE_DIR, f"career_backup_{datetime.now().strftime('%Y%m%d_%H%M%S')}.json")
    with open(backup_path, "w", encoding="utf-8") as f:
        json.dump(backup, f, indent=2, default=str)
    print(f"Migrating: backed up retired career data to {backup_path}")

    # PRAGMA foreign_keys is ignored inside a transaction, so commit first.
    conn.commit()
    cursor.execute("PRAGMA foreign_keys=OFF;")
    try:
        if leads_need_rebuild:
            _rebuild_table(conn, "job_leads", JOB_LEADS_SQL)
        if apps_need_rebuild:
            _rebuild_table(conn, "job_applications", JOB_APPLICATIONS_SQL)
        for table in retired_tables:
            cursor.execute(f"DROP TABLE {table};")
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        cursor.execute("PRAGMA foreign_keys=ON;")
    print("Migrating: removed job discovery, tailoring and outreach columns/tables.")
    return backup_path

def init_db():
    conn = get_db_connection()
    cursor = conn.cursor()
    
    # Enable foreign keys
    cursor.execute("PRAGMA foreign_keys = ON;")
    
    # 1. processed_files table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS processed_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        original_name TEXT NOT NULL,
        new_path TEXT NOT NULL,
        category TEXT NOT NULL, -- 'finances', 'health', 'fitness', 'learning', 'career', 'general'
        description TEXT,
        processed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        private INTEGER DEFAULT 0 -- 1 = local only, never shown to cloud models
    );
    """)

    # 1.5. accounts table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        type TEXT CHECK(type IN ('checking', 'savings', 'credit_card', 'investment', 'cash')) NOT NULL,
        starting_balance REAL DEFAULT 0.0
    );
    """)

    # 1.6. budgets table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS budgets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category TEXT NOT NULL UNIQUE,
        limit_amount REAL NOT NULL
    );
    """)

    # 1.7. recurring_transactions table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS recurring_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        amount REAL NOT NULL,
        interval TEXT CHECK(interval IN ('weekly', 'monthly', 'yearly')) NOT NULL,
        category TEXT NOT NULL,
        account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
        next_due_date TEXT NOT NULL, -- YYYY-MM-DD
        active INTEGER DEFAULT 1 -- 0 or 1
    );
    """)

    # 1.8. student_loans table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS student_loans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        type TEXT CHECK(type IN ('subsidized', 'unsubsidized')) NOT NULL,
        balance REAL NOT NULL DEFAULT 0.0,
        interest_rate REAL NOT NULL DEFAULT 0.0,
        interest_accumulated REAL NOT NULL DEFAULT 0.0
    );
    """)
    
    # 2. transactions table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL, -- YYYY-MM-DD
        amount REAL NOT NULL,
        type TEXT CHECK(type IN ('income', 'expense', 'transfer')) NOT NULL,
        category TEXT NOT NULL, -- e.g., food, utilities, subscription, academic, salary, transfer
        merchant TEXT,
        description TEXT,
        file_id INTEGER REFERENCES processed_files(id) ON DELETE SET NULL,
        account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
        transfer_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL
    );
    """)
    
    # 3. fitness_logs table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS fitness_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL, -- YYYY-MM-DD
        activity_type TEXT NOT NULL, -- e.g., run, lift, cycle, swim, yoga
        duration_minutes INTEGER,
        distance_km REAL,
        calories_burned INTEGER,
        intensity TEXT CHECK(intensity IN ('low', 'medium', 'high')),
        notes TEXT,
        file_id INTEGER REFERENCES processed_files(id) ON DELETE SET NULL
    );
    """)
    
    # 4. health_logs table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS health_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL UNIQUE, -- YYYY-MM-DD
        weight_lbs REAL,
        sleep_hours REAL,
        mood TEXT, -- mood scale 1-10 or description
        systolic INTEGER,
        diastolic INTEGER,
        notes TEXT,
        file_id INTEGER REFERENCES processed_files(id) ON DELETE SET NULL
    );
    """)
    
    # 4.5. meal_logs table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS meal_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL, -- YYYY-MM-DD
        meal_type TEXT CHECK(meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')) NOT NULL,
        description TEXT NOT NULL,
        calories INTEGER,
        protein_g REAL,
        carbs_g REAL,
        fat_g REAL
    );
    """)

    # 4.6. mindfulness_logs table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS mindfulness_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL, -- YYYY-MM-DD
        activity_type TEXT NOT NULL,
        duration_minutes INTEGER NOT NULL,
        notes TEXT
    );
    """)
    
    # 5. learning_progress table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS learning_progress (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL, -- YYYY-MM-DD
        topic TEXT NOT NULL, -- e.g., "React Hooks", "B-Trees"
        category TEXT NOT NULL, -- e.g., "Computer Science", "Finance", "General"
        hours_spent REAL,
        notes TEXT,
        source_link TEXT, -- GitHub commit, URL, or article title
        status TEXT CHECK(status IN ('in-progress', 'completed')) DEFAULT 'completed',
        file_id INTEGER REFERENCES processed_files(id) ON DELETE SET NULL
    );
    """)
    
    # 5.6. job_leads table (jobs worth considering, usually added by agents)
    cursor.execute(JOB_LEADS_SQL.format(name="job_leads"))
    
    # 6. job_applications table (jobs actually applied to)
    cursor.execute(JOB_APPLICATIONS_SQL.format(name="job_applications"))
    
    # 7. habit_logs table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS habit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL, -- YYYY-MM-DD
        habit_name TEXT NOT NULL, -- e.g., "Code 1 Hour", "Read 10 pages", "Workout"
        completed INTEGER DEFAULT 0, -- 0 or 1
        notes TEXT,
        UNIQUE(date, habit_name)
    );
    """)
    
    # Push notifications already sent, keyed "YYYY-MM-DD:<reminder>" (see reminders.py)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS notifications_sent (
        key TEXT PRIMARY KEY,
        sent_at TEXT NOT NULL
    );
    """)

    # 8. tasks table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        category TEXT DEFAULT 'general', -- 'finances', 'health', 'learning', 'career', 'general'
        status TEXT CHECK(status IN ('pending', 'completed')) DEFAULT 'pending',
        due_date TEXT, -- YYYY-MM-DD
        completed_at DATETIME,
        source_file TEXT, -- e.g., "01_Projects/My Project.md"
        line_number INTEGER,
        priority TEXT CHECK(priority IN ('high', 'medium', 'low')) DEFAULT 'medium',
        importance TEXT DEFAULT 'minor',
        estimated_minutes INTEGER DEFAULT 30,
        recurrence TEXT CHECK(recurrence IN ('none', 'daily', 'weekly', 'monthly')) DEFAULT 'none',
        last_reset_date TEXT,
        event_id INTEGER REFERENCES calendar_events(id) ON DELETE SET NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    """)

    # 8b. task_subtasks table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS task_subtasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        is_completed BOOLEAN DEFAULT 0,
        position INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    """)

    # 8c. task_prerequisites table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS task_prerequisites (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        prerequisite_type TEXT CHECK(prerequisite_type IN ('task', 'event')) NOT NULL,
        prerequisite_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(task_id, prerequisite_type, prerequisite_id)
    );
    """)

    # 9. calendar_events table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS calendar_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT,
        start_time DATETIME NOT NULL,
        end_time DATETIME NOT NULL,
        source TEXT CHECK(source IN ('google', 'local_ics')) DEFAULT 'local_ics',
        event_uid TEXT UNIQUE, -- Google Event ID or ICS UID
        tags TEXT DEFAULT '[]', -- JSON array of tag strings e.g. ["#Work", "#Meeting"]
        color TEXT DEFAULT '#4facfe',
        synced_at DATETIME,
        google_pending INTEGER DEFAULT 0, -- 1 = created locally, not yet pushed to Google
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    """)

    # MIGRATION: Add account_id to transactions if it doesn't exist
    cursor.execute("PRAGMA table_info(transactions);")
    columns = [row['name'] for row in cursor.fetchall()]
    if 'account_id' not in columns:
        print("Migrating: Adding account_id column to transactions table...")
        cursor.execute("ALTER TABLE transactions ADD COLUMN account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL;")
        
    # SEEDING / ENSURING ACCOUNTS: Capital One Checking, Capital One Savings, Cash
    default_accounts = [
        ('Capital One Checking', 'checking', 0.0),
        ('Capital One Savings', 'savings', 0.0),
        ('Cash', 'cash', 0.0)
    ]
    for acc_name, acc_type, starting_bal in default_accounts:
        cursor.execute("SELECT id FROM accounts WHERE name = ?;", (acc_name,))
        if not cursor.fetchone():
            cursor.execute(
                "INSERT INTO accounts (name, type, starting_balance) VALUES (?, ?, ?);",
                (acc_name, acc_type, starting_bal)
            )

    # Resolve Capital One Checking ID for migrations and defaults
    cursor.execute("SELECT id FROM accounts WHERE name = 'Capital One Checking';")
    cap_one_checking = cursor.fetchone()
    cap_one_checking_id = cap_one_checking['id'] if cap_one_checking else None

    # MIGRATION: If 'NF Checking' exists, migrate references to 'Capital One Checking' and remove 'NF Checking'
    cursor.execute("SELECT id FROM accounts WHERE name = 'NF Checking';")
    nf_row = cursor.fetchone()
    if nf_row and cap_one_checking_id:
        nf_id = nf_row['id']
        print(f"Migrating: Moving all records from 'NF Checking' (id={nf_id}) to 'Capital One Checking' (id={cap_one_checking_id})...")
        cursor.execute("UPDATE transactions SET account_id = ? WHERE account_id = ?;", (cap_one_checking_id, nf_id))
        cursor.execute("UPDATE transactions SET transfer_account_id = ? WHERE transfer_account_id = ?;", (cap_one_checking_id, nf_id))
        cursor.execute("UPDATE recurring_transactions SET account_id = ? WHERE account_id = ?;", (cap_one_checking_id, nf_id))
        cursor.execute("DELETE FROM accounts WHERE id = ?;", (nf_id,))

    # MIGRATION: Link existing transactions without an account to Capital One Checking (or Checking fallback)
    if cap_one_checking_id:
        cursor.execute("UPDATE transactions SET account_id = ? WHERE account_id IS NULL;", (cap_one_checking_id,))
    else:
        cursor.execute("SELECT id FROM accounts WHERE name = 'Checking';")
        checking_row = cursor.fetchone()
        if checking_row:
            cursor.execute("UPDATE transactions SET account_id = ? WHERE account_id IS NULL;", (checking_row['id'],))
        
    # MIGRATION: Add water_ml, energy_level, and stress_level to health_logs if they don't exist
    cursor.execute("PRAGMA table_info(health_logs);")
    health_columns = [row['name'] for row in cursor.fetchall()]
    if 'water_ml' not in health_columns:
        print("Migrating: Adding water_ml column to health_logs table...")
        cursor.execute("ALTER TABLE health_logs ADD COLUMN water_ml INTEGER DEFAULT 0;")
    if 'energy_level' not in health_columns:
        print("Migrating: Adding energy_level column to health_logs table...")
        cursor.execute("ALTER TABLE health_logs ADD COLUMN energy_level INTEGER;")
    if 'stress_level' not in health_columns:
        print("Migrating: Adding stress_level column to health_logs table...")
        cursor.execute("ALTER TABLE health_logs ADD COLUMN stress_level INTEGER;")
    
    # MIGRATION: Rename weight_kg to weight_lbs if it exists, and convert values
    
    # MIGRATION: Support 'transfer' transaction type and 'transfer_account_id'
    cursor.execute("PRAGMA table_info(transactions);")
    columns = [row['name'] for row in cursor.fetchall()]
    if 'transfer_account_id' not in columns:
        print("Migrating: Upgrading transactions table to support transfers...")
        
        # Disable foreign keys temporarily
        cursor.execute("PRAGMA foreign_keys=OFF;")
        
        # 1. Rename old table
        cursor.execute("ALTER TABLE transactions RENAME TO transactions_old;")
        
        # 2. Create new table
        cursor.execute("""
        CREATE TABLE transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date TEXT NOT NULL,
            amount REAL NOT NULL,
            type TEXT CHECK(type IN ('income', 'expense', 'transfer')) NOT NULL,
            category TEXT NOT NULL,
            merchant TEXT,
            description TEXT,
            file_id INTEGER REFERENCES processed_files(id) ON DELETE SET NULL,
            account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
            transfer_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL
        );
        """)
        
        # 3. Copy data
        cursor.execute("""
        INSERT INTO transactions (id, date, amount, type, category, merchant, description, file_id, account_id)
        SELECT id, date, amount, type, category, merchant, description, file_id, account_id
        FROM transactions_old;
        """)
        
        # 4. Drop old table
        cursor.execute("DROP TABLE transactions_old;")
        
        # Re-enable foreign keys
        cursor.execute("PRAGMA foreign_keys=ON;")

        # 5. Fix existing transfers (transactions 4 and 5)
        # Dynamic resolution: find matching transfer transactions (expense and income with category 'transfer' and amount 120.0 on same day)
        cursor.execute("""
            SELECT id, date, amount, account_id FROM transactions 
            WHERE category = 'transfer' AND type = 'expense' AND amount = 120.0 LIMIT 1;
        """)
        expense_tx = cursor.fetchone()
        if expense_tx:
            cursor.execute("""
                SELECT id, account_id FROM transactions 
                WHERE category = 'transfer' AND type = 'income' AND amount = ? AND date = ? LIMIT 1;
            """, (expense_tx['amount'], expense_tx['date']))
            income_tx = cursor.fetchone()
            if income_tx:
                cursor.execute("""
                    UPDATE transactions SET type = 'transfer', transfer_account_id = ? WHERE id = ?;
                """, (income_tx['account_id'], expense_tx['id']))
                cursor.execute("DELETE FROM transactions WHERE id = ?;", (income_tx['id'],))
    if 'weight_kg' in health_columns:
        print("Migrating: Renaming weight_kg to weight_lbs and converting values...")
        try:
            cursor.execute("ALTER TABLE health_logs RENAME COLUMN weight_kg TO weight_lbs;")
            cursor.execute("UPDATE health_logs SET weight_lbs = ROUND(weight_lbs * 2.20462, 1) WHERE weight_lbs IS NOT NULL;")
            print("Successfully migrated weight_kg to weight_lbs and converted weights to lbs.")
        except Exception as e:
            print(f"Error during weight_lbs migration: {e}")
    
    # MIGRATION: Add priority, importance, estimated_minutes, recurrence, last_reset_date, event_id to tasks if they don't exist
    cursor.execute("PRAGMA table_info(tasks);")
    task_columns = [row['name'] for row in cursor.fetchall()]
    if 'priority' not in task_columns:
        print("Migrating: Adding priority column to tasks table...")
        cursor.execute("ALTER TABLE tasks ADD COLUMN priority TEXT DEFAULT 'medium';")
    if 'importance' not in task_columns:
        print("Migrating: Adding importance column to tasks table...")
        cursor.execute("ALTER TABLE tasks ADD COLUMN importance TEXT DEFAULT 'minor';")
    if 'estimated_minutes' not in task_columns:
        print("Migrating: Adding estimated_minutes column to tasks table...")
        cursor.execute("ALTER TABLE tasks ADD COLUMN estimated_minutes INTEGER DEFAULT 30;")
    if 'recurrence' not in task_columns:
        print("Migrating: Adding recurrence column to tasks table...")
        cursor.execute("ALTER TABLE tasks ADD COLUMN recurrence TEXT DEFAULT 'none';")
    if 'last_reset_date' not in task_columns:
        print("Migrating: Adding last_reset_date column to tasks table...")
        cursor.execute("ALTER TABLE tasks ADD COLUMN last_reset_date TEXT;")
    if 'event_id' not in task_columns:
        print("Migrating: Adding event_id column to tasks table...")
        cursor.execute("ALTER TABLE tasks ADD COLUMN event_id INTEGER REFERENCES calendar_events(id) ON DELETE SET NULL;")

    # MIGRATION: Add tags, color, synced_at to calendar_events if they don't exist
    cursor.execute("PRAGMA table_info(calendar_events);")
    cal_columns = [row['name'] for row in cursor.fetchall()]
    if 'tags' not in cal_columns:
        print("Migrating: Adding tags column to calendar_events table...")
        cursor.execute("ALTER TABLE calendar_events ADD COLUMN tags TEXT DEFAULT '[]';")
    if 'color' not in cal_columns:
        print("Migrating: Adding color column to calendar_events table...")
        cursor.execute("ALTER TABLE calendar_events ADD COLUMN color TEXT DEFAULT '#4facfe';")
    if 'synced_at' not in cal_columns:
        print("Migrating: Adding synced_at column to calendar_events table...")
        cursor.execute("ALTER TABLE calendar_events ADD COLUMN synced_at DATETIME;")
    if 'google_pending' not in cal_columns:
        print("Migrating: Adding google_pending column to calendar_events table...")
        cursor.execute("ALTER TABLE calendar_events ADD COLUMN google_pending INTEGER DEFAULT 0;")
    
    # MIGRATION: Privacy. processed_files.private flags an ingested file as local-only, and
    # health_logs.file_id records which file a vitals row came from (so it can inherit privacy).
    if 'private' not in _table_columns(cursor, "processed_files"):
        print("Migrating: Adding private column to processed_files table...")
        cursor.execute("ALTER TABLE processed_files ADD COLUMN private INTEGER DEFAULT 0;")
    if 'file_id' not in _table_columns(cursor, "health_logs"):
        print("Migrating: Adding file_id column to health_logs table...")
        cursor.execute("ALTER TABLE health_logs ADD COLUMN file_id INTEGER REFERENCES processed_files(id) ON DELETE SET NULL;")

    # MIGRATION: Add recruiter/lead columns to job_applications if they don't exist
    job_app_columns = _table_columns(cursor, "job_applications")
    if 'lead_id' not in job_app_columns:
        print("Migrating: Adding lead_id column to job_applications table...")
        cursor.execute("ALTER TABLE job_applications ADD COLUMN lead_id INTEGER REFERENCES job_leads(id) ON DELETE SET NULL;")
    if 'recruiter_name' not in job_app_columns:
        print("Migrating: Adding recruiter_name column to job_applications table...")
        cursor.execute("ALTER TABLE job_applications ADD COLUMN recruiter_name TEXT;")
    if 'recruiter_email' not in job_app_columns:
        print("Migrating: Adding recruiter_email column to job_applications table...")
        cursor.execute("ALTER TABLE job_applications ADD COLUMN recruiter_email TEXT;")
    
    # MIGRATION: Retire job discovery / tailoring / outreach data (backed up to STORAGE_DIR first).
    # Rebuilding job_leads also drops the old source CHECK constraint and adds is_remote/tier/match_score.
    retire_job_hunt_schema(conn)

    # 6.5. application_events table: timeline per application (status changes, interviews, notes)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS application_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        application_id INTEGER NOT NULL REFERENCES job_applications(id) ON DELETE CASCADE,
        event_date TEXT NOT NULL, -- YYYY-MM-DD
        kind TEXT CHECK(kind IN ('status_change', 'interview', 'recruiter_contact', 'offer', 'note')) NOT NULL,
        note TEXT,
        created_by TEXT, -- MCP token name, or NULL when added from the dashboard
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    """)

    # 10. mcp_tokens table: one bearer token per agent (only a SHA-256 hash is stored)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS mcp_tokens (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        token_hash TEXT NOT NULL UNIQUE,
        scopes TEXT NOT NULL, -- JSON array, e.g. ["career", "calendar", "career:write"]
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_used_at DATETIME,
        revoked_at DATETIME
    );
    """)

    # 11. mcp_call_log table: every MCP tool call
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS mcp_call_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        token_name TEXT NOT NULL,
        tool TEXT NOT NULL,
        ok INTEGER NOT NULL,
        error TEXT,
        called_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    """)

    # 12. OAuth for MCP clients (claude.ai connectors etc.). Secrets are stored hashed,
    # except registered client secrets, which the MCP SDK compares directly.
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS oauth_clients (
        client_id TEXT PRIMARY KEY,
        client_info TEXT NOT NULL, -- JSON (RFC 7591 registration)
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    """)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS oauth_pending (
        request_id TEXT PRIMARY KEY, -- consent page handle
        client_id TEXT NOT NULL,
        params TEXT NOT NULL, -- JSON authorization params
        created_at REAL NOT NULL
    );
    """)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS oauth_grants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_id TEXT NOT NULL,
        label TEXT NOT NULL, -- shown in timelines and the call log
        scopes TEXT NOT NULL, -- JSON array
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_used_at DATETIME,
        revoked_at DATETIME
    );
    """)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS oauth_codes (
        code_hash TEXT PRIMARY KEY,
        grant_id INTEGER NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
        data TEXT NOT NULL, -- JSON: client_id, code_challenge, redirect_uri, scopes, resource
        expires_at REAL NOT NULL
    );
    """)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS oauth_tokens (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        grant_id INTEGER NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
        kind TEXT CHECK(kind IN ('access', 'refresh')) NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        scopes TEXT NOT NULL, -- JSON array
        resource TEXT,
        expires_at INTEGER NOT NULL,
        revoked_at DATETIME
    );
    """)
    # 13. app_settings: small key/value store (e.g. the admin password hash)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );
    """)

    # Create explicit indexes for performance optimization
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_transactions_account_id ON transactions(account_id);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_transactions_transfer_account_id ON transactions(transfer_account_id);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_fitness_logs_date ON fitness_logs(date);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_learning_progress_date ON learning_progress(date);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_meal_logs_date ON meal_logs(date);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_mindfulness_logs_date ON mindfulness_logs(date);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_job_applications_date_applied ON job_applications(date_applied);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_job_applications_status ON job_applications(status);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_tasks_status_due_date ON tasks(status, due_date);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_tasks_status_completed_at ON tasks(status, completed_at);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_recurring_transactions_account_id ON recurring_transactions(account_id);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_calendar_events_start_time ON calendar_events(start_time);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_calendar_events_end_time ON calendar_events(end_time);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_tasks_source_file ON tasks(source_file);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_tasks_recurrence ON tasks(recurrence);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_tasks_event_id ON tasks(event_id);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_task_subtasks_task_id ON task_subtasks(task_id);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_task_prerequisites_task_id ON task_prerequisites(task_id);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_task_prerequisites_prereq ON task_prerequisites(prerequisite_type, prerequisite_id);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_application_events_application_id ON application_events(application_id);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_job_applications_job_description_url ON job_applications(job_description_url);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_mcp_call_log_called_at ON mcp_call_log(called_at);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_oauth_tokens_grant_id ON oauth_tokens(grant_id);")
    
    conn.commit()
    conn.close()

if __name__ == "__main__":
    init_db()
    print("Database initialized successfully at:", DB_PATH)
