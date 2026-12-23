'use strict';

module.exports = {
  version: 2,
  name: 'unique_employee_id',
  up(db) {
    const dups = db.prepare(
      "SELECT LOWER(TRIM(emp_id)) AS emp_key, COUNT(*) AS cnt FROM users WHERE TRIM(emp_id) != '' GROUP BY LOWER(TRIM(emp_id)) HAVING cnt > 1"
    ).all();
    if (dups.length) {
      throw new Error(`Cannot create unique index on users.emp_id: duplicate Employee IDs found (${dups.map(d => d.emp_key).join(', ')}).`);
    }
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_emp_id_unique ON users(LOWER(TRIM(emp_id))) WHERE TRIM(emp_id) != ''");
  }
};
