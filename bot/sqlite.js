"use strict";

/*
 * better-sqlite3 compatible shim backed by Node's built-in `node:sqlite`.
 *
 * The bot's data layer was written against better-sqlite3. Running it inside
 * the website process means we cannot ship a native module (no compiler on the
 * host, and a failed build would take the site down with it), so the small
 * surface the bot actually uses is reimplemented here:
 *
 *   new Database(path)   .exec(sql)   .prepare(sql)   .pragma(sql)
 *   .transaction(fn)     .close()
 *
 * Statement objects expose .get(...) .all(...) .run(...) and return the same
 * shapes better-sqlite3 does ({ changes, lastInsertRowid }).
 */

const { DatabaseSync } = require("node:sqlite");

/* better-sqlite3 rejects `undefined` bindings; node:sqlite does too, but the
   bot occasionally passes an optional value straight through. Normalise to
   NULL so a missing optional column never throws. */
function bind(args) {
  return args.map(value => (value === undefined ? null : value));
}

class Statement {
  constructor(statement) {
    this.statement = statement;
  }

  get(...args) {
    return this.statement.get(...bind(args));
  }

  all(...args) {
    return this.statement.all(...bind(args));
  }

  run(...args) {
    const result = this.statement.run(...bind(args));
    return {
      changes: Number(result.changes ?? 0),
      lastInsertRowid: Number(result.lastInsertRowid ?? 0),
    };
  }
}

class Database {
  constructor(filename) {
    this.connection = new DatabaseSync(filename);
  }

  exec(sql) {
    return this.connection.exec(sql);
  }

  prepare(sql) {
    return new Statement(this.connection.prepare(sql));
  }

  pragma(statement) {
    this.connection.exec(`PRAGMA ${statement}`);
  }

  transaction(fn) {
    return (...args) => {
      this.connection.exec("BEGIN");
      try {
        const result = fn(...args);
        this.connection.exec("COMMIT");
        return result;
      } catch (error) {
        try {
          this.connection.exec("ROLLBACK");
        } catch {
          /* the transaction may already be unwound */
        }
        throw error;
      }
    };
  }

  close() {
    return this.connection.close();
  }
}

module.exports = Database;
