// Page privée. Rien à voir ici : le contenu arrive seulement sur un appareil relié.
const MARQUE = 'eb3a743d5a2dcdef75f71121bf3eebd144459ec5b4a7c3e9f96a89589f5b41c4';
const $ = (i) => document.getElementById(i);
const lire = (k) => { try { return localStorage.getItem('porte-' + k); } catch { return null; } };
const ecrire = (k, v) => { try { if (v === null) localStorage.removeItem('porte-' + k); else localStorage.setItem('porte-' + k, v); } catch { /* stockage refusé */ } };
const hex = (b) => [...new Uint8Array(b)].map((o) => o.toString(16).padStart(2, '0')).join('');
const empreinte = async (t) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
const ACCUEIL = $('accueil').outerHTML;
function dire(titre, texte, encore) {
  if (!$('accueil')) document.body.innerHTML = ACCUEIL;
  $('accueil').className = encore === undefined ? 'attente' : ''; $('titre').textContent = titre; $('texte').textContent = texte; $('encore').hidden = !encore;
}

// Un appareil retiré perd sa clé et tout ce qu'il gardait.
function oublier() {
  for (const k of ['cle', 'base', 'appli']) ecrire(k, null);
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('veille-')) localStorage.removeItem(k); } catch { /* stockage refusé */ }
}
async function demander(f, a = []) {
  const cle = lire('cle'), base = lire('base'); if (!cle || !base) throw { code: 'retire' };
  let r; try { r = await fetch(`https://${base}.supabase.co/functions/v1/porte`, { method: 'POST', body: JSON.stringify({ cle, f, a }), cache: 'no-store', credentials: 'omit' }); } catch { throw { code: 'reseau' }; }
  const d = await r.json().catch(() => null);
  if (r.ok && d) return d.r;
  if (d?.erreur === 'appareil') { oublier(); if (window.veille) location.reload(); throw { code: 'retire' }; }
  throw { code: { 403: 'code', 429: 'attendre', 503: 'base' }[r.status] ?? 'autre', message: `réponse ${r.status}` };
}

// Relier : l'appareil fabrique sa clé, et le code à usage unique la fait accepter. La clé ne sert qu'à parler à la base.
const appareil = () => { const u = navigator.userAgent, m = (l) => l.find(([, re]) => re.test(u))?.[0]; return [m([['Téléphone Android', /Android.*Mobile/], ['Tablette Android', /Android/], ['iPhone', /iPhone/], ['iPad', /iPad/], ['Ordinateur Windows', /Windows/], ['Mac', /Macintosh/], ['Ordinateur Linux', /Linux|CrOS/]]) ?? 'Appareil', m([['Edge', /Edg/], ['Samsung Internet', /SamsungBrowser/], ['Firefox', /Firefox|FxiOS/], ['Chrome', /Chrome|CriOS/], ['Safari', /Safari/]])].filter(Boolean).join(', '); };
async function relier(code, base) {
  // Le lien dit où est la base ; il n'est suivi que si c'est la bonne.
  if (!/^[0-9a-f]{64}$/.test(code) || !/^[a-z]{20}$/.test(base ?? '') || await empreinte(base) !== MARQUE) throw { code: 'code' };
  if (lire('cle') && await demander('ok').catch((e) => { if (e.code !== 'retire') throw e; })) return;
  ecrire('base', base); ecrire('cle', hex(crypto.getRandomValues(new Uint8Array(32))));
  if (!lire('cle')) throw { code: 'stockage' };
  try { await demander('relier', [code, appareil()]); } catch (e) { oublier(); throw e; }
}

// La page est gardée sur l'appareil : elle s'ouvre tout de suite, même sans réseau, et se met à jour quand une version plus récente existe.
async function appli() {
  let garde = null; try { garde = JSON.parse(lire('appli')); } catch { /* copie abîmée */ }
  const bonne = typeof garde?.page?.script === 'string';
  const fraiche = demander('appli', [bonne ? garde.v : '']).then((r) => {
    if (!r.page) return garde;
    ecrire('appli', JSON.stringify(r)); if (bonne) window.veille?.nouvelle?.(); return r;
  });
  if (!bonne) return fraiche;
  return Promise.race([fraiche.catch((e) => { if (e.code === 'retire') throw e; return garde; }), new Promise((f) => setTimeout(() => f(garde), 700))]);
}

// Après le « # » : « c » et « b » relient l'appareil, le reste est pour la page.
function demande() {
  const { c: code, b: base, ...reste } = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  return { code, base, reste };
}
let installable = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installable = e; if (window.veille) { window.veille.installable = e; window.veille.surInstaller?.(e); } });
addEventListener('hashchange', () => { if (!location.hash) return; const d = demande(); if (window.veille?.ouvrir) window.veille.ouvrir(d.reste); else ouvrir(d); });

let essai = 0;
async function ouvrir({ code, base, reste }) {
  const moi = ++essai; dire('Ouverture…', '');
  try {
    if (code) await relier(code, base);
    const { tete, corps, script } = (await appli()).page;
    if (moi !== essai) return; // une autre demande est arrivée entre-temps
    document.head.insertAdjacentHTML('beforeend', tete); document.body.innerHTML = corps; document.title = 'Veille';
    window.veille = { appel: demander, demande: reste, installable };
    await import(URL.createObjectURL(new Blob([script], { type: 'text/javascript' })));
  } catch (e) {
    if (moi !== essai) return;
    delete window.veille; const perdu = e?.code === 'reseau' || e?.code === 'base' || e?.code === 'attendre' || e?.code === 'autre';
    if (e?.code === 'code') dire('Ce lien n\'est plus valable', 'Il marche une seule fois, pendant dix minutes. Demandes-en un nouveau, puis ouvre-le sur cet appareil.', false);
    else if (e?.code === 'retire') dire('Page privée', 'Cet appareil n\'est pas relié. Pour le relier : ta page dans Claude, onglet Santé.', false);
    else if (e?.code === 'stockage') dire('Page privée', 'Ce navigateur refuse de garder la clé. Sors de la navigation privée, puis recommence.', false);
    else if (perdu) dire('Pas de réponse', e.code === 'reseau' ? 'Vérifie ta connexion internet.' : e.code === 'attendre' ? 'Réessaie dans une minute.' : 'La base ne répond pas pour le moment.', true);
    else { ecrire('appli', null); console.error(e); dire('La page ne s\'est pas ouverte', 'Réessaie : une copie neuve sera chargée.', true); }
    $('encore').onclick = () => ouvrir({ code: perdu ? code : null, base, reste });
  }
}
ouvrir(demande());
navigator.serviceWorker?.register('sw.js').catch(() => { /* sans lui, la page marche quand même avec du réseau */ });
