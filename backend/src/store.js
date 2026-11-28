"use strict";
// Tiny document store (JSON file, atomic writes). Collections mirror the MongoDB design in the guide,
// so swapping this module for Mongoose models later does not change the rest of the app.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const FILE =
  process.env.DATA_FILE || path.join(__dirname, "..", "..", "data", "db.json");
const COLLECTIONS = [
  "users",
  "projects",
  "chatbots",
  "testcases",
  "suites",
  "executions",
  "results",
];
const db = Object.fromEntries(COLLECTIONS.map((c) => [c, []]));
try {
  Object.assign(db, JSON.parse(fs.readFileSync(FILE, "utf8")));
} catch {
  /* first run */
}

let timer = null;
function flush() {
  clearTimeout(timer);
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, FILE);
}
const save = () => {
  clearTimeout(timer);
  timer = setTimeout(flush, 150);
};
process.on("exit", () => {
  try {
    flush();
  } catch {
    /* ignore */
  }
});

const newId = () => crypto.randomBytes(8).toString("hex");

function collection(name) {
  return {
    insert(doc) {
      const d = { _id: newId(), createdAt: new Date().toISOString(), ...doc };
      db[name].push(d);
      save();
      return d;
    },
    find(fn = () => true) {
      return db[name].filter(fn);
    },
    get(id) {
      return db[name].find((x) => x._id === id);
    },
    update(id, patch) {
      const d = db[name].find((x) => x._id === id);
      if (d) {
        Object.assign(d, patch, { updatedAt: new Date().toISOString() });
        save();
      }
      return d;
    },
    remove(id) {
      db[name] = db[name].filter((x) => x._id !== id);
      save();
    },
    removeWhere(fn) {
      db[name] = db[name].filter((x) => !fn(x));
      save();
    },
  };
}

module.exports = Object.assign(
  Object.fromEntries(COLLECTIONS.map((c) => [c, collection(c)])),
  { flush, newId, FILE },
);
