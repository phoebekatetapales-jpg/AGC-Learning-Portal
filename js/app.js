/* =====================================================================
   AGC Learning Portal — Navigation, login, page rendering and event handling. Starts the app.
   Scripts share one global scope and load in the order listed in index.html.
   ===================================================================== */
/* ---------- navigation ---------- */
const NAV = {
  student:[["dashboard","Dashboard"],["courses","My courses"],["assignments","Assignments"],["assessments","Assessments"],["notes","Session notes"],["schedule","Schedule"],["settings","Settings"]],
  parent:[["overview","Overview"],["notes","Session notes"],["schedule","Schedule"],["packages","Packages & balance"],["settings","Settings"]],
  tutor:[["tdash","Dashboard"],["log","Log a session"],["review","Review work"],["schedule","Schedule"],["calendar","Calendar"],["hours","Hours & payments"],["library","Course library"],["settings","Settings"]],
  admin:[["adash","Students & progress"],["tutors","Tutors"],["profiles","Student profiles"],["schedule","Schedule"],["calendar","Calendar"],["settings","Settings"]],
  superadmin:[["portal","Portal progress"],["adash","Students & progress"],["tutors","Tutors"],["profiles","Student profiles"],["schedule","Schedule"],["calendar","Calendar"],["hours","Tutor hours & payments"],["access","Admin access"],["accounts","Accounts"],["settings","Settings"]],
  developer:[["dev","System"],["devdata","Data editor"],["accounts","Accounts"],["settings","Settings"]]
};
const ALLOWED = {
  student:["dashboard","courses","course","lesson","assignments","assignment","assessments","quiz","notes","schedule","settings"],
  parent:["overview","notes","schedule","packages","settings"],
  // Tutors don't see student pages (progress or profiles): only Admin and Super Admin do.
  tutor:["tdash","log","review","assignment","schedule","calendar","hours","library","course","lesson","settings"],
  admin:["adash","tutors","tutor","student","profiles","profile","schedule","calendar","settings"],
  superadmin:["portal","adash","tutors","tutor","student","profiles","profile","schedule","calendar","hours","access","accounts","settings"],
  developer:["dev","devdata","accounts","settings"]
};
// Pages the Admin only sees when the Super Admin allows it
const NEEDS = {adash:"viewStudents", tutors:"viewStudents", tutor:"viewStudents", student:"viewStudents", profiles:"viewProfiles", profile:"viewProfiles", schedule:"viewSchedule", calendar:"viewSchedule"};
const navFor = role => NAV[role].filter(([k]) => role!=="admin" || !NEEDS[k] || can(NEEDS[k]));
function route(){ const h = location.hash.replace(/^#\/?/,""); const [name,...args] = h.split("/"); return {name,args}; }

/* ---------- Sign-in (Supabase Auth) ----------
   Accounts are real Supabase users. A new account has no role (and sees nothing) until the
   Super Admin gives it one on the Accounts page. Data access is enforced by the database. */
const loginShell = (title, sub, body, foot="") => `<div class="login"><div class="login-card narrow">
  <div class="login-logo"><img src="${LOGO}" alt="AGC Tutorials — Aspire. Grow. Conquer."></div>
  <h1>${title}</h1>${sub?`<p class="sub">${sub}</p>`:""}${body}${foot}</div></div>`;
const loginErr = msg => `<div class="login-err" role="alert" ${msg?"":"hidden"}>${esc(msg||"")}</div>`;
function showLoginError(f, msg){ const e = f.querySelector(".login-err"); e.textContent = msg; e.hidden = false; }
function busy(f, on, label){ const b = f.querySelector('button[type="submit"]'); if(!b.dataset.label) b.dataset.label = b.textContent; b.disabled = on; b.textContent = on ? label : b.dataset.label; }
const authMsg = err => /invalid login/i.test(err?.message||"") ? "That email and password don't match. Check them and try again."
  : /email not confirmed/i.test(err?.message||"") ? "Please open the link in the email we sent you first."
  : /rate limit|too many/i.test(err?.message||"") ? "Too many tries. Please wait a few minutes and try again."
  : /fetch|network/i.test(err?.message||"") ? "Can't reach the portal right now. Check your internet connection and try again."
  : (err?.message || "Something went wrong. Please try again.");

function renderLogin(msg){
  document.getElementById("root").innerHTML = loginShell("Log in", "Welcome to the AGC Learning Portal.",
    `<form class="login-form" id="loginForm" novalidate>
      ${loginErr(msg)}
      <div class="field"><label for="le">Email</label><input type="email" id="le" name="email" autocomplete="username" required></div>
      <div class="field"><label for="lp">Password</label><div class="pw"><input type="password" id="lp" name="password" autocomplete="current-password" required><button type="button" data-act="togglepw" aria-controls="lp" aria-pressed="false">Show</button></div></div>
      <div class="login-row"><label><input type="checkbox" name="remember" ${(()=>{try{return localStorage.getItem(REMEMBER_KEY)==="0"?"":"checked"}catch(e){return "checked"}})()}> Keep me logged in</label><button type="button" class="linkbtn" data-act="forgot">Forgot password?</button></div>
      <button type="submit" class="btn btn-primary">Log in</button>
    </form>`,
    `<p class="foot">New to the portal? Ask AGC Tutorials for an invitation at <a href="mailto:rconcepcion@agctutorials.com">rconcepcion@agctutorials.com</a>.</p><p class="foot" data-install-slot="linkbtn">${installButton("linkbtn")}</p>`);
  const f = document.getElementById("loginForm");
  f.addEventListener("input", () => { f.querySelector(".login-err").hidden = true; });
  f.addEventListener("submit", async e => {
    e.preventDefault();
    const email = f.email.value.trim().toLowerCase(), password = f.password.value;
    if(!email || !password){ showLoginError(f, "Enter your email and password."); (email?f.password:f.email).focus(); return; }
    try { localStorage.setItem(REMEMBER_KEY, f.remember.checked ? "1" : "0"); } catch(e2) {}
    busy(f, true, "Logging in…");
    const {data, error} = await sb.auth.signInWithPassword({email, password});
    if(error){ busy(f, false); showLoginError(f, authMsg(error)); f.password.value = ""; f.password.focus(); return; }
    await enter(data.user);
  });
}
function renderForgot(){
  document.getElementById("root").innerHTML = loginShell("Reset your password", "We'll email you a link to choose a new password.",
    `<form class="login-form" id="forgotForm" novalidate>${loginErr("")}
      <div class="field"><label for="fe">Email</label><input type="email" id="fe" name="email" autocomplete="username" required></div>
      <button type="submit" class="btn btn-primary">Email me a reset link</button></form>`,
    `<p class="foot"><button type="button" class="linkbtn" data-act="tologin">Back to log in</button></p>`);
  const f = document.getElementById("forgotForm");
  f.addEventListener("submit", async e => {
    e.preventDefault(); const email = f.email.value.trim();
    if(!email){ showLoginError(f, "Enter your email."); return; }
    busy(f, true, "Sending…");
    const {error} = await sb.auth.resetPasswordForEmail(email, {redirectTo: location.origin + location.pathname});
    busy(f, false);
    if(error){ showLoginError(f, authMsg(error)); return; }
    f.outerHTML = `<div class="login-form"><p style="margin:0">If <b>${esc(email)}</b> has a portal account, a reset link is on its way. Open it on this device to choose a new password.</p></div>`;
  });
}
// first: arrived from an invitation. temp: logged in with a temporary password the Super Admin set.
function renderSetPassword(first, temp){
  document.getElementById("root").innerHTML = loginShell(temp ? "Choose your own password" : first ? "Welcome! Choose a password" : "Choose a new password",
    temp ? "You logged in with a temporary password. Choose your own to continue (at least 8 characters)."
         : "Use at least 8 characters. You'll use it with your email to log in.",
    `<form class="login-form" id="pwForm" novalidate>${loginErr("")}
      <div class="field"><label for="np">New password</label><input type="password" id="np" name="pw" autocomplete="new-password" minlength="8" required></div>
      <div class="field"><label for="np2">Type it again</label><input type="password" id="np2" name="pw2" autocomplete="new-password" minlength="8" required></div>
      <button type="submit" class="btn btn-primary">Save password</button></form>`,
    temp ? `<p class="foot"><button type="button" class="linkbtn" data-act="logout">Log out</button></p>` : "");
  const f = document.getElementById("pwForm");
  f.addEventListener("input", () => { f.querySelector(".login-err").hidden = true; });
  f.addEventListener("submit", async e => {
    e.preventDefault();
    if(f.pw.value.length < 8){ showLoginError(f, "Use at least 8 characters."); f.pw.focus(); return; }
    if(f.pw.value !== f.pw2.value){ showLoginError(f, "The two passwords don't match."); f.pw2.focus(); return; }
    busy(f, true, "Saving…");
    const {data, error} = await sb.auth.updateUser({password: f.pw.value, data: {temp_password: false}});
    if(error){ busy(f, false); showLoginError(f, authMsg(error)); return; }
    toast("Password saved"); history.replaceState(null, "", location.pathname); await enter(data.user);
  });
}
function renderNotice(title, text){
  document.getElementById("root").innerHTML = loginShell(title, "", `<div class="login-form"><p style="margin:0">${text}</p></div>`,
    `<p class="foot"><button type="button" class="linkbtn" data-act="logout">Log out</button></p>`);
}
function renderLoading(text){ document.getElementById("root").innerHTML = `<div class="login"><p class="muted">${esc(text||"Loading…")}</p></div>`; }
function renderNoConfig(){
  renderNotice("Portal setup needed", `The portal isn't connected to its database yet. Add the Supabase URL and anon key in <b>js/config.js</b> (see README → “Connect to Supabase”).`);
  document.querySelector(".login .foot")?.remove();
}

// After sign-in: load who this is and what they may see, then show the portal.
async function enter(user){
  if(user?.user_metadata?.temp_password){ renderSetPassword(false, true); return; }  // added by the Super Admin
  renderLoading("Loading your portal…");
  try {
    const {data:p, error} = await sb.from("profiles").select("id,email,full_name,role,student_id").eq("id", user.id).maybeSingle();
    if(error) throw error;
    ME = {id:user.id, email:user.email, name:p?.full_name||"", role:p?.role||null, student:p?.student_id||null};
    if(!ME.role){ renderNotice("Almost there", `You're signed in as <b>${esc(user.email)}</b>, but AGC Tutorials hasn't given this account access yet. We'll let you know when it's ready. Questions? Email <a href="mailto:rconcepcion@agctutorials.com">rconcepcion@agctutorials.com</a>.`); return; }
    await loadAll();
    if((ME.role==="student"||ME.role==="parent") && !stu(ME.student)){ renderNotice("Almost there", `Your account isn't linked to a student yet. Please ask AGC Tutorials to finish setting it up: <a href="mailto:rconcepcion@agctutorials.com">rconcepcion@agctutorials.com</a>.`); return; }
    if(!ALLOWED[ME.role].includes(route().name)) location.hash = "#/"+NAV[ME.role][0][0];
    render();
  } catch(err) {
    logError(err.message, "sign-in");
    if(!navigator.onLine){ renderNotice("You're offline", "Connect to the internet, then reopen the app. The portal needs a connection to load your latest lessons, notes and schedule."); return; }
    renderNotice("Couldn't load the portal", `Something went wrong while loading your data: ${esc(err.message)}. Please refresh the page to try again.`);
  }
}
async function logout(){ ME = null; S = null; DB_READY = false; LAST = new Map(); try { await sb.auth.signOut(); } catch(e) {} history.replaceState(null, "", location.pathname); renderLogin(); }

function whoLabel(){
  if(ME.dev){  // Developer previewing another role
    if(ME.role==="tutor") return {n:S.tutor||"Tutor",r:"Tutor"};
    if(ME.role==="admin") return {n:ADMIN,r:"Admin"};
    if(ME.role==="superadmin") return {n:SUPER,r:"Super Admin"};
  }
  const n = ME.name || ME.email;
  if(ME.role==="tutor") return {n, r:n===S.tutor?"Founder & Tutor":"Tutor"};
  if(ME.role==="admin") return {n, r:"Admin"};
  if(ME.role==="superadmin") return {n, r:"Super Admin"};
  if(ME.role==="developer") return {n, r:"System maintenance"};
  const s = stu(ME.student); if(!s) return {n, r:""};
  return ME.role==="parent" ? {n:s.parent||n,r:"Parent of "+s.name.split(" ")[0]} : {n:s.name,r:"Student · "+s.grade};
}
function render(){
  if(!ME){ renderLogin(); return; }
  let {name,args} = route();
  if(!ALLOWED[ME.role]){ logout(); return; }
  if(!ALLOWED[ME.role].includes(name)){ name = (navFor(ME.role)[0]||NAV[ME.role][0])[0]; history.replaceState(null,"","#/"+name); args=[]; }
  let html;
  const noData = !Object.keys(S.courses||{}).length;
  try { html = noData ? (isFullStaff() ? V.setup() : V.notready()) : ME.role==="admin" && NEEDS[name] && !can(NEEDS[name]) ? V.restricted() : (V[name]||V.notfound)(...args); }
  catch(err) { logError(err.message, "#/"+name); html = `<div class="head"><h1>Something went wrong</h1><p>This page couldn't load. The error was saved to the Developer error log.</p></div><div class="card"><p class="small muted" style="margin:0">${esc(err.message)}</p></div>`; }
  if(ME.dev){ const w0 = whoLabel(); html = `<div class="devbar"><span>Developer preview · viewing as <b>${esc(w0.n)}</b> (${esc(w0.r)})</span><button data-act="devback">Back to Developer</button></div>` + html; }
  const pending = S.assignments.filter(a=>a.status==="submitted").length;
  const todo = ME.role==="student" ? assignFor(ME.student).filter(a=>a.status==="assigned").length : 0;
  const parentOf = {course:"courses",lesson:ME.role==="tutor"?"library":"courses",assignment:ME.role==="tutor"?"review":"assignments",quiz:"assessments",student:ME.role==="tutor"?"students":"adash",profile:"profiles",tutor:"tutors"};
  const active = parentOf[name] || name;
  const w = whoLabel();
  document.getElementById("root").innerHTML = `<div class="app">
    <div class="topbar"><button data-act="menu" aria-controls="side" aria-expanded="false">Menu</button><b>AGC Learning Portal</b></div>
    <div class="scrim" data-act="closemenu"></div>
    <aside class="side" id="side"><div class="logo"><img src="${LOGO}" alt="AGC Tutorials"></div>
      <nav aria-label="Main">${navFor(ME.role).map(([k,l])=>{const badge=k==="review"&&pending?`<span class="pill">${pending}</span>`:k==="assignments"&&todo?`<span class="pill">${todo}</span>`:"";return `<a href="#/${k}" ${k===active?'aria-current="page"':""}>${l}${badge}</a>`}).join("")}</nav>
      ${viewAsSelect()}
      <div data-install-slot="installbtn">${installButton("installbtn")}</div>
      <div class="who"><b>${esc(w.n)}</b><span>${esc(w.r)}</span><br><button data-act="logout">Log out</button></div>
    </aside>
    <main><div class="page">${html}</div></main></div>`;
  document.querySelector("main").focus?.();
  // A side panel is open: stop the page behind it scrolling, and move focus into it when it opens
  const panel = document.querySelector(".day-panel");
  document.documentElement.classList.toggle("panel-open", !!panel);
  if(panel && panel.classList.contains("anim")){ panel.querySelector(".dp-sheet").focus(); CAL.anim = false; }
}

/* ---------- events ---------- */
document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if(!b) return;
  const a = b.dataset.act;
  if(a==="logout"){ logout(); }
  if(a==="forgot"){ renderForgot(); }
  if(a==="install"){ installApp(); }
  if(a==="genpw"){ const i = document.getElementById("qapw"); if(i){ i.value = tempPassword(); i.focus(); } }
  if(a==="copycred"){ copyLogin(); }
  if(a==="dismissadded"){ ADDED = null; render(); }
  if(a==="closeioshelp"){ closeIOSHelp(); }
  if(a==="tologin"){ renderLogin(); }
  if(a==="togglepw"){ const i = document.getElementById("lp"), show = i.type==="password"; i.type = show?"text":"password"; b.textContent = show?"Hide":"Show"; b.setAttribute("aria-pressed", String(show)); i.focus(); }
  if(a==="menu"){ document.getElementById("side").classList.add("open"); document.querySelector(".scrim").classList.add("show"); b.setAttribute("aria-expanded","true"); }
  if(a==="closemenu"){ document.getElementById("side").classList.remove("open"); b.classList.remove("show"); }
  if(a==="complete"){ const s = currentStudent(); if(!s.done.includes(b.dataset.lid)) s.done.push(b.dataset.lid); save(); toast("Lesson complete. One step higher!");
    location.hash = b.dataset.next ? `#/lesson/${b.dataset.cid}/${b.dataset.next}` : `#/course/${b.dataset.cid}`; }
  if(a==="permdefaults"){ S.adminPerms = defaultPerms(); S.accessLog.push({date:today(),text:"Admin access reset to defaults"}); save(); toast("Admin access reset to defaults"); render(); }
  if(a==="retake"){ lastQuiz = null; render(); window.scrollTo(0,0); }
  if(a==="csv"){ downloadCsv(b.dataset.kind); toast("Download started"); }
  if(a==="devback"){ switchView("developer"); }
  if(a==="calday"){ CAL.day = b.dataset.d; CAL.open = true; CAL.anim = true; render(); }
  if(a==="calclose"){ closeDayPanel(); }
  if(a==="calstep"){ stepDay(Number(b.dataset.n)); }
  if(a==="calavail"){ CAL.open = false; render(); const dd = document.querySelector(".av-drop"); if(dd){ dd.open = true; dd.scrollIntoView({behavior:"smooth",block:"center"}); dd.querySelector("input,select")?.focus(); } }
  if(a==="calmove"){ const [y,m] = CAL.ym.split("-").map(Number); const d = new Date(y, m-1+Number(b.dataset.n), 1); CAL.ym = iso(d).slice(0,7); CAL.day = CAL.ym===today().slice(0,7) ? today() : iso(d); render(); }
  if(a==="avdel" && canAvail()){ S.unavail = (S.unavail||[]).filter(x => x.id!==b.dataset.id); save(); toast("Unavailable time removed"); render(); }
  if(a==="renewpick" && ME?.role==="parent"){ RENEW = b.dataset.pkg; render(); document.getElementById("renew")?.scrollIntoView({behavior:"smooth",block:"start"}); }
  if(a==="renewcancel"){ RENEW = null; render(); }
  if(a==="caltoday"){ CAL = {ym:today().slice(0,7), day:today(), open:false}; render(); }
  if(a==="devrevert"){ render(); toast("Edits discarded"); }
  if(a==="devclearerr"){ try{ localStorage.removeItem(ERR_KEY); }catch(e){} logDev("Cleared the error log"); save(); toast("Error log cleared"); render(); }
  if(a==="devexport"){ const blob = new Blob([JSON.stringify(S,null,2)],{type:"application/json"}); const l = document.createElement("a");
    l.href = URL.createObjectURL(blob); l.download = `agc-portal-backup_${today()}.json`; l.click(); setTimeout(()=>URL.revokeObjectURL(l.href),1000);
    logDev("Downloaded a backup"); save(); toast("Backup downloaded"); }
  if(a==="devreset" && confirm("Replace ALL portal data for EVERYONE with the demo data? Download a backup first if you need it.")){ S = normalize(seed()); ensurePay(); logDev("Reset all data to demo data"); save()?.then(()=>{ toast("Reset to demo data"); render(); }); }
  if(a==="dbseed" && isFullStaff()){ const d = normalize(seed());
    if(b.dataset.mode==="courses") ["students","assignments","results","notes","sessions","renewals"].forEach(k => d[k] = []);
    S = d; ensurePay(); logDev(b.dataset.mode==="courses" ? "Loaded the starter courses" : "Loaded the starter courses and demo students");
    b.disabled = true; b.textContent = "Loading…"; save()?.then(()=>{ toast("Portal data loaded"); render(); }); }
  if(a==="devimportold" && isFullStaff()){ const d = oldBrowserData(); if(!d) return;
    if(!confirm("Replace ALL portal data for everyone with the data saved in this browser before the move to Supabase?")) return;
    S = normalize(d); ensurePay(); logDev("Imported data saved in this browser"); save()?.then(()=>{ toast("Browser data imported"); render(); }); }
});
document.addEventListener("input", e => {
  if(e.target.id!=="pfq") return;
  const q = e.target.value.trim().toLowerCase(); let n = 0;
  document.querySelectorAll(".pf-tbl tbody tr[data-q]").forEach(tr => { const show = !q || tr.dataset.q.includes(q); tr.hidden = !show; if(show) n++; });
  document.querySelector(".pf-tbl .pf-none").hidden = n > 0;
  document.getElementById("pfcount").textContent = q ? `${n} of ${S.students.length} students` : `${S.students.length} students`;
});
document.addEventListener("change", e => {
  if(e.target.id==="vas"){ if(ME?.role==="developer" || ME?.dev) switchView(e.target.value); return; }
  if(e.target.name==="theme"){ setTheme(e.target.value); toast("Appearance updated"); return; }
  if(e.target.name==="allday"){ e.target.closest(".av-panel")?.classList.toggle("is-allday", e.target.checked); return; }
  if(e.target.id==="dk"){ location.hash = "#/devdata/"+e.target.value; return; }
  if(e.target.id==="devimp" && e.target.files[0]){ const file = e.target.files[0]; file.text().then(txt => {
    let d; try { d = JSON.parse(txt); } catch(err) { toast("That file isn't valid JSON"); return; }
    if(!d || !Array.isArray(d.students) || !Array.isArray(d.notes) || !d.courses){ toast("That file isn't an AGC portal backup"); return; }
    if(!confirm(`Replace ALL portal data for everyone with "${file.name}"?`)) return;
    S = normalize(d); logDev("Imported backup "+file.name); save()?.then(()=>{ toast("Backup imported"); render(); }); }); return; }
  if(e.target.id==="ls"){ const pe = document.getElementById("lpe"); if(pe) pe.value = stu(e.target.value)?.parentEmail||""; }
});
document.addEventListener("submit", e => {
  const f = e.target.closest("form[data-form]"); if(!f) return; e.preventDefault();
  const d = Object.fromEntries(new FormData(f)); const kind = f.dataset.form;
  if(kind==="submit"){ const a = S.assignments.find(x=>x.id===f.dataset.id); a.submission=d.ans.trim(); a.status="submitted"; save(); toast("Assignment submitted"); render(); }
  if(kind==="grade"){ const a = S.assignments.find(x=>x.id===f.dataset.id); a.grade=d.grade; a.feedback=d.fb.trim(); a.status="graded"; save(); toast("Graded work returned"); location.hash="#/review"; }
  if(kind==="quiz"){ const q = S.quizzes[f.dataset.id]; const answers = q.questions.map((_,i)=>Number(d["q"+i]));
    const score = answers.filter((x,i)=>x===q.questions[i].a).length;
    S.results.push({id:uid("r"),student:ME.student,quiz:q.id,score,total:q.questions.length,date:today()}); save();
    lastQuiz = {id:q.id,answers,score}; render(); window.scrollTo(0,0); }
  if(kind==="note"){ const s = stu(d.student); const email = (d.parentEmail||"").trim(); if(email) s.parentEmail = email;
    const n = {id:uid("n"),student:d.student,date:d.date,service:d.service,mode:d.mode,focus:d.focus.trim(),summary:d.summary.trim(),next:d.next.trim()};
    S.notes.push(n); s.pkg.used = Math.min(s.pkg.total, s.pkg.used+1); save();
    const mail = d.emailParent && email;
    toast(`Note saved · ${remaining(s)} sessions left for ${s.name.split(" ")[0]}${mail?" · opening email to "+s.parent.split(" ")[0]:d.emailParent?" · add a parent email to send notes":""}`);
    location.hash = ME.role==="tutor" ? "#/tdash" : "#/student/"+s.id; if(mail) location.href = noteMailto(n, email); }
  if(kind==="perms"){ if(ME.role!=="superadmin") return;
    const changes = PERMS.filter(p => !!d[p[0]] !== !!S.adminPerms[p[0]]).map(p => (d[p[0]]?"Allowed ":"Removed ")+p[1]);
    PERMS.forEach(p => S.adminPerms[p[0]] = !!d[p[0]]);
    changes.forEach(c => S.accessLog.push({date:today(),text:c}));
    save(); toast(changes.length ? `Admin access updated · ${changes.length} change${changes.length>1?"s":""}` : "No changes"); render(); }
  if(kind==="profile"){ if(!can("editProfiles")) return; const s = stu(f.dataset.id);
    if(d.name.trim()) s.name = d.name.trim(); if(d.grade.trim()) s.grade = d.grade.trim(); if(d.parent.trim()) s.parent = d.parent.trim();
    s.parentEmail = d.parentEmail.trim();
    s.tutors = (d.tutors||"").split(",").map(t=>t.trim()).filter(Boolean);
    s.profile = {birthday:d.birthday, school:d.school.trim(), lives:d.lives.trim(), from:d.from.trim(), enrolled:d.enrolled, source:d.source, parentPhone:d.parentPhone.trim(), emergency:d.emergency.trim(), needs:d.needs.trim()};
    save(); toast("Profile saved for "+s.name.split(" ")[0]); render(); }
  if(kind==="billing"){ if(!can("editBilling")) return; const s = stu(f.dataset.id);
    Object.assign(s.pkg, {price:Math.max(0,Number(d.price)||0), paid:Math.max(0,Number(d.paid)||0), due:d.due||"", expires:d.expires||""}); save();
    const b = billing(s); toast(b.owed ? `Saved · ${money(b.owed)} balance for ${s.parent.split(" ")[0]}` : "Saved · paid in full"); render(); }
  if(kind==="assign"){ S.assignments.push({id:uid("as"),student:d.student,course:d.course,title:d.title.trim(),due:d.due,instructions:d.instructions.trim(),status:"assigned"});
    const s = stu(d.student); if(!s.courses.includes(d.course)) s.courses.push(d.course); save(); toast("Assignment sent to "+s.name.split(" ")[0]); render(); }
  if(kind==="devdata"){ if(ME?.role!=="developer") return; const key = f.dataset.key; let v;
    try { v = JSON.parse(d.json); } catch(err) { toast("Not saved: invalid JSON · "+err.message.slice(0,80)); return; }
    const want = Array.isArray(S[key]) ? "list" : "object", got = Array.isArray(v) ? "list" : v && typeof v==="object" ? "object" : "other";
    if(S[key]!=null && want!==got){ toast(`Not saved: ${key} must be a ${want==="list"?"list [ … ]":"object { … }"}`); return; }
    if(key==="students" && v.some(s => !s || !s.id || !s.name || !s.pkg || !Array.isArray(s.courses) || !Array.isArray(s.done))){ toast("Not saved: every student needs id, name, pkg, courses and done"); return; }
    S[key] = v; logDev(`Edited ${(DATA_KEYS.find(x=>x[0]===key)||[key,key])[1]}`); save();
    const w = healthChecks().filter(i=>i[0]==="warn").length; toast(w ? `Saved · ${w} health warning${w>1?"s":""} to review` : "Saved · all health checks pass"); render(); }
  if(kind==="renew"){ if(ME?.role!=="parent") return; const btn = f.querySelector("button[type=submit],button:not([type])"); if(btn){ btn.disabled = true; btn.textContent = "Renewing…"; }
    confirmRenewal(currentStudent(), f.dataset.pkg).then(() => { render(); window.scrollTo(0,0); }); }
  if(kind==="account"){ if(!isFullStaff()) return; const btn = f.querySelector("button"); btn.disabled = true;
    updateProfile(f.dataset.id, {full_name:(d.name||"").trim(), role:d.role||null, student_id:["student","parent"].includes(d.role) ? (d.student||null) : null})
      .then(() => { toast("Account saved"); render(); }).catch(err => { btn.disabled = false; toast("Not saved: "+err.message); }); }
  if(kind==="quickadd"){ if(!isFullStaff()) return; addUserNow(f, d); }
  if(kind==="invite"){ if(!isFullStaff()) return; const btn = f.querySelector("button"); btn.disabled = true; btn.textContent = "Sending…";
    const email = d.email.trim().toLowerCase(), name = d.name.trim();
    inviteAccount(email, name).then(p => p ? updateProfile(p.id, {full_name:name, role:d.role||null, student_id:["student","parent"].includes(d.role) ? (d.student||null) : null}).then(() => p) : null)
      .then(p => { toast(p ? "Invitation sent to "+email : "Invitation sent. Set the role once "+email+" appears in the list."); render(); })
      .catch(err => { btn.disabled = false; btn.textContent = "Send invitation"; toast("Not sent: "+(/signups? not allowed/i.test(err.message) ? "turn on sign-ups in Supabase (see README)" : err.message)); }); }
  if(kind==="avail"){ if(!canAvail()) return;
    const allDay = !!d.allday, start = allDay ? "00:00" : d.start, end = allDay ? "24:00" : d.end;
    if(end <= start){ toast("End time must be after the start time"); return; }
    const weeks = Number(d.repeat)||0, base = parse(d.date); let added = 0, skipped = 0, clash = 0;
    for(let w=0; w<=Math.max(0,weeks-1); w++){
      const dt = new Date(base); dt.setDate(dt.getDate()+7*w); const ds = iso(dt);
      if(availOn(ds).some(x => start < x.end && x.start < end)){ skipped++; continue; }
      const blk = {id:uid("un"), date:ds, start, end, ...(allDay?{allDay:true}:{})};
      S.unavail.push(blk); added++; clash += clashes(blk).length; }
    save(); CAL.day = d.date; CAL.ym = d.date.slice(0,7);
    toast(added ? `Unavailable time added${added>1?` for ${added} weeks`:""}${skipped?` · ${skipped} skipped (already blocked)`:""}${clash?` · heads up: ${clash} session${clash>1?"s are":" is"} already booked then`:""}` : "Not added: that time is already blocked");
    render(); }
  if(kind==="myprofile"){ saveMyProfile(f, d); }
  if(kind==="myemail"){ changeMyEmail(f, d); }
  if(kind==="mypassword"){ changeMyPassword(f, d); }
  if(kind==="hours"){ HP = {status:d.status, tutor:d.tutor||"all", student:d.student, from:d.from<=d.to?d.from:d.to, to:d.from<=d.to?d.to:d.from}; render(); }
  if(kind==="session"){ S.sessions.push({id:uid("ss"),student:d.student,date:d.date,time:d.time,subject:d.subject.trim(),service:d.service,mode:d.mode}); save(); toast("Session scheduled"); render(); }
});
window.addEventListener("hashchange", () => { if(!ME || !S) return; if(route().name!=="calendar") CAL.open = false; if(route().name!=="accounts") ADDED = null; if(route().name!=="quiz") lastQuiz=null; if(route().name!=="packages") RENEW=null; render(); window.scrollTo(0,0); });

/* ---------- start ---------- */
async function start(){
  if(!sb){ renderNoConfig(); return; }
  if(AUTH_LINK.error){ history.replaceState(null, "", location.pathname); renderLogin("That link has expired or was already used. Log in, or use “Forgot password?” to get a new one."); return; }
  renderLoading();
  sb.auth.onAuthStateChange(event => { if(event==="PASSWORD_RECOVERY") renderSetPassword(false); });
  const {data:{session}} = await sb.auth.getSession();
  if(!session){ renderLogin(); return; }
  if(["invite","recovery","signup","magiclink"].includes(AUTH_LINK.type)){ renderSetPassword(AUTH_LINK.type!=="recovery"); return; }
  await enter(session.user);
}
start();
