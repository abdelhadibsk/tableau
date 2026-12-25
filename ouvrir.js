// Page privée. Rien à voir ici : le contenu arrive seulement sur un appareil relié.
const MARQUE = 'eb3a743d5a2dcdef75f71121bf3eebd144459ec5b4a7c3e9f96a89589f5b41c4';
const $ = (i) => document.getElementById(i);
const lire = (k) => { try { return localStorage.getItem('porte-' + k); } catch { return null; } };
const ecrire = (k, v) => { try { if (v === null) localStorage.removeItem('porte-' + k); else localStorage.setItem('porte-' + k, v); } catch { /* stockage refusé */ } };
const hex = (b) => [...new Uint8Array(b)].map((o) => o.toString(16).padStart(2, '0')).join('');
const empreinte = async (t) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
$('encore').insertAdjacentHTML('beforebegin', '<form id="relier" hidden><input id="code" inputmode="numeric" autocomplete="one-time-code" aria-label="Code à six chiffres" placeholder="000 000"><button>Relier</button></form><a id="chrome" href="#" hidden>Ouvrir plutôt dans Chrome</a>');
const ACCUEIL = $('accueil').outerHTML;
// « encore » : le bouton « Réessayer ». « saisir » : la place pour taper un code. « sortir » : la fenêtre d'une application propose Chrome.
function dire(titre, texte, encore, saisir, sortir = saisir) {
  if (!$('accueil')) document.body.innerHTML = ACCUEIL;
  $('accueil').className = encore === undefined ? 'attente' : ''; $('titre').textContent = titre; $('texte').textContent = texte; $('encore').hidden = !encore;
  $('relier').hidden = !saisir; $('chrome').hidden = !sortir || !/; wv\)/.test(navigator.userAgent);
}

// Un appareil retiré perd sa clé et tout ce qu'il gardait.
function oublier() {
  for (const k of ['cle', 'appli']) ecrire(k, null);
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

// Relier : l'appareil fabrique sa clé, et le code à usage unique la fait accepter : un lien, ou six chiffres tapés ici. La clé ne sert qu'à parler à la base.
// Le widget ouvre cette page dans une fenêtre à lui, qui ne partage rien avec le navigateur : son lien dit seulement où est la base.
let duWidget = false;
const bonneBase = async (b) => /^[a-z]{20}$/.test(b ?? '') && await empreinte(b) === MARQUE;
const appareil = () => { const u = navigator.userAgent, m = (l) => l.find(([, re]) => re.test(u))?.[0]; return (duWidget ? 'Page du widget, ' : '') + [m([['Téléphone Android', /Android.*Mobile/], ['Tablette Android', /Android/], ['iPhone', /iPhone/], ['iPad', /iPad/], ['Ordinateur Windows', /Windows/], ['Mac', /Macintosh/], ['Ordinateur Linux', /Linux|CrOS/]]) ?? 'Appareil', m([['Edge', /Edg/], ['Samsung Internet', /SamsungBrowser/], ['Firefox', /Firefox|FxiOS/], ['Chrome', /Chrome|CriOS/], ['Safari', /Safari/]])].filter(Boolean).join(', '); };
async function relier(code, base) {
  // Le lien dit où est la base ; il n'est suivi que si c'est la bonne.
  if (!/^(\d{6}|[0-9a-f]{64})$/.test(code) || !await bonneBase(base)) throw { code: 'code' };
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
    else if (await bonneBase(base)) { duWidget = true; ecrire('base', base); }
    const { tete, corps, script } = (await appli()).page;
    if (moi !== essai) return; // une autre demande est arrivée entre-temps
    document.head.insertAdjacentHTML('beforeend', tete); document.body.innerHTML = corps; document.title = 'Veille';
    window.veille = { appel: demander, demande: reste, installable };
    await import(URL.createObjectURL(new Blob([script], { type: 'text/javascript' })));
  } catch (e) {
    if (moi !== essai) return;
    delete window.veille; const perdu = e?.code === 'reseau' || e?.code === 'base' || e?.code === 'attendre' || e?.code === 'autre';
    const sue = await bonneBase(base) ? base : lire('base'), connue = !!sue, ou = 'Ouvre ta page dans Claude ou dans Chrome, onglet Santé, et touche «\u00a0Relier\u00a0». Puis tape ici les six chiffres.';
    if (moi !== essai) return;
    if (e?.code === 'code' && code.length === 6) dire('Ce code ne marche pas', 'Il marche une seule fois, pendant dix minutes. Vérifie les chiffres, ou demandes-en un autre.', false, true);
    else if (e?.code === 'code') dire('Ce lien n\'est plus valable', connue ? ou : 'Il marche une seule fois, pendant dix minutes. Demandes-en un nouveau, puis ouvre-le sur cet appareil.', false, connue);
    else if (e?.code === 'retire') dire(connue ? 'À relier, une seule fois' : 'Page privée', connue ? ou : 'Cet appareil n\'est pas relié. Pour le relier : ta page dans Claude, onglet Santé.', false, connue);
    else if (e?.code === 'stockage') dire('Page privée', duWidget ? 'Cette fenêtre ne garde rien en mémoire, elle ne peut pas être reliée. Ouvre plutôt ta page dans ton navigateur.' : 'Ce navigateur refuse de garder la clé. Sors de la navigation privée, puis recommence.', false, false, true);
    else if (perdu) dire('Pas de réponse', e.code === 'reseau' ? 'Vérifie ta connexion internet.' : e.code === 'attendre' ? 'Réessaie dans une minute.' : 'La base ne répond pas pour le moment.', true);
    else { ecrire('appli', null); console.error(e); dire('La page ne s\'est pas ouverte', 'Réessaie : une copie neuve sera chargée.', true); }
    $('encore').onclick = () => ouvrir({ code: perdu ? code : null, base, reste });
    // Six chiffres suffisent, sans toucher le bouton. Un lien entier collé ici marche aussi.
    const saisi = () => $('code').value.match(/c=([0-9a-f]{64})/)?.[1] ?? $('code').value.replace(/\D/g, ''), envoyer = () => { const c = saisi(); if (!/^(\d{6}|[0-9a-f]{64})$/.test(c)) return false; $('code').value = ''; ouvrir({ code: c, base: sue, reste }); return true; };
    $('code').oninput = envoyer; $('relier').onsubmit = (x) => { x.preventDefault(); if (!envoyer()) { $('texte').textContent = 'Il faut les six chiffres affichés dans l\'onglet Santé de ta page.'; $('code').focus(); } };
    // Dans la fenêtre d'une application, Chrome se demande par une adresse spéciale. L'application peut la refuser : la page reste alors en place et le dit.
    $('chrome').onclick = (x) => { x.preventDefault(); const f = document.createElement('iframe'); f.hidden = true; f.src = `intent://${location.host}${location.pathname}#${new URLSearchParams(reste)}#Intent;scheme=https;package=com.android.chrome;end`; document.body.append(f); setTimeout(() => { if (!document.hidden && $('texte')) $('texte').textContent = 'Chrome ne s\'est pas ouvert. Tape plutôt les six chiffres : ta page dans Claude ou dans Chrome, onglet Santé, «\u00a0Relier\u00a0».'; }, 2000); };
  }
}
ouvrir(demande());
navigator.serviceWorker?.register('sw.js').catch(() => { /* sans lui, la page marche quand même avec du réseau */ });
