/* =====================================================================
   AGC Learning Portal — Accounts (Super Admin & Developer) and first-time setup.
   Scripts share one global scope and load in the order listed in index.html.
   ===================================================================== */
const ROLES = [["","No access yet"],["student","Student"],["parent","Parent"],["tutor","Tutor"],["admin","Admin"],["superadmin","Super Admin"],["developer","Developer"]];
const roleName = r => (ROLES.find(x => x[0]===(r||""))||ROLES[0])[1];

/* ---------- Add a user now (no email): admin_create_user() in supabase/schema.sql ---------- */
let ADDED = null;  // the account just added, so its login details can be shown and copied
// Easy-to-read temporary password: no 0/O or 1/l/I
function tempPassword(){
  const set = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789", r = new Uint32Array(10);
  crypto.getRandomValues(r);
  const pw = Array.from(r, n => set[n % set.length]).join("");
  return /\d/.test(pw) && /[a-z]/.test(pw) && /[A-Z]/.test(pw) ? pw : tempPassword();
}
async function addUserNow(f, d){
  const btn = f.querySelector('button:not([type="button"])'); btn.disabled = true; btn.textContent = "Adding…";
  const email = d.email.trim().toLowerCase(), name = d.name.trim(), role = d.role || null;
  const {error} = await sb.rpc("admin_create_user", {p_email:email, p_password:d.password, p_name:name, p_role:role,
    p_student: ["student","parent"].includes(role) ? (d.student || null) : null});
  if(error){ btn.disabled = false; btn.textContent = "Add user"; toast("Not added: "+error.message); return; }
  ADDED = {email, name, password:d.password};
  try { await loadProfiles(); } catch(e) {}
  toast("Account added for "+name); render(); window.scrollTo(0,0);
}
function copyLogin(){
  if(!ADDED) return;
  const text = `AGC Learning Portal\n${location.origin+location.pathname}\nEmail: ${ADDED.email}\nTemporary password: ${ADDED.password}\nYou'll choose your own password the first time you log in.`;
  (navigator.clipboard?.writeText(text) || Promise.reject()).then(() => toast("Login details copied"), () => toast("Couldn't copy. Select the details and copy them instead."));
}

// Database connected but empty: load the starter courses (and optionally the demo students)
V.setup = () => `<div class="head"><h1>Set up the portal</h1><p>The portal is connected to Supabase, but the database is empty. Choose what to start with. You can change everything afterwards.</p></div>
  <div class="grid g2">
    <div class="card"><h2>Courses only</h2><p class="small muted">The course library and assessments, with no students. Best for going live with real families.</p>
      <button class="btn btn-primary" data-act="dbseed" data-mode="courses">Load courses</button></div>
    <div class="card"><h2>Courses and demo students</h2><p class="small muted">Everything in the demo (3 students, notes, assignments and payments) for trying the portal out.</p>
      <button class="btn btn-ghost" data-act="dbseed" data-mode="full">Load demo data</button></div>
    ${oldBrowserData()?`<div class="card"><h2>Data saved in this browser</h2><p class="small muted">This browser still has portal data from before the move to Supabase. Copy it into the database.</p>
      <button class="btn btn-ghost" data-act="devimportold">Import browser data</button></div>`:""}
  </div>`;
V.notready = () => `<div class="head"><h1>Almost ready</h1><p>AGC Tutorials is still setting up the portal. Please check back soon.</p></div>`;

V.accounts = () => {
  const roleOpts = (sel, lock) => ROLES.map(([v,l]) => `<option value="${v}" ${v===(sel||"")?"selected":""} ${lock&&v!==(sel||"")?"disabled":""}>${l}</option>`).join("");
  const stuOpts = sel => `<option value="">No student</option>` + S.students.map(s => `<option value="${s.id}" ${s.id===sel?"selected":""}>${esc(s.name)}</option>`).join("");
  const waiting = PROFILES.filter(p => !p.role);
  const sorted = [...waiting, ...PROFILES.filter(p => p.role)];
  return `<div class="head"><h1>Accounts</h1><p>Everyone who can log in to the portal. New accounts can't see anything until you give them a role. Parents and students also need their student chosen.</p></div>
  ${waiting.length?`<div class="card" style="border-left:4px solid var(--gold);margin-bottom:16px"><b>${waiting.length} account${waiting.length>1?"s":""} waiting for a role.</b> <span class="small muted">Choose a role below and save.</span></div>`:""}
  ${ADDED?`<div class="card acct-added" role="status"><h2>Account ready for ${esc(ADDED.name)}</h2>
    <p class="small" style="margin-top:0">Give them these details. The first time they log in, they'll choose their own password.</p>
    <div class="acct-cred"><div><span class="small muted">Portal</span><b>${esc(location.origin+location.pathname)}</b></div>
      <div><span class="small muted">Email</span><b>${esc(ADDED.email)}</b></div>
      <div><span class="small muted">Temporary password</span><b class="mono">${esc(ADDED.password)}</b></div></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><button type="button" class="btn btn-primary" data-act="copycred">Copy login details</button><button type="button" class="btn btn-ghost" data-act="dismissadded">Done</button></div></div>`:""}
  <form class="card acct-invite" data-form="quickadd"><h2>Add a user now</h2>
    <p class="small muted" style="margin-top:0">Creates the account straight away with a temporary password you give them. No email is sent.</p>
    <div class="form-row">
      <div class="field"><label for="qaem">Email</label><input type="email" id="qaem" name="email" required autocomplete="off"></div>
      <div class="field"><label for="qanm">Full name</label><input type="text" id="qanm" name="name" required placeholder="e.g. Ana Santos"></div>
      <div class="field"><label for="qarl">Role</label><select id="qarl" name="role" required>${roleOpts("parent")}</select></div>
      <div class="field"><label for="qast">Student (for parents &amp; students)</label><select id="qast" name="student">${stuOpts("")}</select></div>
      <div class="field"><label for="qapw">Temporary password</label><div class="pw"><input type="text" id="qapw" name="password" minlength="8" required value="${tempPassword()}" autocomplete="off" spellcheck="false"><button type="button" data-act="genpw" aria-label="Make a new temporary password">New</button></div></div>
    </div>
    <button class="btn btn-primary">Add user</button>
  </form>
  <form class="card acct-invite" data-form="invite"><h2>Invite by email</h2>
    <p class="small muted" style="margin-top:0">They'll get an email with a link to log in and choose their password.</p>
    <div class="form-row">
      <div class="field"><label for="ivem">Email</label><input type="email" id="ivem" name="email" required></div>
      <div class="field"><label for="ivnm">Full name</label><input type="text" id="ivnm" name="name" required placeholder="e.g. Ana Santos"></div>
      <div class="field"><label for="ivrl">Role</label><select id="ivrl" name="role" required>${roleOpts("parent")}</select></div>
      <div class="field"><label for="ivst">Student (for parents &amp; students)</label><select id="ivst" name="student">${stuOpts("")}</select></div>
    </div>
    <button class="btn btn-primary">Send invitation</button>
  </form>
  <h2 class="section-title">All accounts (${PROFILES.length})</h2>
  <p class="small muted" style="margin-top:-8px">A tutor's full name must match the name used in students' <b>Tutor</b> field, so they see the right students.</p>
  <div class="acct-list">${sorted.map(p => { const me = p.id===ME.id;
    return `<form class="card acct" data-form="account" data-id="${p.id}">
      <div class="acct-who"><b>${esc(p.email)}</b><span class="tag ${p.role?"":"warn"}">${me?"You · ":""}${roleName(p.role)}</span></div>
      <div class="field"><label for="an-${p.id}">Full name</label><input type="text" id="an-${p.id}" name="name" value="${esc(p.full_name)}"></div>
      <div class="field"><label for="ar-${p.id}">Role</label><select id="ar-${p.id}" name="role" ${me?'title="You can\'t change your own role"':""}>${roleOpts(p.role, me)}</select></div>
      <div class="field"><label for="as-${p.id}">Student</label><select id="as-${p.id}" name="student">${stuOpts(p.student_id)}</select></div>
      <button class="btn btn-ghost btn-sm">Save</button>
    </form>`; }).join("") || empty("No accounts yet.")}</div>`;
};
