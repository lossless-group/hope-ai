// The roster page's markup, styles and script. Data comes embedded; every
// change posts back to the same address and redraws from the answer.
import { page } from "./pages";

const CSS = `
main{max-width:680px;padding-top:12px}
h1{margin-bottom:.1em}
h2{display:flex;align-items:baseline;gap:8px;margin:1.5em 0 .4em;font-size:1.35rem}
h2 .n{font:400 .9rem var(--font-sans);color:var(--color-text-dim)}
.bar{display:flex;gap:8px;margin:18px 0 0}
.bar input{margin:0;flex:1;min-width:0}
.bar button{white-space:nowrap}
.note{color:var(--color-text-soft);font-size:.92rem;margin:.4em 0}
.people{list-style:none;margin:0;padding:0;border:1px solid var(--color-border);border-radius:12px;background:var(--color-bg-card);overflow:hidden}
.people li+li{border-top:1px solid var(--color-border)}
.person{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:11px 14px;background:none;color:inherit;border:0;border-radius:0;text-align:left;font:inherit}
.person:hover{background:var(--color-accent-wash)}
.person .who{min-width:0}
.person .who b{font-weight:600}
.person .sub{display:block;font-size:.85rem;color:var(--color-text-soft);overflow-wrap:anywhere}
.person .tags{display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-end}
.tag{font-size:.76rem;padding:2px 8px;border-radius:999px;border:1px solid var(--color-border-strong);color:var(--color-text-soft);white-space:nowrap}
:is(button,input,select,a):focus-visible{outline:2px solid var(--color-focus);outline-offset:2px}
.person:focus-visible{outline-offset:-2px}
dialog{width:min(480px,calc(100vw - 24px));max-height:calc(100dvh - 24px);padding:20px;border:1px solid var(--color-border-strong);border-radius:16px;background:var(--color-bg-card);color:var(--color-text)}
dialog::backdrop{background:var(--color-scrim)}
dialog h2{margin:0 0 .6em}
dialog label,dialog legend{display:block;font-weight:600;font-size:.9rem}
dialog input,dialog select{margin:3px 0 12px}
select{font:inherit;width:100%;padding:10px 12px;border:1px solid var(--color-border-strong);border-radius:6px;background:var(--color-bg);color:var(--color-text)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}
fieldset{border:0;margin:0 0 12px;padding:0}
.checks{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:4px}
.checks label{display:flex;align-items:center;gap:7px;font-weight:400;font-size:.95rem;min-height:32px}
.checks input{width:18px;height:18px;margin:0;accent-color:var(--color-accent)}
.acts{display:flex;gap:8px;margin-top:6px}
.err{color:var(--color-accent-text);font-weight:600;font-size:.92rem;margin:0 0 10px}
.err:empty{display:none}
details{margin-top:14px}
summary{cursor:pointer;font-weight:600;font-size:.95rem}
details select{margin-top:8px}
.log{list-style:none;padding:0;margin:8px 0 0;font-size:.9rem}
.log li{display:flex;justify-content:space-between;gap:12px;align-items:baseline;padding:8px 0;border-top:1px solid var(--color-border)}
.log .when{color:var(--color-text-dim)}
.link{background:none;border:0;padding:4px 0;color:var(--color-accent-text);font:inherit;text-decoration:underline;white-space:nowrap}
.toast{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:var(--color-text);color:var(--color-bg);padding:10px 18px;border-radius:999px;font-size:.95rem;max-width:calc(100vw - 32px)}
.toast:empty{display:none}
button:disabled{opacity:.55;cursor:default}
`;

const SCRIPT = String.raw`
(function () {
  var D = JSON.parse(document.getElementById('data').textContent), TG = null, open = null, box = document.getElementById('edit'), $ = function (id) { return document.getElementById(id); };
  var ROLE = { participant: 'Participant', staff: 'Staff', coach: 'Staff, coach', exclude: 'Not in the class anymore' };
  var FIELD = { username: 'handle', role: 'role', power_team: 'power group', captains: 'captain roles' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function kind(k) { return D.captainKinds[k] || k.charAt(0).toUpperCase() + k.slice(1).replace(/-/g, ' '); }
  function me() { try { return localStorage.getItem('roster-me') || ''; } catch (e) { return ''; } }
  function nameKey(l) { return Object.keys(l.after || {}).filter(function (k) { return ['display_name', 'given_name', 'called_as', 'sur_name'].indexOf(k) >= 0; })[0]; }
  function day(iso) { return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
  function toast(t) { $('toast').textContent = t; clearTimeout(toast.t); toast.t = setTimeout(function () { $('toast').textContent = ''; }, 4500); }

  function row(p) {
    var sub = [p.handle && '@' + p.handle, p.telegram !== p.shown && 'on Telegram as ' + p.telegram, p.lastSeen ? 'last posted ' + day(p.lastSeen) : 'hasn’t posted yet', TG && TG.left.indexOf(p.id) >= 0 && 'left the Telegram group'].filter(Boolean).join(' · ');
    var tags = (p.role === 'coach' ? ['Coach'] : []).concat(p.captains.map(function (k) { return kind(k) + ' captain'; }));
    return '<li><button class="person" data-id="' + p.id + '"><span class="who"><b>' + esc(p.shown) + '</b><span class="sub">' + esc(sub) + '</span></span><span class="tags">' + tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</span></button></li>';
  }
  function section(title, list, note) {
    if (!list.length) return '';
    return '<h2>' + esc(title) + ' <span class="n">' + list.length + '</span></h2>' + (note ? '<p class="note">' + note + '</p>' : '') + '<ul class="people">' + list.map(row).join('') + '</ul>';
  }
  function draw() {
    var q = $('q').value.trim().toLowerCase();
    var all = D.people.filter(function (p) { return !q || [p.shown, p.telegram, p.givenName, p.calledAs, p.surName, '@' + p.handle, p.team].join(' ').toLowerCase().indexOf(q) >= 0; });
    var is = function (r) { return function (p) { return p.role === r; }; }, parts = all.filter(is('participant'));
    var h = section('To sort', parts.filter(function (p) { return !p.team; }), 'Participants with no power group. If someone here is staff, tap their name and change their role.');
    D.teams.forEach(function (t) { h += section(t, parts.filter(function (p) { return p.team === t; })); });
    h += section('Staff', all.filter(function (p) { return p.role === 'coach' || p.role === 'staff'; }), 'Not counted for Stretches.');
    h += section('Not in the class anymore', all.filter(is('exclude')), 'Not counted, and not on the board.');
    $('list').innerHTML = h || '<p class="note">No one matches “' + esc(q) + '”.</p>';

    var here = D.people.filter(function (p) { return p.role !== 'exclude' && !(TG && TG.left.indexOf(p.id) >= 0); }).length;
    $('count').textContent = TG ? here + ' on the roster. Telegram counts ' + TG.members + ' people in the group' + (here < TG.members ? ', so ' + (TG.members - here) + ' may be missing.' : '.') : here + ' people.';
    var adm = TG ? TG.admins.filter(function (a) { return !D.people.some(function (p) { return (a.handle && p.handle.toLowerCase() === a.handle.toLowerCase()) || p.telegram.toLowerCase() === (a.givenName + ' ' + a.surName).trim().toLowerCase(); }); }) : [];
    $('admins').innerHTML = adm.length ? '<p class="note">Telegram group admins who aren’t on the roster: ' + adm.map(function (a, i) { return '<button class="link" data-admin="' + TG.admins.indexOf(a) + '">Add ' + esc((a.givenName + ' ' + a.surName).trim() || a.handle) + '</button>'; }).join(', ') + '</p>' : '';

    $('log').innerHTML = D.log.length ? D.log.map(function (l) {
      var what = l.action === 'add' ? 'added ' + l.person : l.action === 'merge' ? 'merged ' + l.before.person + ' into ' + l.person : l.action === 'undo' ? 'put back ' + l.person : 'changed ' + l.person + ': ' + Object.keys(l.after || {}).filter(function (k) { return ['display_name', 'given_name', 'called_as', 'sur_name'].indexOf(k) < 0 || k === nameKey(l); }).map(function (k) {
        if (k === nameKey(l)) return 'name saved as ' + l.person;
        var v = function (x) { return k === 'captains' ? (x && x.length ? x.map(kind).join(', ') : 'none') : k === 'role' ? ROLE[x] : x || 'none'; };
        return FIELD[k] + ' from ' + v(l.before[k]) + ' to ' + v(l.after[k]);
      }).join('; ');
      return '<li><span><b>' + esc(l.who) + '</b> ' + esc(what) + ' <span class="when">' + day(l.at) + (l.undone_at ? ' · put back' : '') + '</span></span>' + (!l.undone_at && (l.action === 'edit' || l.action === 'add') ? '<button class="link" data-undo="' + l.id + '">Put back</button>' : '') + '</li>';
    }).join('') : '<li>No changes yet.</li>';
  }

  function whoOptions() {
    var names = D.people.filter(function (p) { return p.role !== 'exclude'; }).map(function (p) { return p.shown; }), m = me();
    if (m && names.indexOf(m) < 0) names.unshift(m);
    return '<option value="">Pick your name</option>' + names.map(function (n) { return '<option' + (n === m ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('');
  }
  function field(id, label, v, more) { return '<div><label for="' + id + '">' + label + '</label><input id="' + id + '" value="' + esc(v) + '" autocomplete="off" ' + (more || '') + '></div>'; }
  function edit(p) {
    open = p;
    var kinds = Object.keys(D.captainKinds); p.captains.forEach(function (k) { if (kinds.indexOf(k) < 0) kinds.push(k); });
    $('fields').innerHTML = '<h2>' + (p.id ? esc(p.shown) : 'Add someone') + '</h2>' +
      (p.id && !p.named ? '<p class="note">These names are our guess from “' + esc(p.shown) + '”. Fix them if they’re wrong, then save.</p>' : '') +
      (!p.id ? '<p class="note">For someone who hasn’t posted in the group yet. With their handle, we’ll recognize them when they do.</p>' : '') +
      '<div class="two">' + field('givenName', 'Given name', p.givenName) + field('surName', 'Surname', p.surName) + field('calledAs', 'Called', p.calledAs, 'placeholder="If different"') + field('handle', 'Telegram handle', p.handle && '@' + p.handle, 'placeholder="@name" autocapitalize="off" spellcheck="false"') + '</div>' +
      '<label for="role">Role</label><select id="role">' + Object.keys(ROLE).map(function (r) { return '<option value="' + r + '"' + (r === p.role ? ' selected' : '') + '>' + ROLE[r] + '</option>'; }).join('') + '</select>' +
      '<div id="teambox">' + field('team', 'Power group', p.team, 'list="teams" placeholder="Pick one, or type a new name"') + '</div><datalist id="teams">' + D.teams.map(function (t) { return '<option value="' + esc(t) + '">'; }).join('') + '</datalist>' +
      '<fieldset><legend>Captain roles</legend><div class="checks">' + kinds.map(function (k) { return '<label><input type="checkbox" name="cap" value="' + esc(k) + '"' + (p.captains.indexOf(k) >= 0 ? ' checked' : '') + '>' + esc(kind(k)) + '</label>'; }).join('') + '</div></fieldset>' +
      '<label for="who">Who’s making this change?</label><select id="who">' + whoOptions() + '</select>';
    $('mergebox').hidden = !p.id; $('mergebox').open = false;
    $('into').innerHTML = '<option value="">Pick the entry to keep</option>' + D.people.filter(function (x) { return x.id !== p.id && (x.id < 0 || p.id < 0); }).map(function (x) { return '<option value="' + x.id + '">' + esc(x.shown) + (x.handle ? ' (@' + esc(x.handle) + ')' : '') + '</option>'; }).join('');
    $('err').textContent = ''; roleChanged(); $('dup').disabled = true;
    if (!box.open) box.showModal();
    box.scrollTop = 0;
  }
  function roleChanged() { $('teambox').hidden = $('role').value !== 'participant'; }

  function send(body, done) {
    var all = document.querySelectorAll('dialog button, .link'); all.forEach(function (b) { b.disabled = true; });
    fetch(location.pathname, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .catch(function () { return { ok: false, j: { message: 'Couldn’t reach the server. Nothing was changed.' } }; })
      .then(function (r) {
        all.forEach(function (b) { b.disabled = false; }); $('dup').disabled = !$('into').value;
        if (r.ok) { D = r.j.data; draw(); }
        done(r.ok, r.j);
      });
  }
  function saveAs() {
    var who = $('who').value;
    if (!who) { $('err').textContent = 'Pick your own name first, so people know who made the change.'; $('who').focus(); return ''; }
    try { localStorage.setItem('roster-me', who); } catch (e) {}
    return who;
  }
  function after(ok, j) { if (ok) { box.close(); toast(j.message); } else $('err').textContent = j.message; }

  $('form').addEventListener('submit', function (e) {
    e.preventDefault(); var who = saveAs(); if (!who) return;
    var person = { captains: [].map.call(document.querySelectorAll('[name=cap]:checked'), function (c) { return c.value; }), role: $('role').value };
    ['givenName', 'calledAs', 'surName', 'handle'].forEach(function (f) { person[f] = $(f).value; });
    if (person.role === 'participant') person.team = $('team').value;
    send({ op: open.id ? 'edit' : 'add', id: open.id, who: who, person: person }, after);
  });
  $('into').addEventListener('change', function () { $('dup').disabled = !this.value; });
  $('dup').addEventListener('click', function () { var who = saveAs(); if (who) send({ op: 'merge', id: open.id, into: Number($('into').value), who: who }, after); });
  $('cancel').addEventListener('click', function () { box.close(); });
  $('fields').addEventListener('change', function (e) { if (e.target.id === 'role') roleChanged(); });
  $('q').addEventListener('input', draw);
  var blank = function (a) { return { id: 0, shown: '', named: true, givenName: a.givenName || '', calledAs: '', surName: a.surName || '', handle: a.handle || '', role: a.role || 'participant', team: '', captains: [] }; };
  $('add').addEventListener('click', function () { edit(blank({})); });
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-id],[data-undo],[data-admin]'); if (!b) return;
    if (b.dataset.id) edit(D.people.filter(function (p) { return String(p.id) === b.dataset.id; })[0]);
    else if (b.dataset.admin) edit(blank(Object.assign({ role: 'staff' }, TG.admins[b.dataset.admin])));
    else { var who = me(); if (!who) { toast('Tap anyone and save a change once, so we know who you are.'); return; } send({ op: 'undo', log: Number(b.dataset.undo), who: who }, function (ok, j) { toast(j.message); }); }
  });
  draw();
  // Handles, the head count and the group's admins come from Telegram, a moment later.
  fetch(location.pathname, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"op":"check"}' }).then(function (r) { return r.json(); }).then(function (j) { TG = j.telegram; if (!box.open) D = j.data; draw(); }).catch(function () {});
})();
`;

export function rosterPage(data: { class: { name: string; slug: string | null } }): string {
  const { name, slug } = data.class;
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  const title = name.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return page(
    `${name} roster`,
    `<h1>${title} roster</h1>
<p class="note">Who’s in the class and what they do. Tap a name to change it. <span id="count"></span></p>
<div id="admins"></div>
<div class="bar"><input id="q" type="search" placeholder="Find someone" aria-label="Find someone"><button id="add">Add someone</button></div>
<div id="list"></div>
<details><summary>Recent changes</summary><ul class="log" id="log"></ul></details>
<p class="note" style="margin-top:32px"><a href="/m/${slug ?? ""}">Back to the board</a></p>
<dialog id="edit" aria-label="Edit person"><form id="form"><div id="fields"></div><p class="err" id="err" role="alert"></p><div class="acts"><button>Save</button><button type="button" class="ghost" id="cancel">Cancel</button></div>
<details id="mergebox"><summary>Same person listed twice?</summary><p class="note">This moves their posts to the entry you pick and removes this one. It can’t be undone.</p><select id="into" aria-label="Entry to keep"></select><p><button type="button" class="ghost" id="dup">Merge into that entry</button></p></details></form></dialog>
<div class="toast" id="toast" role="status"></div>
<script type="application/json" id="data">${json}</script>
<script>${SCRIPT}</script>`,
    CSS,
  );
}
