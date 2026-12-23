'use strict';

module.exports = {
  version: 3,
  name: 'role_based_users',
  up(db) {
    const cols = new Set(db.prepare('PRAGMA table_info(users)').all().map(c => c.name));
    if (!cols.has('employment_type')) {
      db.exec("ALTER TABLE users ADD COLUMN employment_type TEXT NOT NULL DEFAULT ''");
    }
    if (!cols.has('has_custom_perms')) {
      db.exec('ALTER TABLE users ADD COLUMN has_custom_perms INTEGER NOT NULL DEFAULT 0');
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS user_role_permissions (
        uid TEXT NOT NULL,
        perm TEXT NOT NULL,
        granted_by TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (uid, perm),
        FOREIGN KEY (uid) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_user_role_perms_uid ON user_role_permissions(uid);
      CREATE INDEX IF NOT EXISTS idx_user_role_perms_perm ON user_role_permissions(perm);

      CREATE TABLE IF NOT EXISTS manager_teams (
        id TEXT PRIMARY KEY,
        manager_uid TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        dept TEXT NOT NULL DEFAULT '',
        created_by TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (manager_uid) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_manager_teams_mgr ON manager_teams(manager_uid);
      CREATE INDEX IF NOT EXISTS idx_manager_teams_dept ON manager_teams(dept);

      CREATE TABLE IF NOT EXISTS manager_team_members (
        team_id TEXT NOT NULL,
        employee_uid TEXT NOT NULL,
        added_at INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (team_id, employee_uid),
        FOREIGN KEY (team_id) REFERENCES manager_teams(id) ON DELETE CASCADE,
        FOREIGN KEY (employee_uid) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_manager_team_members_team ON manager_team_members(team_id);
      CREATE INDEX IF NOT EXISTS idx_manager_team_members_emp ON manager_team_members(employee_uid);
    `);
  }
};
