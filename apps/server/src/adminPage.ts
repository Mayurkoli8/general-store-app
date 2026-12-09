/**
 * Provider admin website, served at GET /admin. Self-contained (no build step, no external assets).
 * All client-supplied text is escaped before it touches the DOM.
 */
export const ADMIN_PAGE = /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Client Management · Admin</title>
<style>
  :root { --bg:#F7F5F1; --card:#fff; --text:#1C1917; --muted:#78716C; --line:#E7E5E4; --brand:#B45309; --brand-d:#92400E;
          --ok:#15803D; --ok-s:#DCFCE7; --bad:#B91C1C; --bad-s:#FEE2E2; --warn:#A16207; --warn-s:#FEF9C3; }
  * { box-sizing: border-box; }
  body { margin:0; font: 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--text); }
  header { display:flex; align-items:center; justify-content:space-between; padding: 14px 28px; background: var(--card); border-bottom:1px solid var(--line); }
  header h1 { font-size: 17px; margin:0; letter-spacing:.2px; }
  header h1 span { color: var(--brand); }
  main { max-width: 1180px; margin: 0 auto; padding: 24px 28px 60px; }
  .row { display:flex; gap: 12px; align-items:center; flex-wrap: wrap; }
  .spacer { flex:1; }
  .stats { display:grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 12px; margin-bottom: 20px; }
  .stat { background: var(--card); border:1px solid var(--line); border-radius: 10px; padding: 14px 16px; }
  .stat b { display:block; font-size: 26px; font-variant-numeric: tabular-nums; }
  .stat small { color: var(--muted); }
  .card { background: var(--card); border:1px solid var(--line); border-radius: 10px; }
  table { width:100%; border-collapse: collapse; }
  th, td { text-align:left; padding: 11px 14px; border-bottom:1px solid var(--line); vertical-align: middle; }
  th { font-size: 12px; text-transform: uppercase; letter-spacing: .5px; color: var(--muted); font-weight: 600; background:#FAFAF9; }
  td.num, th.num { text-align:right; font-variant-numeric: tabular-nums; }
  tr:last-child td { border-bottom: none; }
  tbody tr:hover { background:#FFFBF5; }
  .muted { color: var(--muted); font-size: 13px; }
  .code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 13px; background:#F5F5F4; padding: 2px 6px; border-radius: 5px; }
  .badge { display:inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 700; }
  .b-ok { background: var(--ok-s); color: var(--ok); } .b-bad { background: var(--bad-s); color: var(--bad); } .b-warn { background: var(--warn-s); color: var(--warn); }
  button, .btn { font: inherit; border:1px solid var(--line); background: var(--card); color: var(--text); padding: 7px 12px; border-radius: 8px; cursor:pointer; }
  button:hover { border-color: #D6D3D1; background:#FAFAF9; }
  button.primary { background: var(--brand); border-color: var(--brand); color:#fff; font-weight:600; }
  button.primary:hover { background: var(--brand-d); }
  button.danger { color: var(--bad); border-color: #FCA5A5; }
  button.danger.solid { background: var(--bad); color:#fff; border-color: var(--bad); }
  button:disabled { opacity:.5; cursor:not-allowed; }
  input, select, textarea { font: inherit; width:100%; padding: 9px 11px; border:1px solid #D6D3D1; border-radius: 8px; background:#fff; }
  input:focus, select:focus, textarea:focus { outline: 2px solid #FCD34D; border-color: var(--brand); }
  label { display:block; font-size: 13px; color: var(--muted); margin: 10px 0 4px; }
  .grid2 { display:grid; grid-template-columns: 1fr 1fr; gap: 0 14px; }
  .login { max-width: 360px; margin: 12vh auto; padding: 28px; }
  .login h2 { margin: 0 0 6px; }
  .err { color: var(--bad); font-size: 14px; min-height: 20px; margin-top: 8px; }
  dialog { border:none; border-radius: 12px; padding: 0; width: min(640px, 94vw); box-shadow: 0 20px 60px rgba(0,0,0,.25); }
  dialog::backdrop { background: rgba(28,25,23,.45); }
  .dlg-h { padding: 16px 20px; border-bottom: 1px solid var(--line); display:flex; align-items:center; }
  .dlg-h h3 { margin:0; font-size: 17px; }
  .dlg-b { padding: 4px 20px 18px; max-height: 70vh; overflow:auto; }
  .dlg-f { padding: 12px 20px; border-top: 1px solid var(--line); display:flex; gap: 8px; justify-content:flex-end; }
  .search { max-width: 280px; }
  .empty { padding: 40px; text-align:center; color: var(--muted); }
  .section-t { margin: 18px 0 6px; font-size: 13px; text-transform: uppercase; letter-spacing:.5px; color: var(--muted); }
  .toast { position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); background:#1C1917; color:#fff; padding: 10px 16px; border-radius: 8px; display:none; }
  @media (max-width: 760px) { .stats { grid-template-columns: repeat(2, minmax(0,1fr)); } .hide-sm { display:none; } main { padding: 16px; } }
</style>
</head>
<body>
<div id="app"></div>
<div class="toast" id="toast"></div>
<script>
(() => {
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const app = $('#app');
  let token = sessionStorage.getItem('adminToken');
  let clients = [];
  let filter = '';

  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => (t.style.display = 'none'), 2600); }
  const fmtDate = (s) => (s ? new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  function ago(s) {
    if (!s) return 'never';
    const m = Math.round((Date.now() - new Date(s).getTime()) / 60000);
    if (m < 60) return m + ' min ago'; if (m < 1440) return Math.round(m / 60) + ' h ago'; return Math.round(m / 1440) + ' days ago';
  }
  function overdue(c) { return c.paid_until && new Date(c.paid_until + 'T23:59:59') < new Date(); }

  async function api(path, opts = {}) {
    const res = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) } });
    if (res.status === 401 && path !== '/admin/api/login') { logout(); throw new Error('Session expired. Please log in again.'); }
    const body = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
    if (!res.ok) throw new Error((body && body.error) || 'Request failed (' + res.status + ')');
    return body;
  }
  function logout() { token = null; sessionStorage.removeItem('adminToken'); renderLogin(); }

  function renderLogin() {
    app.innerHTML = \`
      <div class="card login">
        <h2>Admin login</h2>
        <div class="muted">Client management for the business app</div>
        <form id="lf">
          <label>Username</label><input id="u" autocomplete="username" required>
          <label>Password</label><input id="p" type="password" autocomplete="current-password" required>
          <div class="err" id="le"></div>
          <button class="primary" style="width:100%;margin-top:6px">Log in</button>
        </form>
      </div>\`;
    $('#lf').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await api('/admin/api/login', { method: 'POST', body: JSON.stringify({ username: $('#u').value, password: $('#p').value }) });
        token = r.token; sessionStorage.setItem('adminToken', token); renderMain();
      } catch (err) { $('#le').textContent = err.message; }
    };
    $('#u').focus();
  }

  async function renderMain() {
    app.innerHTML = \`
      <header><h1>Client <span>Management</span></h1><div class="row"><span id="appv" class="muted"></span><button id="new" class="primary">+ New client</button><button id="out">Log out</button></div></header>
      <main>
        <div class="stats" id="stats"></div>
        <div class="row" style="margin-bottom:12px"><input class="search" id="q" placeholder="Search name, code, phone"><div class="spacer"></div><button id="ref">Refresh</button></div>
        <div class="card" id="list"></div>
      </main>\`;
    $('#out').onclick = logout;
    $('#new').onclick = openNew;
    $('#ref').onclick = load;
    $('#q').oninput = (e) => { filter = e.target.value.toLowerCase(); drawList(); };
    fetch('/app/latest.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((info) => {
      if (!info) return;
      const link = location.origin + info.url;
      const web = location.origin + '/web/';
      $('#appv').innerHTML = 'Android v' + esc(info.versionName) + ': <a href="' + esc(link) + '">APK</a> · <a href="#" id="cpl">Copy link</a> &nbsp;|&nbsp; iPhone: <a href="' + esc(web) + '" target="_blank">web app</a> · <a href="#" id="cpw">Copy link</a>';
      $('#cpl').onclick = (e) => { e.preventDefault(); navigator.clipboard.writeText(link).then(() => toast('Android download link copied. Send it to your client.')); };
      $('#cpw').onclick = (e) => { e.preventDefault(); navigator.clipboard.writeText(web).then(() => toast('iPhone link copied. Client opens it in Safari → Share → Add to Home Screen.')); };
    }).catch(() => {});
    await load();
  }

  async function load() {
    try { clients = await api('/admin/api/businesses'); drawStats(); drawList(); } catch (e) { toast(e.message); }
  }

  function drawStats() {
    const locked = clients.filter((c) => c.status === 'LOCKED').length;
    const users = clients.reduce((a, c) => a + c.users_active, 0);
    const due = clients.filter((c) => c.status !== 'LOCKED' && overdue(c)).length;
    $('#stats').innerHTML = [
      ['Clients', clients.length], ['Locked', locked], ['Payment overdue', due], ['Active employee accounts', users],
    ].map(([l, v]) => '<div class="stat"><b>' + v + '</b><small>' + l + '</small></div>').join('');
  }

  function drawList() {
    const rows = clients.filter((c) => !filter || [c.name, c.business_code, c.owner_phone, c.owner_name, c.city].join(' ').toLowerCase().includes(filter));
    if (!rows.length) { $('#list').innerHTML = '<div class="empty">' + (clients.length ? 'No match' : 'No clients yet. Create your first client.') + '</div>'; return; }
    $('#list').innerHTML = \`<table><thead><tr>
        <th>Client</th><th class="hide-sm">Owner login</th><th class="num">Employees</th><th class="num hide-sm">Phones</th>
        <th class="hide-sm">Last active</th><th>Paid until</th><th>Status</th><th></th></tr></thead><tbody>\` +
      rows.map((c) => \`<tr>
        <td><b>\${esc(c.name)}</b><div class="muted"><span class="code">\${esc(c.business_code)}</span> \${esc(c.city || '')}</div></td>
        <td class="hide-sm">\${esc(c.owner_name)}<div class="muted">\${esc(c.owner_phone)}</div></td>
        <td class="num"><b>\${c.users_active}</b>\${c.max_users ? ' / ' + c.max_users : ''}<div class="muted">\${c.users_total - c.users_active ? (c.users_total - c.users_active) + ' inactive' : ''}</div></td>
        <td class="num hide-sm">\${c.devices}</td>
        <td class="hide-sm">\${ago(c.last_seen_at)}</td>
        <td>\${fmtDate(c.paid_until)} \${overdue(c) ? '<span class="badge b-warn">overdue</span>' : ''}</td>
        <td>\${c.status === 'LOCKED' ? '<span class="badge b-bad">Locked</span>' : '<span class="badge b-ok">Active</span>'}</td>
        <td style="text-align:right;white-space:nowrap">
          <button data-act="view" data-id="\${c.id}">Manage</button>
          \${c.status === 'LOCKED' ? '<button data-act="unlock" data-id="' + c.id + '">Unlock</button>' : '<button class="danger" data-act="lock" data-id="' + c.id + '">Lock</button>'}
        </td></tr>\`).join('') + '</tbody></table>';
    $('#list').querySelectorAll('button[data-act]').forEach((b) => (b.onclick = () => action(b.dataset.act, clients.find((c) => c.id === b.dataset.id))));
  }

  function dialog(title, body, buttons) {
    const d = document.createElement('dialog');
    d.innerHTML = '<div class="dlg-h"><h3>' + esc(title) + '</h3></div><div class="dlg-b">' + body + '</div><div class="dlg-f"></div>';
    const f = $('.dlg-f', d);
    for (const [label, cls, fn] of buttons) {
      const b = document.createElement('button'); b.textContent = label; if (cls) b.className = cls;
      b.onclick = async () => { if (!fn) return d.close(); b.disabled = true; try { if ((await fn(d)) !== false) d.close(); } catch (e) { toast(e.message); } finally { b.disabled = false; } };
      f.appendChild(b);
    }
    d.addEventListener('close', () => d.remove());
    document.body.appendChild(d); d.showModal();
    return d;
  }

  async function action(act, c) {
    if (act === 'view') return openManage(c);
    if (act === 'unlock') { await api('/admin/api/businesses/' + c.id, { method: 'PATCH', body: JSON.stringify({ status: 'ACTIVE' }) }); toast(c.name + ' unlocked'); return load(); }
    if (act === 'lock') {
      dialog('Lock ' + c.name + '?', '<p>All of this client\\'s phones stop working on their next contact with the server (and within 7 days even if kept offline). Their data is kept. You can unlock any time.</p><label>Reason shown to the client</label><input id="lr" value="Payment pending">', [
        ['Cancel'], ['Lock access', 'danger solid', async (d) => { await api('/admin/api/businesses/' + c.id, { method: 'PATCH', body: JSON.stringify({ status: 'LOCKED', lockReason: $('#lr', d).value }) }); toast(c.name + ' locked'); load(); }],
      ]);
    }
  }

  function openNew() {
    const pw = Math.random().toString(36).slice(2, 6) + Math.random().toString(36).slice(2, 6);
    dialog('New client', \`
      <div class="grid2">
        <div><label>Business name *</label><input id="bn"></div>
        <div><label>City / town</label><input id="city"></div>
        <div><label>Owner name *</label><input id="on"></div>
        <div><label>Owner phone (their login id) *</label><input id="op" inputmode="tel"></div>
        <div><label>Owner password * (min 6)</label><input id="opw" value="\${pw}"></div>
        <div><label>Business type</label><select id="cat">
          <option value="SPICES">Spices / masala</option><option value="GROCERY">Grocery</option><option value="DRY_FRUITS">Dry fruits</option>
          <option value="DISTRIBUTOR">Distributor</option><option value="GENERAL">General store</option><option value="MANUFACTURER">Manufacturer</option><option value="OTHER">Other</option></select></div>
        <div><label>Max employee accounts (incl. owner)</label><input id="mu" type="number" min="1" placeholder="No limit"></div>
        <div><label>Paid until</label><input id="pu" type="date"></div>
      </div>
      <label>Private notes</label><textarea id="nt" rows="2" placeholder="Plan, amount, contact…"></textarea>
      <div class="err" id="ne"></div>\`, [
      ['Cancel'],
      ['Create client', 'primary', async (d) => {
        try {
          const r = await api('/admin/api/businesses', { method: 'POST', body: JSON.stringify({
            businessName: $('#bn', d).value, city: $('#city', d).value, ownerName: $('#on', d).value, ownerPhone: $('#op', d).value,
            ownerPassword: $('#opw', d).value, category: $('#cat', d).value, maxUsers: $('#mu', d).value || null, paidUntil: $('#pu', d).value || null, notes: $('#nt', d).value }) });
          const phone = $('#op', d).value, pass = $('#opw', d).value;
          await load();
          dialog('Client created', \`<p>Give these login details to the owner. They log in with <b>Owner login</b> in the app, then add their employees.</p>
            <p>Business code: <span class="code">\${esc(r.businessCode)}</span><br>Owner phone: <span class="code">\${esc(phone)}</span><br>Password: <span class="code">\${esc(pass)}</span></p>
            <p class="muted">Employees log in with the business code, their phone and the PIN the owner sets.</p>\`, [['Done', 'primary']]);
        } catch (e) { $('#ne', d).textContent = e.message; return false; }
      }],
    ]);
  }

  async function openManage(c) {
    const data = await api('/admin/api/businesses/' + c.id);
    const b = data.business;
    const roles = { OWNER: 'Owner', MANAGER: 'Manager', SALES_REP: 'Sales rep', DELIVERY: 'Delivery' };
    const members = data.members.map((m) => \`<tr><td>\${esc(m.display_name)}<div class="muted">\${esc(m.phone)}</div></td><td>\${esc(roles[m.role_code] || m.role_code)}</td>
      <td>\${m.status === 'ACTIVE' ? '<span class="badge b-ok">Active</span>' : '<span class="badge b-bad">Inactive</span>'}</td><td class="num">\${m.devices}</td><td>\${ago(m.last_seen_at)}</td></tr>\`).join('');
    dialog(b.name + ' · ' + b.business_code, \`
      <div class="row muted">\${data.counts.products} products · \${data.counts.retailers} retailers · \${data.counts.orders} orders · \${data.counts.retail_sales} retail sales</div>
      <div class="section-t">Employee accounts (\${data.members.filter((m) => m.status === 'ACTIVE').length} active)</div>
      <div class="card"><table><thead><tr><th>Name</th><th>Role</th><th>Status</th><th class="num">Phones</th><th>Last active</th></tr></thead><tbody>\${members}</tbody></table></div>
      <div class="section-t">Licence</div>
      <div class="grid2">
        <div><label>Max employee accounts</label><input id="mu" type="number" min="1" value="\${esc(b.max_users ?? '')}" placeholder="No limit"></div>
        <div><label>Paid until</label><input id="pu" type="date" value="\${esc(b.paid_until ?? '')}"></div>
      </div>
      <label>Private notes</label><textarea id="nt" rows="2">\${esc(b.platform_notes ?? '')}</textarea>
      <div class="row" style="margin-top:10px"><button id="sv" class="primary">Save licence</button></div>
      <div class="section-t">Branding (the client's app shows their own logo, name and colour)</div>
      <div class="row">
        <input id="bc" type="color" value="\${esc((b.settings && b.settings.brand && b.settings.brand.color) || '#B45309')}" style="width:56px;height:40px;padding:2px">
        <img id="lpv" alt="" style="width:44px;height:44px;border-radius:8px;border:1px solid var(--line);object-fit:contain;\${b.settings && b.settings.brand && b.settings.brand.logo ? '' : 'display:none'}" src="\${esc((b.settings && b.settings.brand && b.settings.brand.logo) || '')}">
        <input id="lgf" type="file" accept="image/png,image/jpeg" style="max-width:230px">
        <button id="bsv" class="primary">Save branding</button><button id="brs">Reset</button>
      </div>
      <div class="section-t">Import (CSV, from Excel “Save as CSV UTF-8”)</div>
      <div class="row">
        <select id="ik" style="max-width:160px"><option value="products">Products</option><option value="retailers">Retailers</option></select>
        <input id="if" type="file" accept=".csv,text/csv" style="max-width:260px">
        <button id="imp">Import</button><button id="tpl">Download template</button>
      </div>
      <div class="err" id="ie" style="white-space:pre-wrap"></div>
      <div class="section-t">Owner login</div>
      <div class="row"><input id="npw" placeholder="New owner password" style="max-width:260px"><button id="rpw">Reset password</button></div>
      <div class="section-t">Data</div>
      <div class="row"><button id="exp">Download all data (JSON)</button><div class="spacer"></div><button id="del" class="danger">Delete client permanently…</button></div>\`,
      [['Close']]);
    const d = document.querySelector('dialog[open]');
    $('#sv', d).onclick = async () => { try { await api('/admin/api/businesses/' + c.id, { method: 'PATCH', body: JSON.stringify({ maxUsers: $('#mu', d).value || null, paidUntil: $('#pu', d).value || null, notes: $('#nt', d).value }) }); toast('Saved'); load(); } catch (e) { toast(e.message); } };
    $('#rpw', d).onclick = async () => { try { await api('/admin/api/businesses/' + c.id + '/owner-password', { method: 'POST', body: JSON.stringify({ password: $('#npw', d).value }) }); toast('Owner password changed'); $('#npw', d).value = ''; } catch (e) { toast(e.message); } };
    $('#exp', d).onclick = async () => {
      try {
        const res = await fetch('/admin/api/businesses/' + c.id + '/export', { headers: { authorization: 'Bearer ' + token } });
        if (!res.ok) throw new Error('Export failed');
        const url = URL.createObjectURL(await res.blob());
        const a = document.createElement('a'); a.href = url; a.download = b.business_code + '-' + new Date().toISOString().slice(0, 10) + '.json'; a.click(); URL.revokeObjectURL(url);
      } catch (e) { toast(e.message); }
    };
    $('#del', d).onclick = () => { d.close(); confirmDelete(c); };
    let logoData;
    $('#lgf', d).onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const img = new Image();
      img.src = URL.createObjectURL(f);
      await img.decode();
      const size = 192, cv = document.createElement('canvas'); cv.width = size; cv.height = size;
      const k = Math.min(size / img.width, size / img.height), w = img.width * k, h = img.height * k;
      cv.getContext('2d').drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      logoData = cv.toDataURL('image/png');
      if (logoData.length > 120000) logoData = cv.toDataURL('image/jpeg', 0.85);
      $('#lpv', d).src = logoData; $('#lpv', d).style.display = '';
    };
    $('#bsv', d).onclick = async () => {
      try { await api('/admin/api/businesses/' + c.id + '/brand', { method: 'POST', body: JSON.stringify({ color: $('#bc', d).value, ...(logoData ? { logo: logoData } : {}) }) }); toast('Branding saved. Phones update on their next sync.'); } catch (e) { toast(e.message); }
    };
    $('#brs', d).onclick = async () => {
      try { await api('/admin/api/businesses/' + c.id + '/brand', { method: 'POST', body: JSON.stringify({ color: null, logo: null }) }); $('#lpv', d).style.display = 'none'; toast('Branding reset'); } catch (e) { toast(e.message); }
    };
    $('#tpl', d).onclick = async () => {
      const kind = $('#ik', d).value;
      const res = await fetch('/admin/api/templates/' + kind, { headers: { authorization: 'Bearer ' + token } });
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a'); a.href = url; a.download = kind + '-template.csv'; a.click(); URL.revokeObjectURL(url);
    };
    $('#imp', d).onclick = async () => {
      $('#ie', d).textContent = '';
      const file = $('#if', d).files[0];
      if (!file) { $('#ie', d).textContent = 'Choose a CSV file first'; return; }
      try {
        const r = await api('/admin/api/businesses/' + c.id + '/import', { method: 'POST', body: JSON.stringify({ kind: $('#ik', d).value, csv: await file.text() }) });
        toast('Imported ' + r.created + ' ' + $('#ik', d).value + ' from ' + r.rows + ' rows');
        $('#if', d).value = '';
      } catch (e) { $('#ie', d).textContent = e.message; }
    };
  }

  function confirmDelete(c) {
    dialog('Delete ' + c.name + ' permanently?', \`<p>This removes the business, all employee accounts, products, stock, orders, bills, payments and history. <b>It cannot be undone.</b></p>
      <p class="muted">Tip: download the data first from Manage → Data.</p>
      <label>Type the business code <span class="code">\${esc(c.business_code)}</span> to confirm</label><input id="cc" autocomplete="off">\`, [
      ['Cancel'],
      ['Delete permanently', 'danger solid', async (d) => {
        await api('/admin/api/businesses/' + c.id, { method: 'DELETE', body: JSON.stringify({ confirmCode: $('#cc', d).value }) });
        toast(c.name + ' deleted'); load();
      }],
    ]);
  }

  token ? renderMain() : renderLogin();
})();
</script>
</body>
</html>`;
