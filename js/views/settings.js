/* =====================================================================
   AGC Learning Portal — Settings: everyone's own name, phone (parents), email, password and appearance.
   Name and phone are saved by update_my_profile() in supabase/schema.sql; email and password by Supabase Auth.
   Scripts share one global scope and load in the order listed in index.html.
   ===================================================================== */
const THEME_KEY = "agc-theme";
function getTheme(){ try { return localStorage.getItem(THEME_KEY) || "system"; } catch(e) { return "system"; } }
function applyTheme(t){ if(t==="light" || t==="dark") document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }
function setTheme(t){ try { localStorage.setItem(THEME_KEY, t); } catch(e) {} applyTheme(t); }

V.settings = () => {
  const role = realRole(), s = (role==="parent" || role==="student") ? stu(ME.student) : null;
  const lockName = role==="student";
  const theme = getTheme();
  const row = (k, v) => `<div class="row"><span class="small muted">${k}</span><span class="small" style="font-family:var(--display);font-weight:500;text-align:right">${v}</span></div>`;
  const themeOpt = (v, label, hint) => `<label class="theme-opt"><input type="radio" name="theme" value="${v}" ${theme===v?"checked":""}><span><b>${label}</b><span class="small muted">${hint}</span></span></label>`;
  return `<div class="head"><h1>Settings</h1><p>Your account details, password and how the portal looks on this device.</p></div>
  <div class="grid g2">
    <form class="card" data-form="myprofile"><h2>Your profile</h2>
      <div class="field"><label for="stn">Your name</label><input type="text" id="stn" name="name" value="${esc(ME.name)}" maxlength="120" required ${lockName?"readonly":""}>
        ${lockName?`<span class="small muted">Your name is on your AGC record. Ask your parent or AGC Tutorials to change it.</span>`:
          role==="tutor"?`<span class="small muted">Your students' Tutor field updates to match.</span>`:""}</div>
      ${role==="parent"?`<div class="field"><label for="stp">Phone number</label><input type="tel" id="stp" name="phone" value="${esc(s?.profile?.parentPhone||"")}" maxlength="40" autocomplete="tel" placeholder="(555) 123-4567"></div>`:""}
      <div class="list" style="margin:4px 0 16px">
        ${row("Account type", roleName(role))}
        ${s?row(role==="parent"?"Your child":"Student", esc(s.name)):""}
      </div>
      ${lockName?"":`<button class="btn btn-primary">Save profile</button>`}
    </form>

    <form class="card" data-form="myemail"><h2>Email</h2>
      <p class="small muted" style="margin-top:0">You log in with this email. Changing it sends a confirmation link; the new email works once you click it.</p>
      <div class="field"><label for="ste">Current email</label><input type="email" id="ste" value="${esc(ME.email)}" readonly></div>
      <div class="field"><label for="ste2">New email</label><input type="email" id="ste2" name="email" autocomplete="email" required></div>
      <p class="form-msg small" role="status" hidden></p>
      <button class="btn btn-ghost">Change email</button>
    </form>

    <form class="card" data-form="mypassword"><h2>Password</h2>
      <div class="field"><label for="stc">Current password</label><input type="password" id="stc" name="current" autocomplete="current-password" required></div>
      <div class="field"><label for="stw">New password</label><input type="password" id="stw" name="pw" autocomplete="new-password" minlength="8" required><span class="small muted">At least 8 characters.</span></div>
      <div class="field"><label for="stw2">Type the new password again</label><input type="password" id="stw2" name="pw2" autocomplete="new-password" minlength="8" required></div>
      <p class="form-msg small" role="alert" hidden></p>
      <button class="btn btn-ghost">Change password</button>
    </form>

    <div class="card"><h2>Appearance</h2>
      <p class="small muted" style="margin-top:0">Saved on this device only.</p>
      <div class="theme-opts" role="radiogroup" aria-label="Appearance">
        ${themeOpt("system","Match my device","Light or dark, following your phone or computer")}
        ${themeOpt("light","Light","Cream background")}
        ${themeOpt("dark","Dark","Navy background, easier at night")}
      </div>
    </div>
  </div>`;
};

/* ---------- saving ---------- */
function formMsg(f, text, bad){ const m = f.querySelector(".form-msg"); if(!m) return; m.textContent = text; m.hidden = !text; m.classList.toggle("bad", !!bad); }
async function saveMyProfile(f, d){
  const btn = f.querySelector("button"); btn.disabled = true;
  const {data, error} = await sb.rpc("update_my_profile", {p_name:(d.name||"").trim(), p_phone: d.phone!==undefined ? d.phone.trim() : null});
  btn.disabled = false;
  if(error){ toast("Not saved: "+error.message); return; }
  ME.name = data.name;
  try { await loadAll(); } catch(e) {}
  toast("Profile saved"); render();
}
async function changeMyEmail(f, d){
  const email = (d.email||"").trim().toLowerCase();
  if(!email || email===String(ME.email).toLowerCase()){ formMsg(f, "Enter a different email address.", true); return; }
  const btn = f.querySelector("button"); btn.disabled = true;
  const {error} = await sb.auth.updateUser({email}, {emailRedirectTo: location.origin + location.pathname});
  btn.disabled = false;
  if(error){ formMsg(f, authMsg(error), true); return; }
  f.reset();
  formMsg(f, `Almost done: we sent a confirmation link to ${email}. Click it to finish. (You may also get a link at ${ME.email}; click that one too.) Until then, keep logging in with ${ME.email}.`);
}
async function changeMyPassword(f, d){
  if(d.pw.length < 8){ formMsg(f, "Use at least 8 characters.", true); f.pw.focus(); return; }
  if(d.pw !== d.pw2){ formMsg(f, "The two new passwords don't match.", true); f.pw2.focus(); return; }
  const btn = f.querySelector("button"); btn.disabled = true; formMsg(f, "");
  const check = await sb.auth.signInWithPassword({email:ME.email, password:d.current});   // confirm it's really them
  if(check.error){ btn.disabled = false; formMsg(f, "Your current password isn't right.", true); f.current.value = ""; f.current.focus(); return; }
  const {error} = await sb.auth.updateUser({password:d.pw});
  btn.disabled = false;
  if(error){ formMsg(f, authMsg(error), true); return; }
  f.reset(); toast("Password changed");
}
