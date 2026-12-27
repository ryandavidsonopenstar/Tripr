// Trips live on the device first, so everything works with no signal. When someone signs in they also sync to Supabase:
// for each trip the newest edit wins, and deletions are kept as markers so they reach other devices.
window.STORE = (() => {
  const K = 'tripr-trips', all = new Map(); let sb = null, user = null, state = '', busy = false, again = false, onChange = () => {};
  try { for (const t of JSON.parse(localStorage.getItem(K) || '[]')) all.set(t.id, t) } catch {}
  const write = () => { try { localStorage.setItem(K, JSON.stringify([...all.values()])); return true } catch { state = 'This device is out of storage, so the last change was not saved.'; return false } };
  const live = () => new Map([...all].filter(([, t]) => !t.deleted));
  const clean = t => { // only known fields, with safe types; used for imports and anything from the server
    const s = (v, n) => String(v ?? '').slice(0, n); if (!t || typeof t !== 'object') return null;
    return { id: s(t.id, 60) || 't' + Math.random().toString(36).slice(2), name: s(t.name, 120), type: ['hike', 'bike', 'raft', 'multi'].includes(t.type) ? t.type : 'hike', status: ['idea', 'planned', 'booked', 'done'].includes(t.status) ? t.status : 'idea', start: /^\d{4}-\d\d-\d\d$/.test(t.start) ? t.start : '', days: Math.min(90, Math.max(1, parseInt(t.days) || 1)), km: +t.km > 0 ? +t.km : '', region: s(t.region, 80), crew: s(t.crew, 300), notes: s(t.notes, 8000), link: s(t.link, 500), path: s(t.path, 200000).replace(/[^\d.,;-]/g, ''), todo: (Array.isArray(t.todo) ? t.todo : []).slice(0, 200).map(d => ({ t: s(d?.t, 200), ok: !!d?.ok })), ...(+t.climb >= 0 && t.climb != null ? { climb: Math.round(+t.climb) } : {}), ...(/^[a-z0-9]{8}$/.test(t.share) ? { share: t.share } : {}), ...(t.idea ? { idea: s(t.idea, 40) } : {}), ...(t.deleted ? { deleted: true } : {}), at: +t.at || 0 } };
  let timer = 0; const soon = () => { clearTimeout(timer); timer = setTimeout(sync, 1200) };
  function put(t) { all.set(t.id, { ...t, at: Date.now(), dirty: true }); write(); soon() }
  function remove(id) { const t = all.get(id); if (!t) return; all.set(id, { id, deleted: true, at: Date.now(), dirty: true }); write(); soon() }
  async function sync() {
    if (!sb || !user) return; if (busy) { again = true; return } busy = true;
    try {
      const { data, error } = await sb.from('tripr_trips').select('id,data,edited_at'); if (error) throw error;
      let changed = false; for (const r of data) { const t = clean({ ...r.data, id: r.id, at: +r.edited_at }), m = all.get(t.id); if (!m || t.at > m.at) { all.set(t.id, t); changed = true } }
      const up = [...all.values()].filter(t => t.dirty || !data.some(r => r.id === t.id));
      if (up.length) { const { error: e } = await sb.from('tripr_trips').upsert(up.map(({ dirty, ...t }) => ({ id: t.id, data: t, edited_at: t.at }))); if (e) throw e; for (const t of up) { const m = all.get(t.id); if (m && m.at === t.at) { const { dirty, ...c } = m; all.set(t.id, c) } } }
      write(); state = 'Synced'; if (changed) onChange();
    } catch (e) { state = navigator.onLine ? 'Sync failed. Your trips are safe on this device and it will try again.' : 'Offline. Changes will sync when you have signal.' }
    busy = false; if (again) { again = false; sync() }
  }
  async function init(cb) { onChange = cb; const c = window.CONFIG; if (!c.supabaseUrl || !c.supabaseKey || !window.supabase) return;
    sb = supabase.createClient(c.supabaseUrl, c.supabaseKey, { auth: { storageKey: 'tripr-auth' } });
    sb.auth.onAuthStateChange((_, s) => { const was = user?.id; user = s?.user || null; if (user && user.id !== was) setTimeout(sync, 0); setTimeout(onChange, 0) });
    addEventListener('online', sync); document.addEventListener('visibilitychange', () => { if (!document.hidden) sync() }) }
  const auth = async (up, email, password) => { const { data, error } = up ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } }) : await sb.auth.signInWithPassword({ email, password }); if (error) throw error; return !!data.session };
  async function signOut() { await sync(); if ([...all.values()].some(t => t.dirty)) throw Error('Some changes have not synced yet. Try again when you have signal.'); await sb.auth.signOut(); all.clear(); write(); onChange() }
  /* Sharing: a short code points at the trip, so the link always opens its latest route. The server only hands out route details. */
  const ABC = 'abcdefghjkmnpqrstuvwxyz23456789', code = () => [...crypto.getRandomValues(new Uint32Array(8))].map(n => ABC[n % ABC.length]).join('');
  async function share(id) {
    for (let i = 0; i < 20; i++) { await sync(); if (!all.get(id)?.dirty) break; await new Promise(r => setTimeout(r, 400)) } if (!all.get(id) || all.get(id).dirty) throw Error('sync');
    const find = async () => { const { data, error } = await sb.from('tripr_shares').select('code').eq('trip_id', id); if (error) throw error; return data[0]?.code };
    for (let i = 0; i < 3; i++) { const have = await find(); if (have) return have; const c = code(), { error } = await sb.from('tripr_shares').insert({ code: c, trip_id: id }); if (!error) return c; if (error.code !== '23505') throw error } throw Error('share') }
  async function unshare(id) { const { error } = await sb.from('tripr_shares').delete().eq('trip_id', id); if (error) throw error }
  async function shared(c) { if (!sb) throw Error('off'); const { data, error } = await sb.rpc('tripr_open', { c }); if (error) throw error; return data && clean({ ...data, id: 'shared' }) }
  const backup = () => JSON.stringify({ app: 'tripr', version: 1, trips: [...live().values()].map(({ dirty, ...t }) => t) }, null, 1);
  function restore(text) { const d = JSON.parse(text), l = Array.isArray(d) ? d : d.trips; if (!Array.isArray(l)) throw Error('format'); let n = 0; for (const x of l) { const t = clean(x); if (!t || t.deleted) continue; all.set(t.id, { ...t, at: Date.now(), dirty: true }); n++ } write(); soon(); return n }
  return { share, unshare, shared, live, put, remove, init, sync, auth, signOut, backup, restore, get canSync() { return !!sb }, get user() { return user }, get state() { return state } };
})();
