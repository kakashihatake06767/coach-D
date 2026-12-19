/* store.js
 * Saved set history. Uses the viewer's private database space when the page has it,
 * and always keeps a copy in this browser's local storage as a fallback.
 */
(function (global) {
  'use strict';
  const LS_KEY = 'barpath.sets.v1';
  let db = null, uid = null, ready = null;

  function lsRead() { try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch (e) { return []; } }
  function lsWrite(list) { try { localStorage.setItem(LS_KEY, JSON.stringify(list.slice(0, 200))); } catch (e) {} }
  const timeout = (ms) => new Promise((r) => setTimeout(() => r(null), ms));

  function init() {
    if (ready) return ready;
    ready = (async () => {
      try {
        if (typeof global.claude === 'undefined' || !global.claude.use) return;
        const d = await Promise.race([global.claude.use('db'), timeout(6000)]);
        const u = await Promise.race([global.claude.use('user'), timeout(6000)]);
        if (d && u && typeof u.id === 'function') { uid = await u.id(); db = d; }
      } catch (e) { db = null; }
    })();
    return ready;
  }
  const colPath = () => 'data/users/' + uid;

  async function list() {
    await init();
    let items = lsRead();
    if (db && uid) {
      try {
        const snap = await Promise.race([db.collection(colPath()).get(), timeout(8000)]);
        if (snap && snap.docs) {
          const remote = snap.docs.map((d) => Object.assign({}, d.data()));
          const byId = {};
          items.forEach((x) => { byId[x.id] = x; });
          remote.forEach((x) => { byId[x.id] = x; });
          items = Object.values(byId);
        }
      } catch (e) {}
    }
    return items.filter((x) => x && x.id).sort((a, b) => b.ts - a.ts);
  }
  async function add(rec) {
    await init();
    const items = lsRead().filter((x) => x.id !== rec.id);
    items.unshift(rec);
    lsWrite(items);
    if (db && uid) { try { await db.doc(colPath() + '/' + rec.id).set(rec); } catch (e) {} }
  }
  async function remove(id) {
    await init();
    lsWrite(lsRead().filter((x) => x.id !== id));
    if (db && uid) { try { await db.doc(colPath() + '/' + id).delete(); } catch (e) {} }
  }
  global.Store = { list, add, remove, init, get synced() { return !!db; } };
})(window);
