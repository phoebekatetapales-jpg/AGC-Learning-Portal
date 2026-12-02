/* =====================================================================
   AGC Learning Portal — Supabase: sign-in, loading portal data into S, and saving changes back.
   Pages keep working with the one S object; save() works out what changed and writes only that.
   Who may read or change what is enforced by the database (supabase/schema.sql).
   Scripts share one global scope and load in the order listed in index.html.
   ===================================================================== */

/* ---------- sign-in links (invite, password reset, magic link) ----------
   Read the link type before the Supabase client consumes the address bar. */
const AUTH_LINK = (() => { const h = new URLSearchParams(location.hash.replace(/^#/,""));
  return {type:h.get("type")||"", error:h.get("error_description")||""}; })();

/* "Keep me logged in": session in localStorage when ticked, otherwise only for this tab. */
const REMEMBER_KEY = "agc-remember";
const authStorage = {
  pick(){ try { return localStorage.getItem(REMEMBER_KEY)==="0" ? sessionStorage : localStorage; } catch(e) { return null; } },
  getItem(k){ try { return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch(e) { return null; } },
  setItem(k,v){ try { this.pick()?.setItem(k,v); } catch(e) {} },
  removeItem(k){ try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch(e) {} }
};
const sb = (window.supabase && SUPABASE_URL && SUPABASE_ANON_KEY)
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {auth:{storage:authStorage, persistSession:true, autoRefreshToken:true, detectSessionInUrl:true}})
  : null;

const isFullStaff = () => ["superadmin","developer"].includes(ME?.realRole || ME?.role);
const realRole = () => ME?.realRole || ME?.role;

/* ---------- how S maps onto the database tables ---------- */
const ITEM_KINDS = {assignments:"assignment", results:"result", notes:"note", sessions:"session", renewals:"renewal"};
const KIND_KEY = Object.fromEntries(Object.entries(ITEM_KINDS).map(([k,v]) => [v,k]));
const SETTING_KEYS = ["courses","quizzes","tutor","adminPerms","accessLog","pay","unavail","devLog"];
const CORE_PKG = ["name","total","used","expires"], BILL_PKG = ["price","paid","due","prevOwed"];
const TABLE_ORDER = ["students","student_profiles","student_billing","student_items","app_settings"];
const pick = (o, ks) => { const r = {}; ks.forEach(k => { if(o && o[k]!==undefined) r[k] = o[k]; }); return r; };
const hidden = (o, k, v) => Object.defineProperty(o, k, {value:v, enumerable:false, writable:true, configurable:true});

function emptyData(){
  return {tutor:"", adminPerms:defaultPerms(), accessLog:[], courses:{}, quizzes:{}, students:[],
    assignments:[], results:[], notes:[], sessions:[], renewals:[], unavail:[], devLog:[]};
}
/* Fill in fields older saved data may be missing, so every page can rely on them. */
function normalize(D){
  const base = emptyData();
  Object.keys(base).forEach(k => { if(D[k]==null) D[k] = base[k]; });
  PERMS.forEach(p => { if(D.adminPerms[p[0]]==null) D.adminPerms[p[0]] = p[3]; });
  D.students.forEach(s => {
    if(s.parentEmail==null) s.parentEmail = "";
    if(!Array.isArray(s.tutors)) s.tutors = D.tutor ? [D.tutor] : [];
    if(!Array.isArray(s.courses)) s.courses = [];
    if(!Array.isArray(s.done)) s.done = [];
    if(!s.profile) s.profile = {};
    if(!s.pkg) s.pkg = {name:"",total:0,used:0};
  });
  Object.keys(ITEM_KINDS).forEach(k => D[k].forEach(x => { if(!x.id) x.id = uid(k.slice(0,2)); }));
  return D;
}

/* Every database row the current S stands for: key -> {table, pk, row}. */
function toRows(D){
  const rows = new Map(), full = isFullStaff();
  const put = (table, pk, row) => rows.set(table+"|"+Object.values(pk).join("|"), {table, pk, row});
  (D.students||[]).forEach(s => {
    const {profile, pkgHistory, pkg, ...core} = s;
    core.pkg = pick(pkg, CORE_PKG);
    put("students", {id:s.id}, {id:s.id, data:core});
    if(full || s._p) put("student_profiles", {student_id:s.id}, {student_id:s.id, data:profile||{}});
    if(full || s._b) put("student_billing", {student_id:s.id}, {student_id:s.id, data:{...pick(pkg, BILL_PKG), ...(pkgHistory?{pkgHistory}:{})}});
  });
  Object.entries(ITEM_KINDS).forEach(([key, kind]) => (D[key]||[]).forEach(x =>
    put("student_items", {kind, id:x.id}, {kind, id:x.id, student_id:x.student, data:x})));
  SETTING_KEYS.forEach(k => { if(D[k]!==undefined) put("app_settings", {key:k}, {key:k, data:D[k]}); });
  return rows;
}
// New rows a role may create (anything else new is only local, e.g. an empty list a page set up for itself)
function mayCreate(r){
  if(isFullStaff()) return true;
  const role = realRole();
  if(r.table==="student_items") return role==="tutor" ? ["note","assignment","session"].includes(r.pk.kind) : role==="student" && r.pk.kind==="result";
  if(r.table==="student_profiles") return role==="admin" && can("editProfiles");
  if(r.table==="student_billing") return role==="admin" && can("editBilling");
  if(r.table==="app_settings") return role==="tutor" && r.pk.key==="unavail";
  return false;
}

/* ---------- loading ---------- */
let LAST = new Map(), DB_READY = false, PROFILES = [];
async function fetchAll(table, cols, orderBy){
  let out = [];
  for(let from = 0; ; from += 1000){
    const {data, error} = await sb.from(table).select(cols).order(orderBy).range(from, from+999);
    if(error) throw error;
    out = out.concat(data);
    if(data.length < 1000) return out;
  }
}
async function loadAll(){
  DB_READY = false;
  const [st, pr, bi, it, se] = await Promise.all([
    fetchAll("students","id,data","id"), fetchAll("student_profiles","student_id,data","student_id"),
    fetchAll("student_billing","student_id,data","student_id"), fetchAll("student_items","kind,id,student_id,data","id"),
    fetchAll("app_settings","key,data","key")]);
  const P = new Map(pr.map(r => [r.student_id, r.data])), B = new Map(bi.map(r => [r.student_id, r.data]));
  const D = emptyData();
  st.forEach(r => {
    const s = {...r.data, id:r.id}, b = B.get(r.id);
    s.pkg = {...(s.pkg||{}), ...(b ? pick(b, BILL_PKG) : {})};
    if(b && b.pkgHistory) s.pkgHistory = b.pkgHistory;
    s.profile = P.get(r.id) || {};
    hidden(s, "_p", P.has(r.id)); hidden(s, "_b", B.has(r.id));
    D.students.push(s);
  });
  D.students.sort((a,b) => String(a.name||"").localeCompare(String(b.name||"")));
  it.forEach(r => { const k = KIND_KEY[r.kind]; if(k) D[k].push({...r.data, id:r.id, student:r.student_id}); });
  const loaded = new Set();
  se.forEach(r => { D[r.key] = r.data; loaded.add(r.key); });
  if(!loaded.has("pay")) delete D.pay;
  S = normalize(D);
  // Remember what the database holds, so save() can tell new rows from changed ones
  LAST = new Map([...toRows(S)].filter(([,v]) => v.table!=="app_settings" || loaded.has(v.pk.key))
    .map(([k,v]) => [k, {...v, json:JSON.stringify(v.row)}]));
  if(isFullStaff()) await loadProfiles();
  DB_READY = true;
}
async function loadProfiles(){
  const {data, error} = await sb.from("profiles").select("id,email,full_name,role,student_id").order("email");
  if(error) throw error;
  PROFILES = data;
}

/* ---------- saving ---------- */
let syncChain = Promise.resolve(), pendingWrites = 0;
function save(){
  if(!sb || !DB_READY) return;
  pendingWrites++;
  syncChain = syncChain.then(flush).catch(async err => {
    const msg = err?.message || String(err);
    logError("Save failed: "+msg, location.hash);
    toast(/row-level security|permission|only|cannot|not allowed/i.test(msg) ? "Not saved: you don't have permission to change that" : "Not saved: "+msg.slice(0,90));
    try { await loadAll(); render(); } catch(e) {}               // show what's really in the database
  }).finally(() => { pendingWrites--; });
  return syncChain;
}
window.addEventListener("beforeunload", e => { if(pendingWrites > 0){ e.preventDefault(); e.returnValue = ""; } });

const fail = (error) => { if(error) throw error; };
function matchPk(q, pk){ Object.entries(pk).forEach(([c,v]) => { q = q.eq(c, v); }); return q; }
async function flush(){
  const now = toRows(S), ups = [], dels = [];
  now.forEach((v,k) => { const json = JSON.stringify(v.row), old = LAST.get(k);
    if(!old){ if(mayCreate(v)) ups.push({k, ...v, json, isNew:true}); }
    else if(old.json !== json) ups.push({k, ...v, json, isNew:false}); });
  LAST.forEach((v,k) => { if(!now.has(k)) dels.push({k, ...v}); });
  if(!ups.length && !dels.length) return;
  const byTable = (list, t) => list.filter(x => x.table===t);
  // Deletes first, children before parents
  for(const t of [...TABLE_ORDER].reverse()){
    for(const d of byTable(dels, t)){ const {error} = await matchPk(sb.from(t).delete(), d.pk); fail(error); LAST.delete(d.k); }
  }
  for(const t of TABLE_ORDER){
    const list = byTable(ups, t); if(!list.length) continue;
    if(isFullStaff()){
      const onConflict = Object.keys(list[0].pk).join(",");
      for(let i = 0; i < list.length; i += 500){
        const chunk = list.slice(i, i+500);
        const {error} = await sb.from(t).upsert(chunk.map(x => x.row), {onConflict}); fail(error);
        chunk.forEach(x => LAST.set(x.k, {table:x.table, pk:x.pk, row:x.row, json:x.json}));
      }
    } else {
      for(const x of list){
        if(x.isNew){ const {error} = await sb.from(t).insert(x.row); fail(error); }
        else {
          const {pk, ...rest} = x; const fields = {...x.row}; Object.keys(x.pk).forEach(c => delete fields[c]);
          const {data, error} = await matchPk(sb.from(t).update(fields), x.pk).select(Object.keys(x.pk).join(",")); fail(error);
          if(!data || !data.length) throw new Error("permission denied for this change");
        }
        LAST.set(x.k, {table:x.table, pk:x.pk, row:x.row, json:x.json});
      }
    }
  }
}

/* ---------- accounts (Super Admin / Developer) ---------- */
async function updateProfile(id, fields){
  const {data, error} = await sb.from("profiles").update(fields).eq("id", id).select("id"); fail(error);
  if(!data.length) throw new Error("permission denied");
  await loadProfiles();
}
// Sends a sign-in link that creates the account. Uses a separate client so the Super Admin stays signed in.
async function inviteAccount(email, fullName){
  const tmp = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {auth:{persistSession:false, autoRefreshToken:false, detectSessionInUrl:false, storageKey:"agc-invite"}});
  const {error} = await tmp.auth.signInWithOtp({email, options:{shouldCreateUser:true, emailRedirectTo:location.origin+location.pathname, data:{full_name:fullName}}});
  fail(error);
  for(let i = 0; i < 5; i++){                       // the profile row is created by a database trigger
    await loadProfiles(); const p = PROFILES.find(x => x.email.toLowerCase()===email.toLowerCase()); if(p) return p;
    await new Promise(r => setTimeout(r, 600));
  }
  return null;
}
