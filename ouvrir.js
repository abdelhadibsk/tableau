// Page privée. Rien à voir ici : le contenu arrive seulement sur un appareil relié.
const MARQUE = 'eb3a743d5a2dcdef75f71121bf3eebd144459ec5b4a7c3e9f96a89589f5b41c4', CLE = /^[0-9a-f]{64}$/, CODE = /^(\d{6}|[0-9a-f]{64})$/;
const $ = (i) => document.getElementById(i);
const lire = (k) => { try { return localStorage.getItem('porte-' + k); } catch { return null; } };
const ecrire = (k, v) => { try { if (v === null) localStorage.removeItem('porte-' + k); else localStorage.setItem('porte-' + k, v); } catch { /* stockage refusé */ } };
const hex = (b) => [...new Uint8Array(b)].map((o) => o.toString(16).padStart(2, '0')).join('');
const empreinte = async (t) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
$('encore').insertAdjacentHTML('beforebegin', '<form id="relier" hidden><input id="code" inputmode="numeric" autocomplete="one-time-code" aria-label="Code à six chiffres" placeholder="000 000"><button>Relier</button></form>');
const ACCUEIL = $('accueil').outerHTML;
// « encore » : le bouton « Réessayer ». « saisir » : la place pour taper un code.
function dire(titre, texte, encore, saisir) {
  if (!$('accueil')) document.body.innerHTML = ACCUEIL;
  $('accueil').className = encore === undefined ? 'attente' : ''; $('titre').textContent = titre; $('texte').textContent = texte; $('encore').hidden = !encore; $('relier').hidden = !saisir;
}

// Le widget ouvre cette page dans une fenêtre privée, qui oublie tout en se fermant. C'est donc lui qui garde la clé, et son lien l'apporte.
// Elle reste ici le temps de la fenêtre, pour un rechargement. Un navigateur déjà relié garde la sienne et ne s'en sert pas.
let widget = null; try { widget = JSON.parse(sessionStorage.getItem('porte-widget')); } catch { /* stockage refusé */ }
const duWidget = () => !lire('cle') && !!widget;

// Un appareil retiré perd sa clé et tout ce qu'il gardait.
function oublier() {
  for (const k of ['cle', 'appli']) ecrire(k, null);
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('veille-')) localStorage.removeItem(k); } catch { /* stockage refusé */ }
}
async function demander(f, a = [], plus = {}) {
  const sienne = lire('cle'), cle = sienne ?? widget?.cle, base = (sienne && lire('base')) || widget?.base; if (!cle || !base) throw { code: 'retire' };
  let r; try { r = await fetch(`https://${base}.supabase.co/functions/v1/porte`, { method: 'POST', body: JSON.stringify({ cle, f, a }), cache: 'no-store', credentials: 'omit', ...plus }); } catch { throw { code: 'reseau' }; }
  const d = await r.json().catch(() => null);
  if (r.ok && d) return d.r;
  if (d?.erreur === 'appareil') { oublier(); if (sienne && widget) return demander(f, a, plus); if (window.veille) location.reload(); throw { code: 'retire' }; }
  throw { code: { 403: 'code', 429: 'attendre', 503: 'base' }[r.status] ?? 'autre', message: `réponse ${r.status}` };
}

// Relier : l'appareil fabrique sa clé, et le code à usage unique la fait accepter : un lien, ou six chiffres tapés ici. La clé ne sert qu'à parler à la base.
const bonneBase = async (b) => /^[a-z]{20}$/.test(b ?? '') && await empreinte(b) === MARQUE;
const nomAppareil = () => { const u = navigator.userAgent, m = (l) => l.find(([, re]) => re.test(u))?.[0], quoi = m([['Téléphone Android', /Android.*Mobile/], ['Tablette Android', /Android/], ['iPhone', /iPhone/], ['iPad', /iPad/], ['Ordinateur Windows', /Windows/], ['Mac', /Macintosh/], ['Ordinateur Linux', /Linux|CrOS/]]) ?? 'Appareil'; return duWidget() ? `Widget, ${quoi}` : // la base reconnaît un widget à ce nom
   [quoi, m([['Edge', /Edg/], ['Samsung Internet', /SamsungBrowser/], ['Firefox', /Firefox|FxiOS/], ['Chrome', /Chrome|CriOS/], ['Safari', /Safari/]])].filter(Boolean).join(', '); };
async function relier(code, base) {
  // Le lien dit où est la base ; il n'est suivi que si c'est la bonne.
  if (!CODE.test(code) || !await bonneBase(base)) throw { code: 'code' };
  if (code.length > 6) widget = null; // un lien relie ce navigateur, pas le widget
  if ((lire('cle') || widget) && await demander('ok').catch((e) => { if (e.code !== 'retire') throw e; })) return;
  if (!widget) { ecrire('base', base); ecrire('cle', hex(crypto.getRandomValues(new Uint8Array(32)))); if (!lire('cle')) throw { code: 'stockage' }; }
  try { await demander('relier', [code, nomAppareil()]); } catch (e) { oublier(); throw e; }
}

// La page est gardée sur l'appareil : elle s'ouvre tout de suite, même sans réseau, et se met à jour quand une version plus récente existe.
// Rien n'est gardé (première fois, ou fenêtre du widget) : ses premières lectures arrivent avec elle.
let avance = new Map();
const appel = (f, a = []) => { const k = JSON.stringify([f, a]), r = avance.get(k); return avance.delete(k) ? Promise.resolve(r) : demander(f, a); };
async function appli() {
  let garde = null; try { garde = JSON.parse(lire('appli')); } catch { /* copie abîmée */ }
  const bonne = typeof garde?.page?.script === 'string';
  const fraiche = demander('appli', [bonne ? garde.v : '']).then((r) => {
    if (duWidget()) retrouver(r.garde);
    avance = new Map((r.avance ?? []).map(([d, x]) => [JSON.stringify(d), x]));
    if (!r.page) return garde;
    ecrire('appli', JSON.stringify({ v: r.v, page: r.page })); if (bonne) window.veille?.nouvelle?.(); return r;
  });
  if (!bonne) return fraiche;
  return Promise.race([fraiche.catch((e) => { if (e.code === 'retire') throw e; return garde; }), new Promise((f) => setTimeout(() => f(garde), 700))]);
}

// Les filtres et la dernière visite : la base les retient à la place de la fenêtre du widget.
const RETENUS = ['filtres', 'visite']; let aGarder = {}, attente = 0;
function retrouver(garde) { for (const k of RETENUS) if (garde?.[k]) { aGarder[k] ??= garde[k]; try { if (localStorage.getItem('veille-' + k) === null) localStorage.setItem('veille-' + k, JSON.stringify(garde[k])); } catch { /* stockage refusé */ } } }
const envoyer = () => { if (!attente) return; clearTimeout(attente); attente = 0; demander('garder', [aGarder], { keepalive: true }).catch(() => {}); };
function garder(k, v) { if (!RETENUS.includes(k) || !duWidget()) return; aGarder = { ...aGarder, [k]: v }; clearTimeout(attente); attente = setTimeout(envoyer, 1500); }
document.addEventListener('visibilitychange', () => { if (document.hidden) envoyer(); });

// Après le « # » : « c » et « b » relient l'appareil, « w » est la clé du widget, le reste est pour la page.
function demande() {
  const { c: code, b: base, w: cle, ...reste } = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  return { code, base, cle, reste };
}
let installable = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installable = e; if (window.veille) { window.veille.installable = e; window.veille.surInstaller?.(e); } });
addEventListener('hashchange', () => { if (!location.hash) return; const d = demande(); if (window.veille?.ouvrir) window.veille.ouvrir(d.reste); else ouvrir(d); });

let essai = 0;
async function ouvrir({ code, base, cle, reste }) {
  const moi = ++essai; dire('Ouverture…', '');
  try {
    if (CLE.test(cle ?? '') && await bonneBase(base)) { widget = { cle, base }; try { sessionStorage.setItem('porte-widget', JSON.stringify(widget)); } catch { /* stockage refusé */ } }
    if (code) await relier(code, base);
    const { tete, corps, script } = (await appli()).page;
    if (moi !== essai) return; // une autre demande est arrivée entre-temps
    document.head.insertAdjacentHTML('beforeend', tete); document.body.innerHTML = corps; document.title = 'Veille';
    window.veille = { appel, demande: reste, installable, widget: duWidget(), garder };
    await import(URL.createObjectURL(new Blob([script], { type: 'text/javascript' })));
  } catch (e) {
    if (moi !== essai) return;
    delete window.veille; const perdu = e?.code === 'reseau' || e?.code === 'base' || e?.code === 'attendre' || e?.code === 'autre';
    const bonne = await bonneBase(base), sue = bonne ? base : widget?.base ?? lire('base'), vieux = bonne && !code && !widget; // vieux : un widget d'avant la V2.7.1, dont le lien n'apporte pas de clé
    const ou = 'Ouvre ta page dans Claude, onglet Santé, et touche «\u00a0Relier\u00a0». Puis tape ici les six chiffres.';
    if (moi !== essai) return;
    if (e?.code === 'code' && code.length === 6) dire('Ce code ne marche pas', 'Il marche une seule fois, pendant dix minutes. Vérifie les chiffres, ou demandes-en un autre.', false, true);
    else if (e?.code === 'code') dire('Ce lien n\'est plus valable', sue ? ou : 'Il marche une seule fois, pendant dix minutes. Demandes-en un nouveau, puis ouvre-le sur cet appareil.', false, !!sue);
    else if (e?.code === 'retire' && widget) dire('Relier le widget', `Une seule fois : ensuite, le widget s'en souvient. ${ou}`, false, true);
    else if (e?.code === 'retire' && vieux) dire('Widget à mettre à jour', 'Touche ↻ dans le widget, attends quelques secondes, puis recommence.', false, false);
    else if (e?.code === 'retire') dire(sue ? 'À relier, une seule fois' : 'Page privée', sue ? ou : 'Cet appareil n\'est pas relié. Pour le relier : ta page dans Claude, onglet Santé.', false, !!sue);
    else if (e?.code === 'stockage') dire('Page privée', 'Ce navigateur refuse de garder la clé. Sors de la navigation privée, puis recommence.', false, false);
    else if (perdu) dire('Pas de réponse', e.code === 'reseau' ? 'Vérifie ta connexion internet.' : e.code === 'attendre' ? 'Réessaie dans une minute.' : 'La base ne répond pas pour le moment.', true);
    else { ecrire('appli', null); console.error(e); dire('La page ne s\'est pas ouverte', 'Réessaie : une copie neuve sera chargée.', true); }
    $('encore').onclick = () => ouvrir({ code: perdu ? code : null, base, reste });
    // Six chiffres suffisent, sans toucher le bouton. Un lien entier collé ici marche aussi.
    const saisi = () => $('code').value.match(/c=([0-9a-f]{64})/)?.[1] ?? $('code').value.replace(/\D/g, ''), valider = () => { const c = saisi(); if (!CODE.test(c)) return false; $('code').value = ''; ouvrir({ code: c, base: sue, reste }); return true; };
    $('code').oninput = valider; $('relier').onsubmit = (x) => { x.preventDefault(); if (!valider()) { $('texte').textContent = 'Il faut les six chiffres affichés dans l\'onglet Santé de ta page.'; $('code').focus(); } };
  }
}
const premiere = demande(); ouvrir(premiere);
if (!premiere.cle && !widget) navigator.serviceWorker?.register('sw.js').catch(() => { /* sans lui, la page marche quand même avec du réseau */ });
