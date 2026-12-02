/* =====================================================================
   AGC Learning Portal — install as an app (Progressive Web App).
   Chrome, Edge and Android offer a real "Install" prompt; on iPhone/iPad we show the
   Share → "Add to Home Screen" steps. Nothing shows once the portal is running as the app.
   Scripts share one global scope and load in the order listed in index.html.
   ===================================================================== */
let installPrompt = null;
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const canInstall = () => !isStandalone() && (!!installPrompt || isIOS());
const installButton = cls => canInstall() ? `<button type="button" class="${cls}" data-act="install">Install the app</button>` : "";
function refreshInstall(){ document.querySelectorAll("[data-install-slot]").forEach(el => { el.innerHTML = installButton(el.dataset.installSlot); }); }

window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installPrompt = e; refreshInstall(); });
window.addEventListener("appinstalled", () => { installPrompt = null; refreshInstall(); toast("App installed. Open it from your home screen or apps."); });

async function installApp(){
  if(installPrompt){ installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; refreshInstall(); return; }
  if(isIOS()) showIOSHelp();
}
function showIOSHelp(){
  closeIOSHelp();
  const share = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="vertical-align:-3px"><path d="M12 3v12M7 8l5-5 5 5M5 12v8h14v-8"/></svg>`;
  document.body.insertAdjacentHTML("beforeend", `<div class="ios-help" role="dialog" aria-modal="true" aria-labelledby="iosh">
    <div class="ios-help-card"><h2 id="iosh">Install the AGC Portal</h2>
      <ol><li>Tap the <b>Share</b> button ${share} at the bottom of Safari.</li>
        <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
        <li>Tap <b>Add</b>. The AGC icon appears on your home screen.</li></ol>
      <p class="small muted">Using Chrome on iPhone? Open this page in Safari first.</p>
      <button type="button" class="btn btn-primary" data-act="closeioshelp">Got it</button></div></div>`);
  document.querySelector(".ios-help .btn").focus();
}
function closeIOSHelp(){ document.querySelector(".ios-help")?.remove(); }

if("serviceWorker" in navigator && /^https?:$/.test(location.protocol)){
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(err => logError("App setup failed: "+err.message, "sw")));
}
