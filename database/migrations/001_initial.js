'use strict';
const fs = require('fs');
const path = require('path');

module.exports = {
  version: 1,
  name: 'initial_schema',
  up(db) {
    const sqlPath = path.join(__dirname, '..', 'schema.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    db.exec(sql);
  }
};
