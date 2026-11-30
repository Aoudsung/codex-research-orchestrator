const $ = (selector, root = document) => root.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const paths = {
  overview:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="11" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="18" width="7" height="3" rx="1"/>',
  map:'<circle cx="12" cy="5" r="3"/><circle cx="5" cy="18" r="3"/><circle cx="19" cy="18" r="3"/><path d="m10.5 7.5-4 8m7-8 4 8M8 18h8"/>',
  tasks:'<rect x="5" y="4" width="16" height="17" rx="2"/><path d="M9 4V2m8 2V2M2 8h5m-5 5h5m-5 5h5m4-9h6m-6 5h6"/>',
  evidence:'<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4 7.5 8 5 8-5m-8 5V21m-4-16 8 5"/>',
  activity:'<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.6-2L20 8M4 16l2.3 3A7 7 0 0 0 18 17"/>',
  pause:'<path d="M8 5v14M16 5v14"/>',
  play:'<path d="m8 4 12 8-12 8V4Z"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
  document:'<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Z"/><path d="M14 3v6h6M8 13h8m-8 4h6"/>',
  message:'<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-2 2V11.5A8.5 8.5 0 0 1 10.5 3h2a8.5 8.5 0 0 1 8.5 8.5Z"/><path d="M7 10h10M7 14h7"/>',
  patch:'<path d="m8 5-6 7 6 7m8-14 6 7-6 7m-3-16-2 18"/>',
  validation:'<path d="m8 12 3 3 5-6"/><path d="M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6l-9-4Z"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  warning:'<path d="m12 3 10 18H2L12 3Z"/><path d="M12 9v5m0 3v.1"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',
  list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1"/>',
  board:'<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="10" rx="1"/><rect x="17" y="4" width="4" height="13" rx="1"/>',
  matrix:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  lineage:'<circle cx="5" cy="12" r="2.5"/><circle cx="19" cy="6" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M7.5 11.2 16.5 7M7.5 12.8 16.5 17"/>',
  cards:'<rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="4" width="8" height="7" rx="1.5"/><rect x="3" y="13" width="8" height="7" rx="1.5"/><rect x="13" y="13" width="8" height="7" rx="1.5"/>',
  link:'<path d="m10 13 4-4m-6 7-1 1a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0m0 12a4 4 0 0 0 6 0l5-5a4 4 0 0 0-6-6l-1 1"/>',
  folder:'<path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>',
  send:'<path d="m22 2-7 20-4-9-9-4L22 2Zm0 0L11 13"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4 1.4-1.4"/>',
  moon:'<path d="M20.3 14.4A8.5 8.5 0 1 1 9.6 3.7a6.8 6.8 0 0 0 10.7 10.7Z"/>',
  swap:'<path d="m7 7-4 4 4 4m-4-4h18m-4 6 4-4-4-4"/>',
  key:'<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9m-3 3 2 2m-5-1 2 2"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.document}</svg>`;
const views = {
  overview:['Overview','Research in motion','Track the research question, active participants, task flow, and recorded evidence at a glance.'],
  map:['Collaboration map','Shared field of work','Inspect recorded message flows, workload rings, and pairwise exchanges across participants.'],
  tasks:['Tasks','From question to contribution','Follow task ownership, phase progress, isolation profiles, and work-run step dependencies.'],
  evidence:['Evidence','What the research rests on','Trace claims, counterexamples, and decisions across explicit recorded dependencies.'],
  activity:['Activity','Conversation behind the work','Follow recorded messages, submitted artifacts, and validation declarations in sequence order.']
};
const state = {
  snapshot:null, capabilities:null, view:'overview', query:'', agent:'', phase:'', kind:'', recordState:'',
  taskLayout:'list', mapLayout:'graph', evidenceLayout:'cards',
  items:[], cursor:null, hasMore:false, loading:false,
  selection:null, detail:null, detailTab:'messages',
  listVersion:0, detailVersion:0, lastSuccess:null,
  source:null, sourceVersion:0, pollTimer:null,
  exchangeCache:null
};
const tokenKey = `research-workbench-token:${location.origin}${location.pathname}`;
const themeKey = 'research-workbench-theme';
let token = '';
try { token = sessionStorage.getItem(tokenKey) || ''; } catch { /* Storage can be disabled; the in-memory token still works. */ }
if (location.hash && !views[location.hash.slice(1)]) {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const received = fragment.get('token') || fragment.get('access_token') || (!location.hash.includes('=') ? location.hash.slice(1) : '');
  if (received) { token = received; try { sessionStorage.setItem(tokenKey, token); } catch {} }
  if (typeof history !== 'undefined' && history.replaceState) history.replaceState(null, '', location.pathname + location.search);
}
if (views[location.hash.slice(1)]) state.view = location.hash.slice(1);

async function api(path, options = {}) {
  const headers = {Accept:'application/json', Authorization:`Bearer ${token}`, ...options.headers};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try { response = await fetch(path, {...options, headers, ...(options.body !== undefined ? {body:JSON.stringify(options.body)} : {})}); }
  catch { const error = new Error('The local workbench cannot be reached. Check that its server is still running, then refresh.'); error.code = 'network'; throw error; }
  let data;
  try { data = await response.json(); } catch { throw new Error(`The server returned an unreadable response (${response.status}).`); }
  if (!response.ok) { const error = new Error(data.error?.message || `Request failed (${response.status}).`); error.status = response.status; error.code = data.error?.code; error.details = data.error?.details; throw error; }
  return data;
}
const endpoint = (path, params = {}) => { const search = new URLSearchParams(Object.entries(params).filter(([,value]) => value !== '' && value !== undefined && value !== null)); return path + (search.size ? '?' + search : ''); };
const count = value => value === null || value === undefined ? '—' : Number(value).toLocaleString();
const label = value => value ? String(value).replace(/[-_]/g,' ').replace(/^\w/,char=>char.toUpperCase()) : 'Unknown';
const absoluteDate = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('en', {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',year:'numeric'}) : 'Time not recorded';
function relativeDate(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Not recorded';
  const difference = Date.now() - Date.parse(value);
  if (difference < -60000) return absoluteDate(value);
  const minutes = Math.max(0, Math.floor(difference / 60000));
  if (minutes < 1) return 'Just recorded';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return new Date(value).toLocaleDateString('en', {month:'short',day:'numeric'});
}
const time = value => `<time datetime="${esc(value || '')}" title="${esc(absoluteDate(value))}">${esc(relativeDate(value))}</time>`;

function tone(value) {
  if (/revision|failed|error|rejected|urgent|refuted|counterexample|delivery_failed/i.test(value || '')) return 'critical';
  if (/review|pending|held|paused|queued|blocked|waiting|requested|awaiting|high|degraded|needs_review|conjecture|insufficient/i.test(value || '')) return 'warning';
  if (/active|running|progress|dispatch|ready/i.test(value || '')) return 'active';
  if (/complete|succeeded|current|passed|supported|delivered|healthy|derived/i.test(value || '')) return 'good';
  return 'neutral';
}
function toneSymbol(kind) {
  if (kind === 'good') return 'check';
  if (kind === 'critical') return 'warning';
  if (kind === 'warning') return 'clock';
  if (kind === 'active') return 'play';
  return 'info';
}
const badge = (value, text = label(value)) => {
  const kind = tone(value);
  return `<span class="status-pill ${kind}"><span class="status-glyph" aria-hidden="true">${icon(toneSymbol(kind))}</span><span>${esc(text)}</span></span>`;
};
const taskPhase = task => task.phaseLabel || label(task.phase || task.status);
const person = id => {
  const name = state.snapshot?.participants?.find(item => item.id === id)?.label || id;
  return ({codex:'Codex','claude-code':'Claude Code',antigravity:'Antigravity'})[name] || label(name);
};
function agentSlot(id) {
  if (id === 'codex') return 'slot-1';
  if (id === 'antigravity') return 'slot-2';
  if (id === 'claude-code') return 'slot-3';
  const key = String(id || '');
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return ['slot-4', 'slot-5', 'slot-6'][hash % 3];
}
const initials = id => (person(id).split(/[\s-]+/).map(word=>word[0]).join('').slice(0,2) || '?').toUpperCase();
const avatar = (id, large = false) => `<span class="avatar ${agentSlot(id)} ${large ? 'large' : ''}" aria-hidden="true">${esc(initials(id))}</span>`;
const taskButton = (id, text, cls = 'text-button') => `<button type="button" class="${cls}" data-action="task" data-id="${esc(id)}">${esc(text)}</button>`;
const sourceButton = (kind, id, text = 'Read original', title = '', field = '') => `<button type="button" class="text-button" data-action="source" data-kind="${esc(kind)}" data-id="${esc(id)}" data-title="${esc(title)}" data-field="${esc(field)}">${esc(text)}</button>`;
const wideGlyphRe = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\ufe10-\ufe6f\uff00-\uff60\uffe0-\uffe6]/;
function glyphUnits(ch) {
  if (wideGlyphRe.test(ch)) return 1.85;
  if (/[A-ZWM@#%&]/.test(ch)) return 1.15;
  if (/[ilI1.,:;'"!|\s]/.test(ch)) return 0.55;
  return 1.0;
}
function textUnits(text) {
  let units = 0;
  for (const ch of String(text || '')) units += glyphUnits(ch);
  return units;
}
function fitSvgText(text, maxUnits) {
  const value = String(text || '').trim();
  if (!value || maxUnits <= 1) return '';
  if (textUnits(value) <= maxUnits) return value;
  const budget = Math.max(1.8, maxUnits - 1.15);
  let out = '', used = 0;
  for (const ch of value) {
    const w = glyphUnits(ch);
    if (used + w > budget) break;
    out += ch;
    used += w;
  }
  return out.trimEnd() + '…';
}
function wrapSvgLines(text, maxUnits = 24, maxLines = 2) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return ['Untitled'];
  const tokens = [];
  let buf = '';
  for (const ch of clean) {
    if (ch === ' ') {
      if (buf) { tokens.push({ text: buf, join: ' ' }); buf = ''; }
    } else if (wideGlyphRe.test(ch)) {
      if (buf) { tokens.push({ text: buf, join: '' }); buf = ''; }
      tokens.push({ text: ch, join: '' });
    } else {
      buf += ch;
    }
  }
  if (buf) tokens.push({ text: buf, join: '' });

  const lines = [];
  let current = '', currentUnits = 0, truncated = false;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const sep = current && (!wideGlyphRe.test(tok.text[0]) && !wideGlyphRe.test(current.at(-1)) ? ' ' : '');
    const sepW = sep ? 0.55 : 0;
    const tokW = textUnits(tok.text);
    if (currentUnits + sepW + tokW <= maxUnits) {
      current += sep + tok.text;
      currentUnits += sepW + tokW;
      continue;
    }
    if (lines.length < maxLines - 1) {
      if (current) {
        lines.push(current);
        current = '';
        currentUnits = 0;
      }
      if (tokW <= maxUnits) {
        current = tok.text;
        currentUnits = tokW;
      } else {
        let piece = '', pUnits = 0;
        for (const ch of tok.text) {
          const w = glyphUnits(ch);
          if (pUnits + w > maxUnits) {
            if (lines.length < maxLines - 1) {
              lines.push(piece);
              piece = ch;
              pUnits = w;
            } else {
              truncated = true;
              break;
            }
          } else {
            piece += ch;
            pUnits += w;
          }
        }
        current = piece;
        currentUnits = pUnits;
        if (truncated) break;
      }
    } else {
      const budget = Math.max(1.8, maxUnits - 1.15);
      if (currentUnits + sepW < budget) {
        let rem = current + sep, remW = currentUnits + sepW;
        for (const ch of tok.text) {
          const w = glyphUnits(ch);
          if (remW + w > budget) break;
          rem += ch;
          remW += w;
        }
        current = rem.trimEnd();
      }
      truncated = true;
      break;
    }
  }
  if (current) lines.push(current);
  if (truncated && lines.length) {
    const lastIdx = Math.min(lines.length, maxLines) - 1;
    lines[lastIdx] = fitSvgText(lines[lastIdx] + 'X', maxUnits);
    if (!lines[lastIdx].endsWith('…')) lines[lastIdx] = fitSvgText(lines[lastIdx], maxUnits - 1.15) || (lines[lastIdx] + '…');
  }
  return lines.slice(0, maxLines);
}
function orthogonalRoundedPath(rawPoints, radius = 8) {
  const points = [];
  for (const pt of rawPoints) {
    const x = Math.round(pt[0]), y = Math.round(pt[1]);
    const prev = points[points.length - 1];
    if (!prev || prev[0] !== x || prev[1] !== y) points.push([x, y]);
  }
  if (points.length < 2) return '';
  if (points.length === 2) return `M${points[0][0]},${points[0][1]} L${points[1][0]},${points[1][1]}`;
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1], curr = points[i], next = points[i + 1];
    const d1 = Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
    const d2 = Math.hypot(next[0] - curr[0], next[1] - curr[1]);
    if (d1 === 0 || d2 === 0) continue;
    const r = Math.min(radius, d1 / 2, d2 / 2);
    const p1x = Math.round(curr[0] - ((curr[0] - prev[0]) / d1) * r);
    const p1y = Math.round(curr[1] - ((curr[1] - prev[1]) / d1) * r);
    const p2x = Math.round(curr[0] + ((next[0] - curr[0]) / d2) * r);
    const p2y = Math.round(curr[1] + ((next[1] - curr[1]) / d2) * r);
    d += ` L${p1x},${p1y} C${curr[0]},${curr[1]} ${curr[0]},${curr[1]} ${p2x},${p2y}`;
  }
  const last = points[points.length - 1];
  d += ` L${last[0]},${last[1]}`;
  return d;
}
function errorMarkup(error, retry = 'refresh') {
  const access = error.status === 401 || error.status === 403;
  return `<div class="empty-state error-state"><span class="empty-icon">${icon(access ? 'validation' : 'warning')}</span><h2>${access ? 'Access needs your attention' : 'Records could not be loaded'}</h2><p>${esc(error.message)}</p><button type="button" class="button quiet" data-action="${access ? 'access' : retry}">${access ? 'Update access token' : 'Try again'}</button></div>`;
}
function emptyMarkup(title, description, action, actionLabel, symbol = 'folder') {
  return `<div class="empty-state"><span class="empty-icon">${icon(symbol)}</span><h2>${esc(title)}</h2><p>${esc(description)}</p>${action ? `<button type="button" class="button quiet" data-action="${action}">${esc(actionLabel)}</button>` : ''}</div>`;
}
function notice(message, error = false) {
  const element = $('#notice');
  if (!element) return;
  element.hidden = !message;
  element.classList.toggle('error', error);
  element.innerHTML = message ? `<span>${esc(message)}</span><button type="button" class="text-button" data-action="refresh">Refresh</button>` : '';
}
let toastTimer;
function toast(message) {
  const element = $('#toast');
  if (!element) return;
  clearTimeout(toastTimer);
  element.textContent = message;
  element.hidden = false;
  toastTimer = setTimeout(() => { element.hidden = true; }, 5500);
}
function updateFreshness() {
  const element = $('#freshness');
  if (!element || !state.lastSuccess) return;
  const stale = Date.now() - state.lastSuccess > 90000;
  element.classList.toggle('stale', stale);
  element.textContent = stale ? 'Records may be stale' : `Read ${relativeDate(new Date(state.lastSuccess).toISOString()).toLowerCase()}`;
  element.title = `Snapshot observed: ${absoluteDate(state.snapshot?.observedAt)}. Last successful read: ${absoluteDate(new Date(state.lastSuccess).toISOString())}.`;
}
function renderNavigation() {
  const attentionCount = state.snapshot?.attention?.length || 0;
  $('#navigation').innerHTML = Object.entries(views).map(([key,[title]])=>{
    const badgeCount = key === 'tasks' && state.snapshot ? `<span class="nav-count">${count(state.snapshot.totals?.tasks)}</span>`
      : key === 'overview' && attentionCount > 0 ? `<span class="nav-count attention">${count(attentionCount)}</span>` : '';
    return `<a href="#${key}" aria-label="${esc(title)}" title="${esc(title)}" class="nav-item ${state.view === key ? 'active' : ''}" ${state.view === key ? 'aria-current="page"' : ''}>${icon(key)}<span>${title}</span>${badgeCount}</a>`;
  }).join('');
  const [,title,description] = views[state.view];
  $('#view-title').textContent = title;
  $('#view-description').textContent = description;
  $('#phase-filter').closest('label').hidden = !['overview','tasks'].includes(state.view);
  $('#agent-filter').closest('label').hidden = state.view === 'evidence';
  $('#search').placeholder = state.view === 'map' ? 'Find a participant or role' : state.view === 'activity' ? 'Search loaded activity' : 'Search tasks and evidence';
  $('#clear-filters').hidden = !(state.query || state.agent || state.phase || state.kind || state.recordState);
}
function renderRouterControl(snapshot) {
  const group = $('#router-mode-group');
  if (!group) return;
  const currentMode = snapshot.control?.routerMode || snapshot.router?.mode || 'observe';
  const available = Boolean(state.capabilities?.controlsAvailable && snapshot.control?.paused !== null && snapshot.sources?.bridge?.status === 'ready');
  group.classList.toggle('is-disabled', !available);
  for (const button of group.querySelectorAll('.router-option')) {
    const active = button.dataset.mode === currentMode;
    button.disabled = !available;
    button.classList.toggle('active', active);
    button.setAttribute('aria-checked', String(active));
    button.tabIndex = active && available ? 0 : -1;
  }
}
function renderProject() {
  const snapshot = state.snapshot;
  const name = snapshot.project?.name || 'Unnamed project';
  $('#project-name').textContent = name;
  $('#project-path').textContent = snapshot.project?.path || 'Project path not recorded';
  if ($('#project-icon')) $('#project-icon').textContent = (name.trim()[0] || 'R').toUpperCase();
  document.title = `${name} · Research workbench`;
  $('#demo-banner').hidden = snapshot.mode !== 'demo';
  $('#demo-banner').innerHTML = '<strong>Fictional demo</strong><span>Explore a synthetic research workspace. Actions stay in memory and never contact providers.</span>';
  const control = $('#control-button');
  control.disabled = !state.capabilities?.controlsAvailable;
  control.classList.toggle('is-paused', snapshot.control?.paused === true);
  control.innerHTML = `${icon(snapshot.control?.paused ? 'play' : 'pause')}<span>${snapshot.control?.paused === true ? 'Resume new work' : snapshot.control?.paused === false ? 'Pause new work' : 'Execution control'}</span>`;
  control.title = state.capabilities?.controlsAvailable ? 'Manage bridge-wide execution admission' : 'Execution controls are unavailable for this workspace';
  renderRouterControl(snapshot);
  const agentFilter = $('#agent-filter');
  agentFilter.innerHTML = '<option value="">All participants</option>' + (snapshot.participants || []).map(item=>`<option value="${esc(item.id)}">${esc(person(item.id))}</option>`).join('');
  agentFilter.value = state.agent;
  const phases = [...new Map((snapshot.recentTasks || []).map(task=>[task.phase || task.status || 'unknown',taskPhase(task)])).entries()];
  if (state.phase && !phases.some(([value])=>value === state.phase)) phases.push([state.phase,label(state.phase)]);
  $('#phase-filter').innerHTML = '<option value="">All task phases</option>' + phases.map(([value,text])=>`<option value="${esc(value)}">${esc(text)}</option>`).join('');
  $('#phase-filter').value = state.phase;
  renderNavigation();
  updateFreshness();
}
async function refresh() {
  const refreshButton = $('#refresh-button');
  if (refreshButton) refreshButton.disabled = true;
  if (state.snapshot) $('#content')?.classList.add('is-refreshing');
  try {
    const [snapshotResult, capabilityResult] = await Promise.allSettled([api('/api/snapshot'), api('/api/capabilities')]);
    if (snapshotResult.status === 'rejected') throw snapshotResult.reason;
    state.snapshot = snapshotResult.value;
    state.lastSuccess = Date.now();
    state.capabilities = capabilityResult.status === 'fulfilled' ? capabilityResult.value : null;
    renderProject();
    notice(capabilityResult.status === 'rejected' ? `Records loaded. Execution capabilities could not be read: ${capabilityResult.reason.message}` : '');
    await loadView();
    if (state.selection?.type === 'task') await selectTask(state.selection.id, false);
    else if (state.selection?.type === 'participant') renderParticipantInspector(state.selection.id);
    else if (state.selection?.type === 'exchange') await selectExchange(state.selection.from, state.selection.to, false);
    else if (state.selection?.type === 'evidence') selectEvidence(state.selection.id, false);
    else if (!state.selection) renderDefaultInspector();
  } catch (error) {
    if (state.snapshot) notice(`${error.message} Showing the last successful snapshot.`, true);
    else { $('#content').innerHTML = errorMarkup(error); renderDefaultInspector(); }
  } finally {
    $('#content')?.classList.remove('is-refreshing');
    if (refreshButton) refreshButton.disabled = false;
  }
}
function taskMatches(task) {
  const query = state.query.toLowerCase();
  return (!query || [task.id,task.title,task.promptPreview,task.assignedTo,task.role,task.workMode].some(value=>String(value || '').toLowerCase().includes(query)))
    && (!state.agent || task.assignedTo === state.agent || task.fromAgent === state.agent)
    && (!state.phase || (task.phase || task.status || 'unknown') === state.phase);
}
function evidenceMatches(item) {
  const query = state.query.toLowerCase();
  return !query || [item.title,item.summary,item.kind,item.source,item.scope].some(value=>String(value || '').toLowerCase().includes(query));
}
function filteredActivity(items) {
  return items.filter(item=>(!state.kind || item.kind === state.kind)
    && (!state.agent || item.actor === state.agent || item.recipient === state.agent)
    && (!state.query || [item.title,item.preview,item.actor,item.recipient,item.taskId].some(value=>String(value || '').toLowerCase().includes(state.query.toLowerCase()))));
}
async function loadView(append = false) {
  renderNavigation();
  if (!state.snapshot) return;
  const version = ++state.listVersion;
  if (['overview','map'].includes(state.view)) { state.items = []; renderView(); return; }
  state.loading = true;
  if (!append) {
    if ($('#content').children.length && !$('.initial-loading', $('#content'))) $('#content').classList.add('is-refreshing');
    else $('#content').innerHTML = '<div class="initial-loading"><span class="loading-orbit" aria-hidden="true"></span><p>Reading project records…</p></div>';
  } else {
    const button = $('[data-action="load-more"]');
    if (button) { button.disabled = true; button.textContent = 'Loading records…'; }
  }
  try {
    let url;
    const pagination = {cursor:append ? state.cursor : undefined, limit:30};
    if (state.view === 'tasks') url = endpoint('/api/tasks', {...pagination, query:state.query, agent:state.agent, phase:state.phase});
    if (state.view === 'evidence') url = endpoint('/api/evidence', {...pagination, query:state.query, kind:state.kind, state:state.recordState});
    if (state.view === 'activity') url = endpoint('/api/activity', {...pagination, kind:state.kind});
    const result = await api(url);
    if (version !== state.listVersion) return;
    state.items = append ? [...state.items, ...result.items] : result.items;
    state.cursor = result.nextCursor;
    state.hasMore = result.hasMore;
    renderView();
  } catch (error) {
    if (version !== state.listVersion) return;
    if (append) {
      toast(error.message);
      const button = $('[data-action="load-more"]');
      if (button) { button.disabled = false; button.textContent = 'Load more records'; }
    } else $('#content').innerHTML = errorMarkup(error, 'reload-view');
  } finally {
    if (version === state.listVersion) {
      state.loading = false;
      $('#content')?.classList.remove('is-refreshing');
    }
  }
}
function renderView() {
  if (state.view === 'overview') renderOverview();
  if (state.view === 'map') renderMap();
  if (state.view === 'tasks') renderTasks();
  if (state.view === 'evidence') renderEvidence();
  if (state.view === 'activity') renderActivity();
}

function filteredParticipants(snapshot) {
  return (snapshot.participants || []).filter(item =>
    (!state.agent || item.id === state.agent) &&
    (!state.query || [item.label, person(item.id), ...(item.roles || [])].some(value => String(value).toLowerCase().includes(state.query.toLowerCase())))
  );
}
function collaborationScope(snapshot) {
  const all = snapshot.participants || [];
  const allEdges = snapshot.exchanges || [];
  const isFiltered = Boolean(state.agent || state.query);
  const matched = filteredParticipants(snapshot);
  const matchedIds = new Set(matched.map(item => item.id));
  if (!isFiltered) {
    const allIds = new Set(all.map(item => item.id));
    return {
      isFiltered: false,
      matchedIds: allIds,
      participants: all,
      edges: allEdges.filter(edge => allIds.has(edge.from) && allIds.has(edge.to)),
    };
  }
  if (!matched.length) return { isFiltered: true, matchedIds, participants: [], edges: [] };
  const allIds = new Set(all.map(item => item.id));
  const edges = allEdges.filter(edge => allIds.has(edge.from) && allIds.has(edge.to) && (matchedIds.has(edge.from) || matchedIds.has(edge.to)));
  const visibleIds = new Set(matchedIds);
  for (const edge of edges) { visibleIds.add(edge.from); visibleIds.add(edge.to); }
  return {
    isFiltered: true,
    matchedIds,
    participants: all.filter(item => visibleIds.has(item.id)),
    edges,
  };
}
function attentionByParticipant(snapshot) {
  const counts = new Map();
  const tasksById = new Map((snapshot.recentTasks || []).map(task => [task.id, task]));
  const decisionsById = new Map((snapshot.router?.decisions || []).map(dec => [dec.id, dec]));
  for (const item of snapshot.attention || []) {
    const task = item.taskId ? tasksById.get(item.taskId) : null;
    const target = task?.assignedTo || (item.decisionId ? decisionsById.get(item.decisionId)?.targetAgent : null);
    if (target) counts.set(target, (counts.get(target) || 0) + 1);
  }
  return counts;
}
function graph(large = false, snapshotOverride = null) {
  const snapshot = snapshotOverride || state.snapshot;
  const scope = collaborationScope(snapshot);
  const participants = scope.participants;
  if (!participants.length && snapshot.sources?.bridge?.status !== 'ready') {
    return emptyMarkup('Collaboration records unavailable', snapshot.sources?.bridge?.detail || 'Inspect the bridge source to understand why collaboration records cannot be read.', 'project', 'Inspect project sources', 'map');
  }
  if (!participants.length) {
    return emptyMarkup('No recorded connections yet', 'Connections appear when tasks and messages name their participants. Adjust the filters or create the first task.', 'clear', 'Clear filters', 'map');
  }
  const n = participants.length;
  let width = 720;
  let height = large ? 450 : 380;
  let rx = 216, ry = large ? 130 : 112;
  if (n >= 4) {
    const minChord = 118;
    const rMin = Math.ceil(minChord / (2 * Math.sin(Math.PI / n)));
    rx = Math.max(212, Math.min(270, rMin + 24));
    ry = Math.max(large ? 132 : 112, Math.min(208, rMin));
    width = Math.max(820, rx * 2 + 416);
    height = Math.max(large ? 470 : 424, ry * 2 + 236);
  }
  const cx = Math.round(width / 2);
  const cy = n === 3 ? Math.round(height / 2) + 26 : Math.round(height / 2);
  const nodes = participants.map((participant, index) => {
    let x = cx, y = cy, labelPos = 'bottom';
    if (n === 1) {
      x = cx; y = Math.round(height / 2) - 18; labelPos = 'bottom';
    } else if (n === 2) {
      x = index === 0 ? 196 : 524;
      y = Math.round(height / 2) - 12;
      labelPos = 'bottom';
    } else if (n === 3) {
      const positions = [
        { x: 360, y: large ? 128 : 114, labelPos: 'top' },
        { x: 176, y: large ? 326 : 268, labelPos: 'bottom' },
        { x: 544, y: large ? 326 : 268, labelPos: 'bottom' },
      ];
      ({ x, y, labelPos } = positions[index]);
    } else {
      const angle = -Math.PI / 2 + index * ((2 * Math.PI) / n);
      const cosA = Math.cos(angle), sinA = Math.sin(angle);
      x = Math.round(cx + cosA * rx);
      y = Math.round(cy + sinA * ry);
      labelPos = sinA < -0.5 ? 'top' : sinA > 0.5 ? 'bottom' : cosA >= 0 ? 'right' : 'left';
    }
    return { ...participant, x, y, labelPos, slot: agentSlot(participant.id), contextOnly: scope.isFiltered && !scope.matchedIds.has(participant.id) };
  });
  const nodeMap = new Map(nodes.map(node => [node.id, node]));
  const edges = scope.edges.filter(edge => nodeMap.has(edge.from) && nodeMap.has(edge.to));
  const maxCount = Math.max(1, ...edges.map(edge => Number(edge.count) || 0));
  const attentionMap = attentionByParticipant(snapshot);
  const selectedParticipant = state.selection?.type === 'participant' ? state.selection.id : null;
  const selectedExchange = state.selection?.type === 'exchange' ? state.selection : null;
  const selectedNodePeers = new Set();
  if (selectedParticipant && nodeMap.has(selectedParticipant)) {
    selectedNodePeers.add(selectedParticipant);
    for (const edge of edges) {
      if (edge.from === selectedParticipant || edge.to === selectedParticipant) {
        selectedNodePeers.add(edge.from);
        selectedNodePeers.add(edge.to);
      }
    }
  } else if (selectedExchange && edges.some(edge => edge.from === selectedExchange.from && edge.to === selectedExchange.to)) {
    selectedNodePeers.add(selectedExchange.from);
    selectedNodePeers.add(selectedExchange.to);
  }
  const hasSelection = selectedNodePeers.size > 0;

  const markerSlots = ['slot-1','slot-2','slot-3','slot-4','slot-5','slot-6'];
  const defs = `<defs>${markerSlots.map(slot => `<marker id="arrow-${slot}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M1 1.5 8.5 5 1 8.5Z" class="arrow-head ${slot}"/></marker>`).join('')}</defs>`;

  let fieldBackdrop;
  if (n >= 4) {
    fieldBackdrop = `<g class="field-guides" aria-hidden="true">
      <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" class="field-ring"/>
      <ellipse cx="${cx}" cy="${cy}" rx="${Math.round(rx * 0.52)}" ry="${Math.round(ry * 0.52)}" class="field-ring subtle"/>
    </g>`;
  } else if (n === 3) {
    const topY = nodes[0].y, botY = nodes[1].y;
    const eRy = Math.round(((botY - topY) * 2) / 3);
    const eCy = topY + eRy;
    fieldBackdrop = `<g class="field-guides" aria-hidden="true">
      <ellipse cx="${cx}" cy="${eCy}" rx="212" ry="${eRy}" class="field-ring"/>
      <ellipse cx="${cx}" cy="${eCy}" rx="110" ry="${Math.round(eRy * 0.52)}" class="field-ring subtle"/>
    </g>`;
  } else if (n === 2) {
    fieldBackdrop = `<g class="field-guides" aria-hidden="true">
      <ellipse cx="${cx}" cy="${nodes[0].y}" rx="164" ry="${large ? 76 : 64}" class="field-ring subtle"/>
    </g>`;
  } else {
    fieldBackdrop = `<g class="field-guides" aria-hidden="true">
      <circle cx="${nodes[0].x}" cy="${nodes[0].y}" r="88" class="field-ring"/>
      <circle cx="${nodes[0].x}" cy="${nodes[0].y}" r="132" class="field-ring subtle"/>
    </g>`;
  }

  let defaultReadout = 'Select any participant or directed flow arrow to inspect recorded work and messages.';
  const edgeMarkup = edges.map(edge => {
    const from = nodeMap.get(edge.from), to = nodeMap.get(edge.to);
    const slot = from.slot;
    const isExactExchange = Boolean(selectedExchange && selectedExchange.from === edge.from && selectedExchange.to === edge.to);
    const isSelected = isExactExchange || Boolean(selectedParticipant && (edge.from === selectedParticipant || edge.to === selectedParticipant));
    const strokeW = Number((1.8 + 3.0 * Math.sqrt((Number(edge.count) || 0) / maxCount)).toFixed(1));
    const countText = count(edge.count);
    const pillW = Math.max(28, countText.length * 8 + 16);
    const readout = `${person(edge.from)} → ${person(edge.to)} · ${countText} recorded ${edge.count === 1 ? 'message' : 'messages'} · Last ${relativeDate(edge.lastAt).toLowerCase()} · Click to inspect exchange`;
    if (isExactExchange) defaultReadout = readout;
    if (from.id === to.id) {
      let lx, ly, d;
      if (n >= 4) {
        const radAngle = Math.atan2(from.y - cy, from.x - cx);
        const labelAngle = from.labelPos === 'top' ? -Math.PI / 2 : from.labelPos === 'bottom' ? Math.PI / 2 : from.labelPos === 'right' ? 0 : Math.PI;
        const diff = Math.atan2(Math.sin(radAngle - labelAngle), Math.cos(radAngle - labelAngle));
        const minClear = from.labelPos === 'top' || from.labelPos === 'bottom' ? 1.18 : 1.14;
        const loopAngle = Math.abs(diff) < minClear ? labelAngle + (diff >= 0 ? minClear : -minClear) : radAngle;
        const ux = Math.cos(loopAngle), uy = Math.sin(loopAngle);
        const px = -uy, py = ux;
        const sx = from.x + Math.round(Math.cos(loopAngle - 0.44) * 38);
        const sy = from.y + Math.round(Math.sin(loopAngle - 0.44) * 38);
        const ex = from.x + Math.round(Math.cos(loopAngle + 0.44) * 43);
        const ey = from.y + Math.round(Math.sin(loopAngle + 0.44) * 43);
        const c1x = from.x + Math.round(ux * 84 - px * 34);
        const c1y = from.y + Math.round(uy * 84 - py * 34);
        const c2x = from.x + Math.round(ux * 84 + px * 34);
        const c2y = from.y + Math.round(uy * 84 + py * 34);
        lx = Math.round(0.125 * sx + 0.375 * c1x + 0.375 * c2x + 0.125 * ex);
        ly = Math.round(0.125 * sy + 0.375 * c1y + 0.375 * c2y + 0.125 * ey);
        d = `M${sx},${sy} C${c1x},${c1y} ${c2x},${c2y} ${ex},${ey}`;
      } else {
        const rightSide = from.labelPos === 'top';
        lx = rightSide ? from.x + 86 : from.x;
        ly = rightSide ? from.y + 4 : Math.max(26, from.y - 90);
        d = rightSide
          ? `M${from.x + 34},${from.y - 16} C${from.x + 108},${from.y - 44} ${from.x + 108},${from.y + 52} ${from.x + 34},${from.y + 24}`
          : `M${from.x - 24},${from.y - 30} C${from.x - 86},${from.y - 114} ${from.x + 86},${from.y - 114} ${from.x + 24},${from.y - 30}`;
      }
      return `<g class="graph-edge ${slot} ${isSelected ? 'selected' : ''}" role="button" tabindex="0" data-action="exchange" data-from="${esc(edge.from)}" data-to="${esc(edge.to)}" data-readout="${esc(readout)}" aria-label="${esc(readout)}"><title>${esc(readout)}</title><path class="edge-hit" d="${d}"/><path class="map-edge ${slot}" d="${d}" stroke-width="${strokeW}" marker-end="url(#arrow-${slot})"/><g class="edge-pill ${slot}" transform="translate(${lx},${ly})"><rect x="${-Math.round(pillW/2)}" y="-12" width="${pillW}" height="24" rx="12"/><text y="4.5" text-anchor="middle">${esc(countText)}</text></g></g>`;
    }
    const dx = to.x - from.x, dy = to.y - from.y;
    const length = Math.max(1, Math.hypot(dx, dy));
    const ux = dx / length, uy = dy / length;
    const trimStart = Math.min(43, Math.floor(length * 0.34));
    const trimEnd = Math.min(48, Math.floor(length * 0.38));
    const startX = Math.round(from.x + ux * trimStart), startY = Math.round(from.y + uy * trimStart);
    const endX = Math.round(to.x - ux * trimEnd), endY = Math.round(to.y - uy * trimEnd);
    const bidirectional = edges.some(other => other.from === edge.to && other.to === edge.from);
    const curve = bidirectional ? Math.max(36, Math.round(pillW * 0.95)) : 14;
    const ctrlX = Math.round((startX + endX) / 2 - uy * curve);
    const ctrlY = Math.round((startY + endY) / 2 + ux * curve);
    const t = bidirectional ? 0.45 : 0.5;
    const u = 1 - t;
    const midX = Math.round(u * u * startX + 2 * u * t * ctrlX + t * t * endX);
    const midY = Math.round(u * u * startY + 2 * u * t * ctrlY + t * t * endY);
    const d = `M${startX},${startY} Q${ctrlX},${ctrlY} ${endX},${endY}`;
    return `<g class="graph-edge ${slot} ${isSelected ? 'selected' : ''}" role="button" tabindex="0" data-action="exchange" data-from="${esc(edge.from)}" data-to="${esc(edge.to)}" data-readout="${esc(readout)}" aria-label="${esc(readout)}"><title>${esc(readout)}</title><path class="edge-hit" d="${d}"/><path class="map-edge ${slot}" d="${d}" stroke-width="${strokeW}" marker-end="url(#arrow-${slot})"/><g class="edge-pill ${slot}" transform="translate(${midX},${midY})"><rect x="${-Math.round(pillW/2)}" y="-12" width="${pillW}" height="24" rx="12"/><text y="4.5" text-anchor="middle">${esc(countText)}</text></g></g>`;
  }).join('');

  const ringRadius = 38;
  const ringCircumference = Math.round(2 * Math.PI * ringRadius);
  const nodeMarkup = nodes.map(node => {
    const isSelected = selectedParticipant === node.id;
    const isSelectionPeer = !isSelected && selectedNodePeers.has(node.id);
    const hasTotal = node.taskCount !== null && node.taskCount !== undefined;
    const hasActive = node.activeTaskCount !== null && node.activeTaskCount !== undefined;
    const totalTasks = hasTotal ? Number(node.taskCount) : null;
    const activeTasks = hasActive ? Number(node.activeTaskCount) : null;
    const activeDash = totalTasks && activeTasks > 0 ? Math.max(10, Math.round((Math.min(activeTasks, totalTasks) / totalTasks) * ringCircumference)) : 0;
    const attentionCount = attentionMap.get(node.id) || 0;
    const fullRoleText = (node.roles || []).slice(0, 2).map(label).join(' / ') || 'Role not recorded';
    const maxNameUnits = node.labelPos === 'left' || node.labelPos === 'right' ? 15 : 24;
    const maxRoleUnits = node.labelPos === 'left' || node.labelPos === 'right' ? 16 : 26;
    const displayName = fitSvgText(person(node.id), maxNameUnits);
    const displayRole = fitSvgText(fullRoleText, maxRoleUnits);
    const attentionNote = attentionCount ? ` · ${attentionCount} ${attentionCount === 1 ? 'item needs' : 'items need'} attention` : '';
    const readout = `${person(node.id)} · ${fullRoleText} · ${count(totalTasks)} tasks (${count(activeTasks)} open)${attentionNote} · Last recorded ${relativeDate(node.lastRecordedAt).toLowerCase()}`;
    if (isSelected) defaultReadout = readout;
    const anchor = node.labelPos === 'right' ? 'start' : node.labelPos === 'left' ? 'end' : 'middle';
    const textX = node.labelPos === 'right' ? 54 : node.labelPos === 'left' ? -54 : 0;
    const labelY = node.labelPos === 'top' ? -82 : node.labelPos === 'bottom' ? 60 : -10;
    const roleY = node.labelPos === 'top' ? -65 : node.labelPos === 'bottom' ? 77 : 7;
    const metaY = node.labelPos === 'top' ? -49 : node.labelPos === 'bottom' ? 94 : 24;
    return `<g class="graph-node ${node.slot} ${isSelected ? 'selected' : ''} ${isSelectionPeer ? 'selection-peer' : ''} ${node.contextOnly ? 'context-peer' : ''}" role="button" tabindex="0" data-action="participant" data-id="${esc(node.id)}" data-readout="${esc(readout)}" aria-label="Inspect ${esc(person(node.id))}, ${esc(count(totalTasks))} recorded tasks, ${esc(count(activeTasks))} open${esc(attentionNote)}" transform="translate(${node.x},${node.y})">
      <title>${esc(readout)}</title>
      <circle class="node-halo" r="46"/>
      <circle class="node-ring-track" r="${ringRadius}"/>
      ${activeDash ? `<circle class="node-ring-active ${node.slot}" r="${ringRadius}" stroke-dasharray="${activeDash} ${ringCircumference}" transform="rotate(-90)"/>` : ''}
      <circle class="node-disc" r="32"/>
      <text class="node-glyph ${node.slot}" y="5.5">${esc(initials(node.id))}</text>
      ${attentionCount ? `<g class="node-alert" transform="translate(26,-26)" aria-hidden="true"><circle r="11"/><text y="4.5" text-anchor="middle">${esc(attentionCount)}</text></g>` : ''}
      <text class="node-label" x="${textX}" y="${labelY}" text-anchor="${anchor}">${esc(displayName)}</text>
      <text class="node-role" x="${textX}" y="${roleY}" text-anchor="${anchor}">${esc(displayRole)}</text>
      <text class="node-record" x="${textX}" y="${metaY}" text-anchor="${anchor}">${count(totalTasks)} tasks · ${count(activeTasks)} open</text>
    </g>`;
  }).join('');

  const compact = `<div class="compact-collaboration" aria-label="Recorded participants and directed messages">
    <div class="compact-participants">${participants.map(participant => {
      const attn = attentionMap.get(participant.id) || 0;
      return `<button type="button" class="compact-participant ${selectedParticipant === participant.id ? 'selected' : ''}" data-action="participant" data-id="${esc(participant.id)}" aria-label="Inspect ${esc(person(participant.id))}${attn ? `, ${attn} attention items` : ''}">${avatar(participant.id, true)}<span class="compact-participant-copy"><strong>${esc(person(participant.id))}${attn ? ` <span class="compact-alert-count">${esc(attn)}</span>` : ''}</strong><span>${esc((participant.roles || []).map(label).join(' / ') || 'Role not recorded')}</span><small>${count(participant.taskCount)} recorded tasks · ${count(participant.activeTaskCount)} open</small></span>${icon('info')}</button>`;
    }).join('')}</div>
    <section class="compact-exchanges"><h3>Directed messages</h3>${edges.length ? edges.map(edge => {
      const selected = Boolean(selectedExchange && selectedExchange.from === edge.from && selectedExchange.to === edge.to);
      return `<button type="button" class="compact-exchange ${selected ? 'selected' : ''}" data-action="exchange" data-from="${esc(edge.from)}" data-to="${esc(edge.to)}" aria-label="Inspect ${esc(person(edge.from))} to ${esc(person(edge.to))}: ${esc(count(edge.count))} recorded messages"><span class="compact-peer">${avatar(edge.from)}<strong>${esc(person(edge.from))}</strong></span><span class="compact-direction">${icon('arrow')}</span><span class="compact-peer">${avatar(edge.to)}<strong>${esc(person(edge.to))}</strong></span><span class="compact-exchange-count"><strong>${count(edge.count)}</strong><small>${edge.count === 1 ? 'msg' : 'msgs'}</small></span></button>`;
    }).join('') : '<p class="hint">No recorded messages between the selected participants.</p>'}</section>
  </div>`;

  return `<div class="desktop-collaboration"><svg class="collaboration-graph ${large ? 'large' : ''} ${hasSelection ? 'has-selection' : ''}" viewBox="0 0 ${width} ${height}" role="group" aria-label="Recorded collaboration graph">${defs}${fieldBackdrop}${edgeMarkup}${nodeMarkup}</svg><div class="map-readout" id="map-readout" data-default-readout="${esc(defaultReadout)}" aria-live="polite">${esc(defaultReadout)}</div></div>${compact}`;
}

function exchangeMatrix(snapshotOverride = null) {
  const snapshot = snapshotOverride || state.snapshot;
  const scope = collaborationScope(snapshot);
  const participants = scope.participants;
  if (!participants.length) return graph(false, snapshot);
  const edgeMap = new Map();
  let maxCount = 0;
  for (const edge of scope.edges) {
    const key = `${edge.from}::${edge.to}`;
    const value = Number(edge.count) || 0;
    edgeMap.set(key, edge);
    if (value > maxCount) maxCount = value;
  }
  const colTotals = new Map(participants.map(p => [p.id, 0]));
  let defaultReadout = scope.isFiltered
    ? 'Showing exchanges involving matching participants; — marks pairs outside the active filter.'
    : 'Hover or select any matrix cell to inspect directed exchanges between sender and recipient.';
  const rows = participants.map(sender => {
    let rowTotal = 0;
    const cells = participants.map(recipient => {
      const inScope = !scope.isFiltered || scope.matchedIds.has(sender.id) || scope.matchedIds.has(recipient.id);
      if (!inScope) {
        return `<td class="matrix-out-of-scope" data-row="${esc(sender.id)}" data-col="${esc(recipient.id)}" data-readout="${esc(`${person(sender.id)} → ${person(recipient.id)} · Outside active participant filter`)}" aria-label="Outside active participant filter" title="Outside active participant filter">—</td>`;
      }
      const edge = edgeMap.get(`${sender.id}::${recipient.id}`);
      const value = edge ? Number(edge.count) || 0 : 0;
      rowTotal += value;
      colTotals.set(recipient.id, (colTotals.get(recipient.id) || 0) + value);
      if (sender.id === recipient.id && !value) {
        return `<td class="matrix-self" data-row="${esc(sender.id)}" data-col="${esc(recipient.id)}" data-readout="${esc(`${person(sender.id)} · No self-directed messages recorded`)}" aria-label="Same participant">·</td>`;
      }
      if (!value) {
        return `<td class="matrix-zero" data-row="${esc(sender.id)}" data-col="${esc(recipient.id)}" data-readout="${esc(`${person(sender.id)} → ${person(recipient.id)} · 0 recorded messages`)}">0</td>`;
      }
      const heat = Math.min(4, Math.max(1, Math.ceil((value / Math.max(1, maxCount)) * 4)));
      const selected = state.selection?.type === 'exchange' && state.selection.from === sender.id && state.selection.to === recipient.id;
      const cellReadout = `${person(sender.id)} → ${person(recipient.id)} · ${count(value)} recorded ${value === 1 ? 'message' : 'messages'} · Click to inspect exchange`;
      if (selected) defaultReadout = cellReadout;
      return `<td data-row="${esc(sender.id)}" data-col="${esc(recipient.id)}"><button type="button" class="matrix-cell heat-${heat} ${agentSlot(sender.id)} ${selected ? 'selected' : ''}" data-action="exchange" data-from="${esc(sender.id)}" data-to="${esc(recipient.id)}" data-readout="${esc(cellReadout)}" title="${esc(person(sender.id))} → ${esc(person(recipient.id))}: ${esc(count(value))} recorded messages">${esc(count(value))}</button></td>`;
    }).join('');
    return `<tr data-row="${esc(sender.id)}"><th scope="row"><button type="button" class="matrix-peer ${scope.isFiltered && !scope.matchedIds.has(sender.id) ? 'context-peer' : ''}" data-action="participant" data-id="${esc(sender.id)}">${avatar(sender.id)}<span>${esc(person(sender.id))}</span></button></th>${cells}<td class="matrix-total">${esc(count(rowTotal))}</td></tr>`;
  }).join('');
  const grandTotal = [...colTotals.values()].reduce((sum, n) => sum + n, 0);
  const totalTitle = scope.isFiltered ? ' title="Totals count only pairs involving matching participants"' : '';
  return `<div class="exchange-matrix-wrap">
    <div class="matrix-scale-bar">
      <span class="matrix-scale-legend" aria-label="Exchange volume scale from low to high">
        <span>Low</span>
        <span class="matrix-scale-steps" aria-hidden="true">
          <span class="matrix-scale-swatch heat-1"></span>
          <span class="matrix-scale-swatch heat-2"></span>
          <span class="matrix-scale-swatch heat-3"></span>
          <span class="matrix-scale-swatch heat-4"></span>
        </span>
        <span>High</span>
      </span>
      <span>${scope.isFiltered ? '— marks pairs outside the active filter' : 'Hover row and column to compare pairwise flow'}</span>
    </div>
    <table class="exchange-matrix"><thead><tr><th scope="col">From ↓ / To →</th>${participants.map(p => `<th scope="col" data-col="${esc(p.id)}"><span class="matrix-col-head ${scope.isFiltered && !scope.matchedIds.has(p.id) ? 'context-peer' : ''}"><span class="legend-dot ${agentSlot(p.id)}" aria-hidden="true"></span>${esc(person(p.id))}</span></th>`).join('')}<th scope="col" class="matrix-total-head"${totalTitle}>Sent</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th scope="row"${totalTitle}>Received</th>${participants.map(p => `<td class="matrix-total" data-col="${esc(p.id)}">${esc(count(colTotals.get(p.id)))}</td>`).join('')}<td class="matrix-total grand">${esc(count(grandTotal))}</td></tr></tfoot></table>
  </div><div class="map-readout" data-default-readout="${esc(defaultReadout)}" aria-live="polite">${esc(defaultReadout)}</div>`;
}

function mapPanel(large = false) {
  const snapshot = state.snapshot;
  const scope = collaborationScope(snapshot);
  const allExchanges = snapshot.exchanges || [];
  const bridgeReady = snapshot.sources?.bridge?.status === 'ready';
  const totalCount = bridgeReady ? allExchanges.reduce((sum, item) => sum + (item.count || 0), 0) : null;
  const visibleCount = bridgeReady ? scope.edges.reduce((sum, item) => sum + (item.count || 0), 0) : null;
  const participants = scope.participants;
  const attentionMap = attentionByParticipant(snapshot);
  const hasAttention = participants.some(p => (attentionMap.get(p.id) || 0) > 0);
  const legendItems = participants.slice(0, 6).map(p => `<span class="legend-entry"><span class="legend-dot ${agentSlot(p.id)}" aria-hidden="true"></span>${esc(person(p.id))}</span>`).join('');
  const isMatrix = state.mapLayout === 'matrix';
  const footerCount = scope.isFiltered && bridgeReady
    ? `${count(visibleCount)} in view of ${count(totalCount)} recorded exchanges`
    : `${count(totalCount)} recorded exchanges`;
  return `<section class="map-panel">
    <div class="map-header">
      <div class="map-heading-copy">
        <h2>Collaboration field</h2>
        <p>${isMatrix ? 'Rows show senders, columns show recipients; intensity scales across four volume tiers.' : 'Line thickness encodes recorded message volume; outer rings show open task share.'}</p>
      </div>
      <div class="map-controls">
        <div class="segmented" role="group" aria-label="Collaboration display">
          <button type="button" data-action="map-layout" data-layout="graph" class="${state.mapLayout === 'graph' ? 'active' : ''}" aria-pressed="${state.mapLayout === 'graph'}">${icon('map')}<span>Graph</span></button>
          <button type="button" data-action="map-layout" data-layout="matrix" class="${state.mapLayout === 'matrix' ? 'active' : ''}" aria-pressed="${state.mapLayout === 'matrix'}">${icon('matrix')}<span>Matrix</span></button>
        </div>
      </div>
    </div>
    ${legendItems ? `<div class="map-legend" aria-label="Participant color key">${legendItems}${!isMatrix ? '<span class="legend-entry muted desktop-only"><span class="legend-ring" aria-hidden="true"></span>Open task arc</span>' : ''}${!isMatrix && hasAttention ? '<span class="legend-entry muted"><span class="legend-alert-dot" aria-hidden="true">!</span>Needs attention</span>' : ''}</div>` : ''}
    ${isMatrix ? exchangeMatrix() : graph(large)}
    <div class="map-footer">
      <span>${icon('info')} ${isMatrix ? 'Cells count directed messages from row sender to column recipient.' : 'Arrows show sender to recipient direction; numbers count recorded messages.'}</span>
      <button type="button" class="text-button inspector-default-trigger" data-action="project">Project context</button>
      <span class="tabular">${footerCount}</span>
    </div>
  </section>`;
}

function phaseCompositionMarkup(tasks, { filteredNote = false } = {}) {
  if (!tasks || !tasks.length) return '';
  const preferredOrder = ['completed','in_progress','awaiting_review','awaiting_revision','ready','pending_preflight'];
  const groups = new Map();
  for (const task of tasks) {
    const key = task.phase || task.status || 'unknown';
    const segTone = key === 'ready' ? 'ready' : tone(key);
    if (!groups.has(key)) groups.set(key, { key, label: taskPhase(task), count: 0, tone: segTone });
    groups.get(key).count += 1;
  }
  const entries = [...groups.values()].sort((a, b) => {
    const ia = preferredOrder.indexOf(a.key), ib = preferredOrder.indexOf(b.key);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return b.count - a.count;
  });
  const total = tasks.length;
  const barWidth = 600, gap = 3;
  const usable = Math.max(40, barWidth - gap * Math.max(0, entries.length - 1));
  let cursorX = 0;
  const hasSelection = Boolean(state.phase);
  const segments = entries.map((entry, idx) => {
    const remaining = barWidth - cursorX - gap * (entries.length - 1 - idx);
    const w = idx === entries.length - 1 ? Math.max(6, remaining) : Math.max(8, Math.min(remaining - 6 * (entries.length - 1 - idx), Math.round((entry.count / total) * usable)));
    const x = cursorX;
    cursorX += w + gap;
    const selected = state.phase === entry.key;
    return `<rect class="phase-segment ${entry.tone} ${selected ? 'is-selected' : ''}" x="${x}" y="0" width="${Math.max(4, w)}" height="12" rx="3" role="button" tabindex="0" data-action="phase-filter" data-phase="${esc(entry.key)}" aria-pressed="${selected}" aria-label="Filter by ${esc(entry.label)}: ${esc(entry.count)} of ${esc(total)} tasks"><title>${esc(entry.label)}: ${esc(entry.count)} of ${esc(total)} tasks</title></rect>`;
  }).join('');
  return `<section class="phase-strip" aria-label="Task phase distribution">
    <div class="phase-strip-head">
      <h2>Task phase flow</h2>
      <span class="phase-total tabular">${count(total)} ${total === 1 ? 'task' : 'tasks'}${filteredNote ? ' loaded' : ' in view'}</span>
    </div>
    <svg class="phase-bar-svg ${hasSelection ? 'has-selection' : ''}" viewBox="0 0 ${barWidth} 12" preserveAspectRatio="none" role="group" aria-label="Proportional breakdown of tasks by recorded phase">${segments}</svg>
    <div class="phase-legend">${entries.map(entry => `<button type="button" class="phase-chip ${entry.tone} ${state.phase === entry.key ? 'active' : ''}" data-action="phase-filter" data-phase="${esc(entry.key)}" aria-pressed="${state.phase === entry.key}"><span class="phase-swatch ${entry.tone}" aria-hidden="true"></span><span>${esc(entry.label)}</span><strong class="tabular">${count(entry.count)}</strong></button>`).join('')}${state.phase && entries.length === 1 ? '<button type="button" class="phase-chip reset" data-action="phase-filter" data-phase="">Show all phases</button>' : ''}</div>
  </section>`;
}

function runtimeTelemetryMarkup(snapshot) {
  const healthOverall = snapshot.health?.overall || 'idle';
  const components = snapshot.health?.components || [];
  const slots = snapshot.slots || {};
  const hasSlotStats = slots.maxWorkers !== null && slots.maxWorkers !== undefined && slots.inFlightRoutes !== null && slots.inFlightRoutes !== undefined;
  const maxWorkers = hasSlotStats ? Math.max(1, Number(slots.maxWorkers)) : null;
  const inFlight = hasSlotStats ? Math.max(0, Math.min(maxWorkers, Number(slots.inFlightRoutes))) : null;
  const reserved = slots.humanReservedSlots != null ? Math.max(0, Number(slots.humanReservedSlots)) : 0;
  const queueDepth = snapshot.effects?.queueDepth;
  const visibleSlots = hasSlotStats ? Math.min(maxWorkers, 12) : 0;
  const slotBlocks = hasSlotStats
    ? Array.from({ length: visibleSlots }, (_, idx) => `<span class="slot-cell ${idx < inFlight ? 'busy' : 'free'}" aria-hidden="true"></span>`).join('')
      + (maxWorkers > 12 ? `<span class="slot-overflow">+${maxWorkers - 12}</span>` : '')
      + (reserved > 0 ? `<span class="slot-divider" aria-hidden="true"></span>` + Array.from({ length: Math.min(reserved, 3) }, () => '<span class="slot-cell reserved" title="Reserved human-priority slot" aria-hidden="true"></span>').join('') : '')
    : '';
  const slotReadout = hasSlotStats ? `${count(inFlight)}/${count(maxWorkers)}${reserved ? ` +${count(reserved)} human` : ''}` : '—';
  const componentChips = components.length
    ? components.map(comp => `<span class="component-status ${tone(comp.status)}" title="${esc(comp.detail || label(comp.status))}"><span class="component-dot" aria-hidden="true"></span>${esc(label(comp.component))}</span>`).join('')
    : `<span class="component-status ${tone(healthOverall)}"><span class="component-dot" aria-hidden="true"></span>Health: ${esc(label(healthOverall))}</span>`;
  return `<div class="telemetry-bar" aria-label="Runtime health and worker slot load">
    <div class="telemetry-group"><span class="telemetry-label">Runtime</span><div class="component-list">${componentChips}</div></div>
    <div class="telemetry-group"><span class="telemetry-label">Worker slots</span><div class="slot-meter" aria-label="${hasSlotStats ? `${count(inFlight)} of ${count(maxWorkers)} active, plus ${count(reserved)} human reserved` : 'Worker slot load unavailable'}">${slotBlocks}<span class="slot-readout tabular">${slotReadout}</span></div></div>
    <div class="telemetry-group"><span class="telemetry-label">Effects queue</span><strong class="telemetry-value tabular">${count(queueDepth)}</strong></div>
  </div>`;
}

function miniTask(task) {
  const modeTag = task.workMode ? `<span class="meta-tag">${esc(label(task.workMode))} run</span>` : '';
  return `<button type="button" class="task-mini ${state.selection?.type === 'task' && state.selection.id === task.id ? 'selected' : ''}" data-action="task" data-id="${esc(task.id)}">
    <span class="task-state-icon ${tone(task.phase || task.status)}">${icon(task.status === 'completed' ? 'check' : 'tasks')}</span>
    <div class="task-mini-content">
      <h3>${esc(task.title || 'Untitled task')}</h3>
      <div class="mini-meta">${avatar(task.assignedTo)}<span>${esc(person(task.assignedTo))}</span>${badge(task.phase || task.status, taskPhase(task))}${modeTag}</div>
    </div>
  </button>`;
}
function miniEvidence(item) {
  const depCount = item.dependsOn?.length || 0;
  return `<button type="button" class="evidence-mini ${state.selection?.type === 'evidence' && String(state.selection.id) === String(item.id) ? 'selected' : ''}" data-action="evidence" data-id="${esc(item.id)}">
    <span class="evidence-symbol ${tone(item.claimStatus || item.recordState)}">${icon('evidence')}</span>
    <div class="evidence-mini-content">
      <h3>${esc(item.title)}</h3>
      <p>${esc(label(item.kind))} · ${esc(label(item.claimStatus || item.recordState))}${depCount ? ` · ${depCount} ${depCount === 1 ? 'dependency' : 'dependencies'}` : ''}</p>
    </div>
  </button>`;
}
function attentionStageTitle(stage) {
  return ({
    'person/delivery_failed': 'Delivery circuit open',
    'person/permission_delta': 'Permission or scope escalation',
    'person/answer': 'Needs human answer',
    'person/stall_detected': 'Watchdog anti-spin alert',
    'person/review': 'Awaiting review',
    'observe/would_dispatch': 'Shadow router proposal',
  })[stage] || label(stage);
}
function attentionPanelMarkup(snapshot) {
  if (snapshot.sources?.bridge?.status !== 'ready') return '';
  const items = snapshot.attention || [];
  if (!items.length) {
    return `<section class="attention-quiet" aria-label="Needs human attention">
      <div class="attention-quiet-row">
        <div class="attention-quiet-copy"><span class="attention-check" aria-hidden="true">${icon('check')}</span><div><strong>Quiet by default</strong><span>No human intervention required right now.</span></div></div>
      </div>
      ${runtimeTelemetryMarkup(snapshot)}
    </section>`;
  }
  return `<section class="attention-panel" aria-label="Needs human attention">
    <div class="attention-header">
      <div>
        <h2>Needs human attention <span class="section-number tabular">${count(items.length)}</span></h2>
        <p>Escalations, delivery circuit breakers, and shadow router proposals prioritized ahead of routine activity.</p>
      </div>
    </div>
    ${runtimeTelemetryMarkup(snapshot)}
    <div class="attention-list">${items.slice(0, 8).map(item => `<article class="attention-card ${esc(item.severity || 'warning')}">
      <div class="attention-card-top">${badge(item.severity === 'error' ? 'failed' : item.stage === 'observe/would_dispatch' ? 'dispatch' : 'review', attentionStageTitle(item.stage))}<span class="attention-reason">${esc(item.reasonCode || '')}</span>${item.createdAt ? time(item.createdAt) : ''}</div>
      <h3>${esc(item.title || item.taskId || 'Attention item')}</h3>
      <p>${esc(item.preview || 'Inspect record details.')}</p>
      <div class="attention-actions">${(item.actions || []).includes('approve_dispatch') && item.decisionId ? `<button type="button" class="button primary small" data-action="approve-decision" data-id="${esc(item.decisionId)}">${icon('play')}Approve dispatch</button>` : ''}${(item.actions || []).includes('retry_delivery') && item.taskId ? `<button type="button" class="button primary small" data-action="retry-delivery" data-id="${esc(item.taskId)}">${icon('refresh')}Retry delivery</button>` : ''}${(item.actions || []).includes('answer_and_resume') && item.taskId ? `<button type="button" class="button quiet small" data-action="answer-attention" data-id="${esc(item.taskId)}">${icon('send')}Answer &amp; resume</button>` : ''}${item.taskId ? `<button type="button" class="text-button" data-action="task" data-id="${esc(item.taskId)}">Inspect task</button>` : ''}</div>
    </article>`).join('')}</div>
  </section>`;
}

function renderOverview() {
  const snapshot = state.snapshot, totals = snapshot.totals || {};
  const matchingTasks = (snapshot.recentTasks || []).filter(taskMatches);
  const tasks = matchingTasks.slice(0, 5);
  const evidence = (snapshot.recentEvidence || []).filter(evidenceMatches).slice(0, 5);
  const events = filteredActivity(snapshot.recentActivity || []).slice(0, 4);
  const summaryCards = [
    ['tasks','tasks','Tasks','Recorded assignments','#tasks'],
    ['message','messages','Messages','Recorded exchanges','#activity'],
    ['patch','patches','Artifacts','Submitted patches','#activity'],
    ['evidence','memoryRecords','Evidence','Memory records','#evidence']
  ].map(([symbol,key,title,subtitle,href]) => `<a class="summary-item" href="${href}"><span class="metric-label">${icon(symbol)}<span>${title}</span></span><strong title="${totals[key]==null?'Source unavailable':`${totals[key]} records`}">${count(totals[key])}</strong><small>${subtitle}</small></a>`).join('');

  $('#content').innerHTML = `${attentionPanelMarkup(snapshot)}
    <section class="summary-strip" aria-label="Workspace record totals">${summaryCards}</section>
    ${phaseCompositionMarkup((snapshot.recentTasks || []).filter(task => (!state.query || [task.id,task.title,task.promptPreview,task.assignedTo,task.role].some(v=>String(v||'').toLowerCase().includes(state.query.toLowerCase()))) && (!state.agent || task.assignedTo === state.agent || task.fromAgent === state.agent)))}
    ${mapPanel()}
    <div class="overview-columns">
      <section class="surface-section">
        <div class="section-heading"><div><h2>Work in focus <span class="section-number tabular">${count(matchingTasks.length)}</span></h2><p>Recent task records${snapshot.truncated?.tasks ? ' · snapshot is bounded' : ''}</p></div><a class="text-button" href="#tasks">All tasks</a></div>
        ${tasks.length ? tasks.map(miniTask).join('') : '<p class="hint">No matching recent tasks. Open all tasks to search the full record.</p>'}
      </section>
      <section class="surface-section">
        <div class="section-heading"><div><h2>Research evidence</h2><p>Claims with context, not automatic acceptance</p></div><a class="text-button" href="#evidence">All evidence</a></div>
        ${evidence.length ? evidence.map(miniEvidence).join('') : '<p class="hint">No matching recent memory records. Inspect source availability in project context.</p>'}
      </section>
    </div>
    <section class="surface-section activity-preview">
      <div class="section-heading"><div><h2>Latest exchanges</h2><p>Recent messages, artifacts, and checks</p></div><a class="text-button" href="#activity">Full activity</a></div>
      ${events.length ? events.map(event => `<button type="button" class="activity-line" data-action="event" data-id="${esc(event.id)}" data-kind="${esc(event.kind)}" data-task="${esc(event.taskId)}"><span class="activity-icon ${tone(event.status || event.kind)}">${icon(event.kind)}</span><div class="activity-copy"><h3>${esc(event.title || label(event.kind))}</h3><p><span class="actor-inline"><span class="legend-dot ${agentSlot(event.actor)}" aria-hidden="true"></span>${esc(person(event.actor))}</span>${event.recipient ? ` → <span class="actor-inline"><span class="legend-dot ${agentSlot(event.recipient)}" aria-hidden="true"></span>${esc(person(event.recipient))}</span>` : ''} · ${esc(event.taskId || 'Unlinked record')}</p></div>${time(event.createdAt)}</button>`).join('') : '<p class="hint">No matching activity in the latest snapshot.</p>'}
    </section>`;
}

function renderMap() {
  const scope = collaborationScope(state.snapshot);
  const participants = filteredParticipants(state.snapshot);
  const exchanges = scope.edges;
  const maxEx = Math.max(1, ...exchanges.map(e => Number(e.count) || 0));
  $('#content').innerHTML = `${mapPanel(true)}
    <div class="participant-grid">${participants.map(item => {
      const hasTotal = item.taskCount !== null && item.taskCount !== undefined;
      const hasActive = item.activeTaskCount !== null && item.activeTaskCount !== undefined;
      const total = hasTotal ? Number(item.taskCount) : null;
      const active = hasActive ? Number(item.activeTaskCount) : null;
      const pct = total && active != null ? Math.min(100, Math.round((active / total) * 100)) : 0;
      return `<button type="button" class="participant-card ${state.selection?.type === 'participant' && state.selection.id === item.id ? 'selected' : ''}" data-action="participant" data-id="${esc(item.id)}">
        <div class="participant-card-top">${avatar(item.id, true)}<div class="participant-card-head"><h3>${esc(person(item.id))}</h3><p>${esc((item.roles || []).map(label).join(' · ') || 'Role not recorded')}</p></div></div>
        <div class="participant-load">
          <svg class="load-bar-svg" viewBox="0 0 200 6" preserveAspectRatio="none" aria-hidden="true"><rect class="load-track" x="0" y="0" width="200" height="6" rx="3"/><rect class="load-fill ${agentSlot(item.id)}" x="0" y="0" width="${Math.round(pct * 2)}" height="6" rx="3"/></svg>
          <div class="participant-stats"><span class="tabular">${count(total)} tasks · ${count(active)} open</span><span>Last ${esc(relativeDate(item.lastRecordedAt).toLowerCase())}</span></div>
        </div>
      </button>`;
    }).join('')}</div>
    <div class="model-note">Participant identity comes from project records. Requested and reported models are shown separately in task details. A recent timestamp does not establish that a session is online.</div>
    <section class="surface-section connection-list">
      <div class="section-heading"><div><h2>Recorded routes of conversation</h2><p>Select any route to inspect its recorded messages</p></div></div>
      ${exchanges.length ? exchanges.map(edge => {
        const barW = Math.max(14, Math.round(((Number(edge.count) || 0) / maxEx) * 140));
        return `<button type="button" class="connection-row ${state.selection?.type === 'exchange' && state.selection.from === edge.from && state.selection.to === edge.to ? 'selected' : ''}" data-action="exchange" data-from="${esc(edge.from)}" data-to="${esc(edge.to)}">
          <span class="connection-peer">${avatar(edge.from)}<strong>${esc(person(edge.from))}</strong></span>
          <span class="connection-arrow">${icon('arrow')}</span>
          <span class="connection-peer">${avatar(edge.to)}<strong>${esc(person(edge.to))}</strong></span>
          <svg class="route-bar-svg" viewBox="0 0 140 8" aria-hidden="true"><rect class="route-bar-fill ${agentSlot(edge.from)}" x="0" y="1" width="${barW}" height="6" rx="3"/></svg>
          <span class="connection-count tabular">${count(edge.count)} ${edge.count === 1 ? 'message' : 'messages'}</span>
        </button>`;
      }).join('') : '<p class="hint">No recorded exchanges for this selection.</p>'}
    </section>`;
}

function pagination() {
  return state.hasMore ? '<div class="pagination"><button type="button" class="button quiet" data-action="load-more">Load more records</button><p class="hint">Additional records are fetched from the selected project.</p></div>' : '';
}

function renderTasks() {
  const tasks = state.items;
  let body;
  if (!tasks.length) {
    body = emptyMarkup('A question starts the work', state.query || state.agent || state.phase ? 'No tasks match these filters. Clear the filters to see the workspace.' : 'Create a task with a clear question, an owner, and an explicit scope. Dispatch is a separate action.', state.query || state.agent || state.phase ? 'clear' : 'create', state.query || state.agent || state.phase ? 'Clear filters' : 'Create task', 'tasks');
  } else if (state.taskLayout === 'list') {
    body = `<div class="task-table"><table><thead><tr><th scope="col">Task</th><th scope="col">Owner</th><th scope="col">Phase</th><th scope="col">Updated</th></tr></thead><tbody>${tasks.map(task => `<tr class="${state.selection?.type === 'task' && state.selection.id === task.id ? 'selected' : ''}" data-task-row="${esc(task.id)}">
      <td>
        <button type="button" class="task-title-button" data-action="task" data-id="${esc(task.id)}">${esc(task.title || 'Untitled task')}</button>
        <div class="task-id"><span class="mono-id">${esc(task.id)}</span>${task.role ? ` · ${esc(label(task.role))}` : ''}${task.workMode ? ` · ${esc(label(task.workMode))} run` : ''}${task.isolationProfile && task.isolationProfile !== 'shared' ? ` · ${esc(label(task.isolationProfile))}` : ''}</div>
      </td>
      <td><div class="participant-cell">${avatar(task.assignedTo)}<span>${esc(person(task.assignedTo))}</span></div></td>
      <td>${badge(task.phase || task.status, taskPhase(task))}</td>
      <td class="task-date tabular">${time(task.updatedAt)}</td>
    </tr>`).join('')}</tbody></table></div>`;
  } else {
    const phases = [...new Set(tasks.map(task => task.phase || task.status || 'unknown'))];
    body = `<div class="kanban" aria-label="Task board, grouped by recorded phase">${phases.map(phase => {
      const colTasks = tasks.filter(task => (task.phase || task.status || 'unknown') === phase);
      const colLabel = colTasks[0]?.phaseLabel || label(phase);
      return `<section class="kanban-column ${tone(phase)}">
        <header class="kanban-col-head"><h3>${esc(colLabel)}</h3><span class="tabular">${colTasks.length}</span></header>
        <div class="kanban-cards">${colTasks.map(task => `<button type="button" class="kanban-card ${state.selection?.type === 'task' && state.selection.id === task.id ? 'selected' : ''}" data-action="task" data-id="${esc(task.id)}">
          <div class="kanban-card-top"><span class="priority-tag ${tone(task.priority)}">${esc(label(task.priority))} priority</span>${task.workMode ? `<span class="meta-tag">${esc(label(task.workMode))}</span>` : ''}</div>
          <h4>${esc(task.title || 'Untitled task')}</h4>
          <div class="card-bottom"><span class="participant-cell">${avatar(task.assignedTo)}<span>${esc(person(task.assignedTo))}</span></span><span class="mono-id">${esc(task.id)}</span></div>
        </button>`).join('')}</div>
      </section>`;
    }).join('')}</div>`;
  }
  const canShowCompletePhases = Boolean(state.phase && state.snapshot?.truncated?.tasks === 0 && !state.hasMore);
  const phaseTasks = canShowCompletePhases
    ? (state.snapshot.recentTasks || []).filter(task => (!state.query || [task.id,task.title,task.promptPreview,task.assignedTo,task.role,task.workMode].some(v => String(v || '').toLowerCase().includes(state.query.toLowerCase()))) && (!state.agent || task.assignedTo === state.agent || task.fromAgent === state.agent))
    : tasks;
  $('#content').innerHTML = `${phaseCompositionMarkup(phaseTasks, { filteredNote: !canShowCompletePhases })}
    <div class="toolbar"><p class="tabular">${count(tasks.length)} loaded task records${state.hasMore ? ' · more available' : ''}</p><div class="segmented" role="group" aria-label="Task layout"><button type="button" data-action="layout" data-layout="list" class="${state.taskLayout === 'list' ? 'active' : ''}" aria-pressed="${state.taskLayout === 'list'}">${icon('list')}<span>List</span></button><button type="button" data-action="layout" data-layout="board" class="${state.taskLayout === 'board' ? 'active' : ''}" aria-pressed="${state.taskLayout === 'board'}">${icon('board')}<span>Board</span></button></div></div>
    ${body}${pagination()}
    <p class="hint">Task completion records execution state. Scientific acceptance requires the corresponding evidence and review.</p>`;
}

function computeLineageLayers(items) {
  const byId = new Map(items.map(item => [String(item.id), item]));
  const depth = new Map();
  const visiting = new Set();
  function resolve(id) {
    const key = String(id);
    if (depth.has(key)) return depth.get(key);
    if (visiting.has(key)) return 0;
    visiting.add(key);
    const item = byId.get(key);
    const deps = (item?.dependsOn || []).map(String).filter(dep => byId.has(dep) && dep !== key);
    const value = deps.length ? Math.max(...deps.map(resolve)) + 1 : 0;
    visiting.delete(key);
    depth.set(key, value);
    return value;
  }
  for (const item of items) resolve(item.id);
  const columns = new Map();
  for (const item of items) {
    const col = depth.get(String(item.id)) || 0;
    if (!columns.has(col)) columns.set(col, []);
    columns.get(col).push(item);
  }
  return { byId, depth, columns: [...columns.entries()].sort((a, b) => a[0] - b[0]).map(([, list]) => list) };
}
function evidenceChainSets(items, selectedId) {
  const upstream = new Set(), downstream = new Set();
  if (selectedId == null) return { upstream, downstream };
  const target = String(selectedId);
  const byId = new Map(items.map(item => [String(item.id), item]));
  const childrenOf = new Map();
  for (const item of items) {
    for (const dep of item.dependsOn || []) {
      const key = String(dep);
      if (!childrenOf.has(key)) childrenOf.set(key, []);
      childrenOf.get(key).push(String(item.id));
    }
  }
  const walkUp = id => {
    const item = byId.get(id);
    for (const dep of item?.dependsOn || []) {
      const k = String(dep);
      if (k !== target && !upstream.has(k) && byId.has(k)) { upstream.add(k); walkUp(k); }
    }
  };
  const walkDown = id => {
    for (const child of childrenOf.get(id) || []) {
      if (child !== target && !downstream.has(child)) { downstream.add(child); walkDown(child); }
    }
  };
  walkUp(target);
  walkDown(target);
  return { upstream, downstream };
}
function evidenceLineageMarkup(items) {
  if (!items.length) return '';
  const { byId, columns } = computeLineageLayers(items);
  const nodeW = 224, nodeH = 84, gapX = 56, gapY = 24, padX = 36;
  const maxRows = Math.max(1, ...columns.map(col => col.length));
  const coreH = maxRows * nodeH + Math.max(0, maxRows - 1) * gapY;

  // Pre-scan skip-column & back edges so outer bypass corridors have guaranteed clearance.
  const colIndex = new Map();
  columns.forEach((col, cIdx) => { col.forEach(item => colIndex.set(String(item.id), cIdx)); });
  let externalDeps = 0, topBypassCount = 0, bottomBypassCount = 0;
  const edgeSpecs = [];
  for (const item of items) {
    const toId = String(item.id);
    for (const dep of new Set((item.dependsOn || []).map(String))) {
      const fromId = dep;
      if (!byId.has(fromId)) { externalDeps++; continue; }
      const fromCol = colIndex.get(fromId), toCol = colIndex.get(toId);
      edgeSpecs.push({ fromId, toId, fromCol, toCol });
    }
  }
  const preliminaryTop = 28;
  const prelimPos = new Map();
  columns.forEach((col, cIdx) => {
    const colH = col.length * nodeH + Math.max(0, col.length - 1) * gapY;
    const offsetY = preliminaryTop + Math.round((coreH - colH) / 2);
    col.forEach((item, rIdx) => {
      prelimPos.set(String(item.id), { col: cIdx, row: rIdx, x: padX + cIdx * (nodeW + gapX), y: offsetY + rIdx * (nodeH + gapY), item });
    });
  });
  const prelimBlocked = spec => {
    if (spec.toCol <= spec.fromCol) return true;
    if (spec.toCol === spec.fromCol + 1) return false;
    const f = prelimPos.get(spec.fromId), t = prelimPos.get(spec.toId);
    const sx = f.x + nodeW, sy = f.y + Math.round(nodeH / 2);
    const ex = t.x - 4, ey = t.y + Math.round(nodeH / 2);
    const midX = Math.round((sx + ex) / 2);
    const samples = Math.max(24, (spec.toCol - spec.fromCol) * 16);
    for (let step = 1; step < samples; step++) {
      const p = step / samples, u = 1 - p;
      const px = u ** 3 * sx + 3 * u ** 2 * p * midX + 3 * u * p ** 2 * midX + p ** 3 * ex;
      const py = u ** 3 * sy + 3 * u ** 2 * p * sy + 3 * u * p ** 2 * ey + p ** 3 * ey;
      for (let c = spec.fromCol + 1; c < spec.toCol; c++) {
        for (const midItem of columns[c]) {
          const mp = prelimPos.get(String(midItem.id));
          if (px >= mp.x - 8 && px <= mp.x + nodeW + 8 && py >= mp.y - 8 && py <= mp.y + nodeH + 8) return true;
        }
      }
    }
    return false;
  };
  const midCoreY = preliminaryTop + Math.round(coreH / 2);
  for (const spec of edgeSpecs) {
    if (!prelimBlocked(spec)) continue;
    const f = prelimPos.get(spec.fromId), t = prelimPos.get(spec.toId);
    const avgY = (f.y + t.y + nodeH) / 2;
    if (spec.toCol > spec.fromCol && avgY < midCoreY) { spec.bypass = 'top'; spec.lane = topBypassCount++; }
    else { spec.bypass = 'bottom'; spec.lane = bottomBypassCount++; }
  }

  const padTop = 24 + (topBypassCount ? topBypassCount * 14 + 22 : 0);
  const padBottom = 24 + (bottomBypassCount ? bottomBypassCount * 14 + 22 : 0);
  const width = padX * 2 + columns.length * nodeW + Math.max(0, columns.length - 1) * gapX;
  const height = padTop + coreH + padBottom;
  const pos = new Map();
  columns.forEach((col, cIdx) => {
    const colH = col.length * nodeH + Math.max(0, col.length - 1) * gapY;
    const offsetY = padTop + Math.round((coreH - colH) / 2);
    col.forEach((item, rIdx) => {
      pos.set(String(item.id), { col: cIdx, row: rIdx, x: padX + cIdx * (nodeW + gapX), y: offsetY + rIdx * (nodeH + gapY), item });
    });
  });

  const rawSelectedId = state.selection?.type === 'evidence' ? String(state.selection.id) : null;
  const selectedId = rawSelectedId && byId.has(rawSelectedId) ? rawSelectedId : null;
  const { upstream, downstream } = evidenceChainSets(items, selectedId);
  const upSet = selectedId ? new Set([selectedId, ...upstream]) : null;
  const downSet = selectedId ? new Set([selectedId, ...downstream]) : null;
  const topMinY = padTop;
  const bottomMaxY = padTop + coreH;

  const edges = edgeSpecs.map(spec => {
    const from = pos.get(spec.fromId), to = pos.get(spec.toId);
    const isUpEdge = Boolean(upSet && upSet.has(spec.fromId) && upSet.has(spec.toId));
    const isDownEdge = Boolean(downSet && downSet.has(spec.fromId) && downSet.has(spec.toId));
    const active = isUpEdge || isDownEdge;
    const edgeRole = isDownEdge && (!isUpEdge || spec.fromId === selectedId) ? 'chain-downstream' : isUpEdge ? 'chain-upstream' : '';
    const dimmed = Boolean(selectedId && !active);
    const backEdge = spec.toCol <= spec.fromCol;
    let d;
    if (backEdge) {
      const sx = from.x + nodeW, sy = from.y + nodeH - 18;
      const ex = to.x - 4, ey = to.y + nodeH - 18;
      const outX = from.x + nodeW + 18;
      const inX = to.x - 18;
      const laneY = bottomMaxY + 18 + (spec.lane || 0) * 14;
      d = orthogonalRoundedPath([[sx, sy], [outX, sy], [outX, laneY], [inX, laneY], [inX, ey], [ex, ey]], 8);
    } else if (spec.bypass === 'top') {
      const sx = from.x + nodeW, sy = from.y + 20;
      const ex = to.x - 4, ey = to.y + 20;
      const outX = from.x + nodeW + 18, inX = to.x - 18;
      const laneY = topMinY - 16 - (spec.lane || 0) * 14;
      d = orthogonalRoundedPath([[sx, sy], [outX, sy], [outX, laneY], [inX, laneY], [inX, ey], [ex, ey]], 8);
    } else if (spec.bypass === 'bottom') {
      const sx = from.x + nodeW, sy = from.y + nodeH - 20;
      const ex = to.x - 4, ey = to.y + nodeH - 20;
      const outX = from.x + nodeW + 18, inX = to.x - 18;
      const laneY = bottomMaxY + 16 + (spec.lane || 0) * 14;
      d = orthogonalRoundedPath([[sx, sy], [outX, sy], [outX, laneY], [inX, laneY], [inX, ey], [ex, ey]], 8);
    } else {
      const sx = from.x + nodeW, sy = from.y + Math.round(nodeH / 2);
      const ex = to.x - 4, ey = to.y + Math.round(nodeH / 2);
      const midX = Math.round((sx + ex) / 2);
      d = `M${sx},${sy} C${midX},${sy} ${midX},${ey} ${ex},${ey}`;
    }
    const markerUrl = `url(#lineage-arrow${active ? '-active' : ''})`;
    return `<path class="lineage-edge ${backEdge ? 'back-edge ' : ''}${active ? 'active ' : ''}${edgeRole ? edgeRole + ' ' : ''}${dimmed ? 'dimmed' : ''}" data-from="${esc(spec.fromId)}" data-to="${esc(spec.toId)}" data-default-marker="${markerUrl}" d="${d}" marker-end="${markerUrl}"/>`;
  });

  let defaultReadout = 'Select or hover any evidence record to trace its upstream dependencies and derived claims.';
  const nodes = [...pos.values()].map(({ x, y, item }) => {
    const idStr = String(item.id);
    const statusRaw = label(item.claimStatus || item.recordState);
    const statusFit = fitSvgText(statusRaw, 9.5);
    const metaRaw = `${label(item.kind)} · #${item.id}`;
    const metaFit = fitSvgText(metaRaw, Math.max(7.5, 22 - textUnits(statusFit) - 1.5));
    const statusTone = tone(item.claimStatus || item.recordState);
    const superseded = item.recordState === 'superseded' || item.claimStatus === 'refuted';
    const isSelected = selectedId === idStr;
    const isUp = Boolean(selectedId && upstream.has(idStr));
    const isDown = Boolean(selectedId && downstream.has(idStr));
    const roleCls = isSelected ? 'selected is-focus' : isUp ? 'is-upstream' : isDown ? 'is-downstream' : (selectedId ? 'dimmed' : '');
    const lines = wrapSvgLines(item.title, 24, 2);
    const missingDeps = (item.dependsOn || []).filter(dep => !byId.has(String(dep))).length;
    const nodeChain = evidenceChainSets(items, idStr);
    const chainSummary = `${nodeChain.upstream.size} upstream · ${nodeChain.downstream.size} downstream`;
    const readout = `${label(item.kind)} #${item.id} · ${item.title} · ${statusRaw} · ${chainSummary}${missingDeps ? ` (+${missingDeps} outside view)` : ''}`;
    if (isSelected) defaultReadout = readout;
    return `<g class="lineage-node ${statusTone} ${superseded ? 'superseded' : ''} ${roleCls}" role="button" tabindex="0" data-action="evidence" data-id="${esc(item.id)}" data-readout="${esc(readout)}" aria-label="${esc(readout)}" transform="translate(${x},${y})">
      <title>${esc(readout)}</title>
      <rect class="lineage-box" width="${nodeW}" height="${nodeH}" rx="8"/>
      <rect class="lineage-accent ${statusTone}" x="0" y="0" width="5" height="${nodeH}" rx="2"/>
      <text class="lineage-meta" x="14" y="21">${esc(metaFit)}</text>
      <text class="lineage-status ${statusTone}" x="${nodeW - 12}" y="21" text-anchor="end">${esc(statusFit)}</text>
      <text class="lineage-title" x="14" y="45">${lines.map((line, idx) => `<tspan x="14" dy="${idx === 0 ? 0 : 18}">${esc(line)}</tspan>`).join('')}</text>
    </g>`;
  }).join('');

  return `<div class="lineage-panel">
    <div class="lineage-scroll">
      <svg class="lineage-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="group" aria-label="Evidence dependency lineage">
        <defs>
          <marker id="lineage-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M1 1.5 8.5 5 1 8.5Z" class="lineage-arrow-head"/></marker>
          <marker id="lineage-arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M1 1.5 8.5 5 1 8.5Z" class="lineage-arrow-head active"/></marker>
        </defs>
        ${edges.join('')}${nodes}
      </svg>
    </div>
    <div class="lineage-readout" data-default-readout="${esc(defaultReadout)}" aria-live="polite">${esc(defaultReadout)}</div>
    <div class="lineage-footer">
      <span>${icon('info')} Arrows connect explicit recorded dependencies (dependsOn) from foundational records to derived claims.</span>
      <span class="lineage-key"><span><span class="lineage-key-swatch upstream" aria-hidden="true"></span>Upstream foundation</span><span><span class="lineage-key-swatch" aria-hidden="true"></span>Derived claim</span></span>
      <span class="tabular">${count(edges.length)} recorded links across ${count(items.length)} records${externalDeps ? ` · ${count(externalDeps)} outside current view` : ''}</span>
    </div>
  </div>`;
}

function renderEvidence() {
  const kinds = [...new Set(state.items.map(item => item.kind).filter(Boolean))];
  const items = state.items;
  const citedBy = new Map();
  for (const item of items) {
    for (const dep of item.dependsOn || []) {
      const k = String(dep);
      citedBy.set(k, (citedBy.get(k) || 0) + 1);
    }
  }
  const body = !items.length
    ? emptyMarkup('No evidence records here', state.query || state.kind || state.recordState ? 'No memory records match these filters.' : 'Initialize research memory using the project’s memory workflow, then refresh. Check project sources for missing or unreadable records.', state.query || state.kind || state.recordState ? 'clear' : 'project', state.query || state.kind || state.recordState ? 'Clear filters' : 'Inspect project sources', 'evidence')
    : state.evidenceLayout === 'lineage'
      ? evidenceLineageMarkup(items)
      : `<div class="evidence-grid">${items.map(item => {
          const deps = item.dependsOn?.length || 0;
          const refs = citedBy.get(String(item.id)) || 0;
          return `<button type="button" class="evidence-card ${item.recordState === 'superseded' ? 'superseded' : ''} ${String(state.selection?.id) === String(item.id) && state.selection?.type === 'evidence' ? 'selected' : ''}" data-action="evidence" data-id="${esc(item.id)}">
            <div class="evidence-card-top"><span class="evidence-kind">${icon('evidence')}<span>${esc(label(item.kind))} · #${esc(item.id)}</span></span>${badge(item.claimStatus || item.recordState)}</div>
            <h3>${esc(item.title)}</h3>
            <p>${esc(item.summary || 'No summary recorded.')}</p>
            <footer><span class="evidence-links tabular">${deps ? `Depends on ${deps}` : 'Foundational'}${refs ? ` · Cited by ${refs}` : ''}</span>${time(item.updatedAt)}</footer>
          </button>`;
        }).join('')}</div>`;
  $('#content').innerHTML = `<div class="toolbar">
    <p class="tabular">${count(items.length)} loaded memory records</p>
    <div class="toolbar-controls">
      <label class="select-field"><span class="sr-only">Filter by evidence record state</span><select id="evidence-state"><option value="">All record states</option>${[...new Set(['current','needs_review','withdrawn','superseded',...items.map(item=>item.recordState).filter(Boolean),state.recordState].filter(Boolean))].map(value=>`<option value="${esc(value)}" ${state.recordState===value?'selected':''}>${esc(label(value))}</option>`).join('')}</select></label>
      <div class="segmented" role="group" aria-label="Evidence display"><button type="button" data-action="evidence-layout" data-layout="cards" class="${state.evidenceLayout === 'cards' ? 'active' : ''}" aria-pressed="${state.evidenceLayout === 'cards'}">${icon('cards')}<span>Cards</span></button><button type="button" data-action="evidence-layout" data-layout="lineage" class="${state.evidenceLayout === 'lineage' ? 'active' : ''}" aria-pressed="${state.evidenceLayout === 'lineage'}">${icon('lineage')}<span>Lineage</span></button></div>
    </div>
  </div>
  <div class="view-filters" role="group" aria-label="Evidence kind">
    <button type="button" class="filter-chip ${!state.kind ? 'active' : ''}" data-action="kind" data-kind="" aria-pressed="${!state.kind}">All kinds</button>
    ${[...new Set([...kinds, state.kind].filter(Boolean))].map(kind => `<button type="button" class="filter-chip ${state.kind === kind ? 'active' : ''}" data-action="kind" data-kind="${esc(kind)}" aria-pressed="${state.kind === kind}">${esc(label(kind))}</button>`).join('')}
  </div>
  ${body}${pagination()}
  <p class="hint">A current record describes its place in memory. It does not, by itself, verify the claim.</p>`;
}

function renderActivity() {
  const events = filteredActivity(state.items);
  const countsByKind = { message: 0, patch: 0, validation: 0 };
  for (const item of state.items) if (Object.hasOwn(countsByKind, item.kind)) countsByKind[item.kind] += 1;
  const allLoaded = !state.kind;
  $('#content').innerHTML = `<div class="toolbar"><p class="tabular">${count(events.length)} matching of ${count(state.items.length)} loaded observations</p></div>
    <div class="view-filters" role="group" aria-label="Activity kind">
      ${[['','All activity',allLoaded ? state.items.length : null],['message','Messages',allLoaded || state.kind === 'message' ? countsByKind.message : null],['patch','Artifacts',allLoaded || state.kind === 'patch' ? countsByKind.patch : null],['validation','Validations',allLoaded || state.kind === 'validation' ? countsByKind.validation : null]].map(([kind,title,n]) => `<button type="button" class="filter-chip ${state.kind === kind ? 'active' : ''}" data-action="kind" data-kind="${kind}" aria-pressed="${state.kind === kind}"><span>${title}</span>${n !== null ? `<strong class="tabular">${count(n)}</strong>` : ''}</button>`).join('')}
    </div>
    ${events.length ? `<div class="activity-feed">${events.map(event => `<article class="feed-event kind-${esc(event.kind)}">
      <span class="activity-icon ${tone(event.status || event.kind)}">${icon(event.kind)}</span>
      <div class="feed-body">
        <div class="feed-top">
          <span class="feed-flow">${avatar(event.actor)}<strong>${esc(person(event.actor))}</strong>${event.recipient ? `<span class="feed-arrow" aria-hidden="true">${icon('arrow')}</span>${avatar(event.recipient)}<strong>${esc(person(event.recipient))}</strong>` : ''}<span class="feed-kind-label">${esc(label(event.kind))}</span>${event.status ? badge(event.status) : ''}</span>
          <span class="tabular">${time(event.createdAt)}</span>
        </div>
        <h3>${esc(event.title || label(event.kind))}</h3>
        <p>${esc(event.preview || 'No preview recorded.')}</p>
        <div class="record-actions">${event.taskId ? taskButton(event.taskId, `Inspect ${event.taskId}`) : ''}${event.kind === 'message' || event.kind === 'patch' ? sourceButton(event.kind, event.id, 'Read original', event.title) : ''}</div>
      </div>
    </article>`).join('')}</div>` : emptyMarkup('No matching observations', state.items.length ? 'Search applies to loaded activity. Load more records or clear the filters.' : 'Recorded messages, artifacts, and validations will appear here.', 'clear', 'Clear filters', 'activity')}
    ${pagination()}`;
}

const inspectorHeader = title => `<div class="inspector-top"><span class="small-label">${icon('info')}${esc(title)}</span><div class="inspector-top-actions">${state.selection ? '<button type="button" class="text-button" data-action="project">Project</button>' : ''}<button type="button" class="icon-button inspector-mobile-close" data-action="close-inspector" aria-label="Close inspector">${icon('close')}</button></div></div>`;

function renderDefaultInspector() {
  const snapshot = state.snapshot;
  const routerHealth = snapshot && snapshot.sources?.bridge?.status === 'ready'
    ? `<section class="inspector-section"><h3>Router &amp; Watchdog health</h3>
        <div class="component-list">${(snapshot.health?.components || []).length
          ? snapshot.health.components.map(c => `<span class="component-status ${tone(c.status)}"><span class="component-dot" aria-hidden="true"></span>${esc(label(c.component))}</span>`).join('')
          : `<span class="component-status ${tone(snapshot.health?.overall || 'idle')}"><span class="component-dot" aria-hidden="true"></span>${esc(label(snapshot.health?.overall || 'idle'))}</span>`}</div>
        <dl class="detail-meta">
          <dt>Router mode</dt><dd>${esc(label(snapshot.control?.routerMode || snapshot.router?.mode || 'observe'))}</dd>
          <dt>Control version</dt><dd class="mono-id">${esc(snapshot.control?.controlVersion || snapshot.router?.controlVersion || 'Not recorded')}</dd>
          <dt>Subscriptions</dt><dd class="tabular">${count(snapshot.router?.subscriptionsCount)}</dd>
          <dt>Effects queue</dt><dd class="tabular">${count(snapshot.effects?.queueDepth)}</dd>
          <dt>Worker slots</dt><dd class="tabular">${snapshot.slots?.inFlightRoutes != null && snapshot.slots?.maxWorkers != null ? `${count(snapshot.slots.inFlightRoutes)} / ${count(snapshot.slots.maxWorkers)} (+${count(snapshot.slots.humanReservedSlots ?? 0)} human)` : '—'}</dd>
        </dl>
      </section>`
    : '';
  $('#inspector').innerHTML = inspectorHeader('Project context') + (snapshot ? `
    <div class="question-block">
      <span class="small-label">Research question</span>
      <h2>${esc(snapshot.project?.question || 'A research question has not been recorded.')}</h2>
      <p class="question-source">${esc(snapshot.project?.questionSource || 'Question source not recorded')}</p>
    </div>
    ${snapshot.project?.currentStatePreview ? `<p class="description">${esc(snapshot.project.currentStatePreview)}</p>` : ''}
    <section class="inspector-section">
      <h3>Record sources</h3>
      ${Object.entries(snapshot.sources || {}).map(([name, source]) => `<div class="source-row"><span class="source-icon">${icon(name === 'memory' ? 'evidence' : name === 'bridge' ? 'map' : 'folder')}</span><div class="source-name"><strong>${esc(label(name))}</strong><small title="${esc(source.path || source.detail || '')}">${esc(source.detail || source.path || 'Path not recorded')}</small></div><span class="source-status ${esc(source.status)}">${esc(label(source.status))}</span></div>`).join('')}
      <p class="hint">Unavailable sources are shown as unknown counts, never as zero records.</p>
    </section>
    ${routerHealth}
    <section class="inspector-section">
      <h3>Project documents</h3>
      ${(snapshot.documents || []).map(doc => `<button type="button" class="document-link" data-action="source" data-kind="document" data-id="${esc(doc.id)}" data-title="${esc(doc.title)}" ${doc.exists === false ? 'disabled' : ''}>${icon('document')}<span><strong>${esc(doc.title)}</strong><small class="block-small">${esc(doc.path || '')}</small></span><small>${doc.exists === false ? 'Missing' : doc.exists === null ? 'Unknown' : 'View'}</small></button>`).join('') || '<p class="empty-inline">No declared documents are available.</p>'}
    </section>
    <section class="inspector-section">
      <h3>Execution admission</h3>
      ${badge(snapshot.control?.paused === true ? 'paused' : snapshot.control?.paused === false ? 'healthy' : 'unknown', snapshot.control?.paused === true ? 'Paused' : snapshot.control?.paused === false ? 'Accepting new execution' : 'Control state unknown')}
      <p class="hint">${snapshot.control?.paused ? 'New execution and automatic continuation are held. Already admitted calls may finish.' : 'Dispatch remains an explicit action. Reads and task creation do not start a provider.'}</p>
      ${snapshot.control?.reason ? `<p class="hint">Reason: ${esc(snapshot.control.reason)}</p>` : ''}
      <p class="hint tabular">${count(snapshot.control?.activeOperations)} operations tracked by this workbench server. Other clients may have active calls.</p>
    </section>` : '<p class="description">The selected project’s question and source availability will appear here once access is established.</p>');
}
function showInspector() { $('#inspector').classList.add('is-open'); $('#inspector').focus({preventScroll:true}); }
function projectInspector() { state.selection = null; state.detail = null; ++state.detailVersion; clearTimeout(state.pollTimer); renderDefaultInspector(); showInspector(); if (state.snapshot) renderView(); }

function renderParticipantInspector(id) {
  const participant = state.snapshot.participants.find(item => item.id === id);
  if (!participant) return;
  const tasks = (state.snapshot.recentTasks || []).filter(task => task.assignedTo === id || task.fromAgent === id);
  const outgoing = (state.snapshot.exchanges || []).filter(edge => edge.from === id);
  const incoming = (state.snapshot.exchanges || []).filter(edge => edge.to === id);
  const directExchanges = [...new Map([...outgoing, ...incoming].map(edge => [`${edge.from}::${edge.to}`, edge])).values()];
  const sentTotal = outgoing.reduce((sum, e) => sum + (e.count || 0), 0);
  const recvTotal = incoming.reduce((sum, e) => sum + (e.count || 0), 0);
  $('#inspector').innerHTML = inspectorHeader('Participant record') + `
    <div class="inspector-identity">${avatar(id, true)}<div><h2>${esc(person(id))}</h2><p class="identity-sub">${esc((participant.roles || []).map(label).join(' · ') || 'No explicit role recorded')}</p></div></div>
    <dl class="detail-meta">
      <dt>Recorded tasks</dt><dd class="tabular">${count(participant.taskCount)} (${count(participant.activeTaskCount)} open)</dd>
      <dt>Messages</dt><dd class="tabular">${count(sentTotal)} sent · ${count(recvTotal)} received</dd>
      <dt>Last recorded</dt><dd>${esc(absoluteDate(participant.lastRecordedAt))}</dd>
    </dl>
    <div class="model-pair">
      <div><span>Requested models</span><strong>${esc((participant.requiredModels || []).join(', ') || 'Not recorded')}</strong></div>
      <div><span>Reported models</span><strong>${esc((participant.reportedModels || []).join(', ') || 'Not recorded')}</strong></div>
      <p class="hint">These are recorded identities, not a live model or authentication check.</p>
    </div>
    <div class="inspector-actions"><button type="button" class="button quiet small" data-action="participant-tasks" data-id="${esc(id)}">View participant tasks</button></div>
    ${directExchanges.length ? `<section class="inspector-section"><h3>Direct exchanges</h3>${directExchanges.map(edge => `<button type="button" class="exchange-mini" data-action="exchange" data-from="${esc(edge.from)}" data-to="${esc(edge.to)}"><span>${esc(person(edge.from))} → ${esc(person(edge.to))}</span><strong class="tabular">${count(edge.count)}</strong></button>`).join('')}</section>` : ''}
    <section class="inspector-section"><h3>Recent associated work</h3>${tasks.slice(0, 5).map(miniTask).join('') || '<p class="empty-inline">No associated tasks in the bounded snapshot.</p>'}</section>
    <p class="hint">Last recorded activity is not an online heartbeat.</p>`;
}

async function selectExchange(from, to, open = true, append = false) {
  const version = append ? state.detailVersion : ++state.detailVersion;
  clearTimeout(state.pollTimer);
  const existing = append && state.exchangeCache && state.exchangeCache.from === from && state.exchangeCache.to === to ? state.exchangeCache : null;
  state.selection = { type: 'exchange', from, to };
  state.detail = null;
  if (!append) {
    if (open) showInspector();
    $('#inspector').innerHTML = inspectorHeader('Recorded exchange') + '<div class="loading-inline">Reading recorded messages between participants…</div>';
    if (state.snapshot) renderView();
  } else {
    const moreBtn = $('[data-action="exchange-more"]');
    if (moreBtn) { moreBtn.disabled = true; moreBtn.textContent = 'Loading older messages…'; }
  }
  try {
    const page = await api(endpoint('/api/messages', { agent: from, cursor: existing?.nextCursor, limit: 100 }));
    if (version !== state.detailVersion) return;
    const prevItems = existing?.items || [];
    const seen = new Set(prevItems.map(m => m.id));
    const allItems = [...prevItems, ...(page.items || []).filter(m => !seen.has(m.id))];
    state.exchangeCache = { from, to, items: allItems, nextCursor: page.nextCursor, hasMore: Boolean(page.hasMore) };
    const directed = allItems.filter(m => m.fromAgent === from && m.toAgent === to);
    const reverseLoaded = from === to ? [] : allItems.filter(m => m.fromAgent === to && m.toAgent === from);
    const recordedEdge = (state.snapshot?.exchanges || []).find(e => e.from === from && e.to === to);
    const reverseEdge = from === to ? null : (state.snapshot?.exchanges || []).find(e => e.from === to && e.to === from);
    const recordedTotal = recordedEdge?.count ?? null;
    const reverseCount = reverseEdge?.count ?? reverseLoaded.length;
    const partial = Boolean(page.hasMore) || (recordedTotal !== null && recordedTotal > directed.length);
    const summaryText = partial && recordedTotal !== null
      ? `Showing ${count(directed.length)} of ${count(recordedTotal)} recorded ${recordedTotal === 1 ? 'message' : 'messages'} (${count(allItems.length)} scanned)`
      : `${count(directed.length)} recorded ${directed.length === 1 ? 'message' : 'messages'} in this direction${page.hasMore ? ` (${count(allItems.length)} scanned)` : ''}`;
    $('#inspector').innerHTML = inspectorHeader('Recorded exchange') + `
      <div class="exchange-header-card">
        <div class="exchange-peers">${avatar(from)}<strong>${esc(person(from))}</strong><span class="exchange-dir-arrow" aria-hidden="true">${icon('arrow')}</span>${avatar(to)}<strong>${esc(person(to))}</strong></div>
        <p class="hint tabular">${summaryText}${reverseCount ? ` · ${count(reverseCount)} in reverse` : ''}</p>
        ${reverseCount ? `<div class="inspector-actions"><button type="button" class="button quiet small" data-action="exchange" data-from="${esc(to)}" data-to="${esc(from)}">${icon('swap')}Inspect ${esc(person(to))} → ${esc(person(from))}</button></div>` : ''}
      </div>
      <section class="inspector-section">
        <h3>Messages</h3>
        ${directed.length ? directed.map(record => `<article class="detail-record">
          <div class="record-head"><span class="mono-id">${esc(record.taskId || 'Unlinked')}</span>${time(record.createdAt)}</div>
          <h4>${esc(record.subject || 'Message')}</h4>
          <p>${esc(record.preview || 'No preview recorded.')}</p>
          <div class="receipt-line">${esc(label(record.status))} · wakeup ${esc(label(record.wakeupStatus).toLowerCase())}</div>
          <div class="record-actions">${record.taskId ? taskButton(record.taskId, 'Inspect task') : ''}${sourceButton('message', record.id, 'Read original', record.subject)}</div>
        </article>`).join('') : `<p class="empty-inline">No messages found in the ${count(allItems.length)} scanned records for ${esc(person(from))}.</p>`}
        ${page.hasMore ? `<button type="button" class="text-button" data-action="exchange-more" data-from="${esc(from)}" data-to="${esc(to)}">Scan older messages</button>` : ''}
      </section>`;
  } catch (error) {
    if (version === state.detailVersion) {
      if (append) {
        toast(error.message);
        const moreBtn = $('[data-action="exchange-more"]');
        if (moreBtn) { moreBtn.disabled = false; moreBtn.textContent = 'Scan older messages'; }
      } else {
        $('#inspector').innerHTML = inspectorHeader('Recorded exchange') + `<div class="inline-error">${esc(error.message)}</div><button type="button" class="text-button" data-action="exchange" data-from="${esc(from)}" data-to="${esc(to)}">Try again</button>`;
      }
    }
  }
}

async function selectTask(id, open = true) {
  const version = ++state.detailVersion;
  clearTimeout(state.pollTimer);
  const same = state.selection?.type === 'task' && state.selection.id === id;
  state.selection = { type: 'task', id };
  if (!same) state.detailTab = 'messages';
  if (open) showInspector();
  $('#inspector').innerHTML = inspectorHeader('Task record') + '<div class="loading-inline">Reading task, messages, and artifacts…</div>';
  try {
    const detail = await api('/api/tasks/' + encodeURIComponent(id));
    if (version !== state.detailVersion) return;
    state.detail = detail;
    if (!same && detail.collaboration) state.detailTab = detail.workRun ? 'board' : 'scope';
    if (state.detailTab === 'board' && !detail.workRun) state.detailTab = 'scope';
    renderTaskInspector();
    if (state.detailTab === 'board') loadCollaborationBoard();
    if (detail.operation && ['pending','running'].includes(detail.operation.state)) pollOperation(detail.operation.id, id);
  } catch (error) {
    if (version === state.detailVersion) $('#inspector').innerHTML = inspectorHeader('Task record') + `<div class="inline-error">${esc(error.message)}</div><button type="button" class="text-button" data-action="task" data-id="${esc(id)}">Try again</button>`;
  }
  if (state.snapshot) renderView();
}

function renderTaskInspector() {
  const detail = state.detail, task = detail.task;
  const collaboration = detail.collaboration;
  const collaborationRoot = collaboration?.taskId === task.id;
  const dispatchDisabled = collaborationRoot || state.snapshot?.control?.paused === true || !state.capabilities?.dispatchAvailable || !task.requiredModel || ['running','pending'].includes(detail.operation?.state);
  const groups = { messages: detail.messages || [], patches: detail.patches || [], validations: detail.validations || [] };
  const circuitOpen = Number(detail.route?.consecutiveFailures || 0) >= 3;
  const isolationBadge = task.isolationProfile && task.isolationProfile !== 'shared' ? ` ${badge('blocked', label(task.isolationProfile))}` : '';
  $('#inspector').innerHTML = inspectorHeader('Task record') + `
    <span class="mono-id inspector-id">${esc(task.id)}</span>
    <h2>${esc(task.title || 'Untitled task')}</h2>
    <div class="status-row space-top-12">${badge(task.phase || task.status, taskPhase(task))}${isolationBadge}</div>
    <p class="description">${esc(task.promptPreview || 'No prompt preview recorded.')}</p>
    <div class="record-actions">${sourceButton('task', task.id, 'Read full task brief', task.title, 'prompt')}</div>
    <div class="inspector-actions">${collaborationRoot ? '' : `<button type="button" class="button primary small" data-action="compose-message" data-id="${esc(task.id)}">${icon('message')}Send message</button><button type="button" class="button quiet small" data-action="dispatch" data-id="${esc(task.id)}" ${dispatchDisabled ? 'disabled' : ''} title="${state.snapshot?.control?.paused ? 'Resume new work before dispatching' : !task.requiredModel ? 'An explicit requested model is required' : !state.capabilities?.dispatchAvailable ? 'Dispatch is unavailable' : 'Review explicit dispatch settings'}">${icon('play')}Dispatch</button>`}${circuitOpen ? `<button type="button" class="button quiet small" data-action="retry-delivery" data-id="${esc(task.id)}">${icon('refresh')}Retry delivery</button>` : ''}</div>
    <dl class="detail-meta">
      <dt>Owner</dt><dd><span class="participant-cell">${avatar(task.assignedTo)}<span>${esc(person(task.assignedTo))}</span></span></dd>
      <dt>From</dt><dd><span class="participant-cell">${avatar(task.fromAgent)}<span>${esc(person(task.fromAgent))}</span></span></dd>
      <dt>Role</dt><dd>${esc(label(task.role))}</dd>
      <dt>Isolation</dt><dd>${esc(label(task.isolationProfile || 'shared'))}</dd>
      <dt>Task status</dt><dd>${esc(label(task.status))}</dd>
      <dt>Updated</dt><dd>${esc(absoluteDate(task.updatedAt))}</dd>
      <dt>Delivery version</dt><dd class="tabular">${esc(task.deliveryVersion ?? 'Not recorded')}</dd>
    </dl>
    <div class="model-pair">
      <div><span>Requested model</span><strong>${esc(task.requiredModel || 'Not recorded')}</strong></div>
      <div><span>Reported model</span><strong>${esc(task.actualModel || 'Not recorded')}</strong></div>
      <div><span>Model source</span><strong>${esc(label(task.modelSource))}</strong></div>
      <p class="hint">${task.modelSource === 'simulated' ? 'Synthetic demo identity. No model was executed.' : 'Reported identity is a record, not independent verification.'}</p>
    </div>
    ${!collaborationRoot && !task.requiredModel ? '<div class="scope-note space-top-16"><p>This record has no model binding. Create a separate bound task to dispatch this work.</p><button type="button" class="text-button" data-action="bind-followup">Create task with a model</button></div>' : ''}
    ${collaborationMarkup(detail)}
    ${collaborationRoot ? '' : workflowMarkup(task, detail.why || [])}
    ${!collaborationRoot || detail.workRun ? workRunMarkup(task, detail.workRun) : ''}
    ${detail.operation ? operationMarkup(detail.operation) : ''}
    ${task.errorPreview ? `<div class="inline-error space-top-16">${esc(task.errorPreview)}<div>${sourceButton('task', task.id, 'Read full error', task.title, 'error')}</div></div>` : ''}
    <div class="inspector-tabs" role="tablist" aria-label="Task record sections">${[['messages','Messages'],['patches','Artifacts'],['validations','Checks'],['scope','Scope'],...(collaboration && detail.workRun ? [['board','Board']] : [])].map(([key,title]) => `<button type="button" role="tab" id="tab-${key}" aria-controls="task-detail-panel" aria-selected="${state.detailTab === key}" tabindex="${state.detailTab === key ? '0' : '-1'}" class="${state.detailTab === key ? 'active' : ''}" data-action="detail-tab" data-tab="${key}">${title}${groups[key] ? ` <span class="tabular">${groups[key].length}</span>` : ''}</button>`).join('')}</div>
    <div id="task-detail-panel" role="tabpanel" aria-labelledby="tab-${state.detailTab}">${taskDetailContent()}</div>
    <p class="hint">Scientific support is recorded in the research evidence view.</p>`;
}

const collaborationActions = {
  claim_lead: 'Connect a native Lead',
  author_plan: 'Lead prepares scope and deliverables',
  author_comparison_protocol: 'Lead prepares matched comparison conditions',
  approve: 'Approve the Teamwork brief',
  bind_and_start: 'Lead starts the approved workflow',
  provision_members: 'Lead binds eligible worker sessions',
  continue_workers: 'Assigned members deliver evidence',
  final_check: 'Assigned reviewer checks current delivery',
  accept_or_revise: 'Lead reviews evidence and accepts or revises',
  inspect_dependencies: 'Lead checks work dependencies',
  report: 'Review the recorded outcome',
};
function collaborationStageIndex(phase) {
  if (phase === 'awaiting_lead') return 0;
  if (phase === 'needs_plan') return 1;
  if (phase === 'needs_approval' || phase === 'prepared') return 2;
  if (phase === 'active' || phase === 'awaiting_acceptance') return 3;
  if (phase === 'completed' || phase === 'failed' || phase === 'cancelled') return 4;
  return 1;
}
function collaborationMarkup(detail) {
  const record = detail.collaboration;
  if (!record) return '';
  const strategy = record.strategy || {};
  const rootId = record.taskId;
  const lead = record.leadAgent ? person(record.leadAgent) : 'Lead';
  const scopes = (name, values) => values?.length ? `<dt>${name}</dt><dd>${esc(values.join(', '))}</dd>` : '';
  const instructionAvailable = record.leadBound && !['completed','cancelled','failed'].includes(record.phase) && rootId === detail.task.id;
  const stageIdx = collaborationStageIndex(record.phase);
  const stages = ['Intake','Plan','Approve','Active','Outcome'];
  const stageBar = `<ol class="collab-stepper" aria-label="Collaboration workflow stage">${stages.map((name, idx) => {
    const cls = idx < stageIdx ? 'done'
      : idx === stageIdx ? (
        record.phase === 'completed' ? 'done current-final'
        : record.phase === 'failed' ? 'error'
        : record.phase === 'cancelled' ? 'cancelled'
        : 'current'
      )
      : 'upcoming';
    return `<li class="collab-step ${cls}"><span class="collab-step-dot" aria-hidden="true"></span><span>${name}</span></li>`;
  }).join('')}</ol>`;
  const bindingMeter = record.memberCount ? `<div class="binding-meter" aria-label="Member binding progress"><svg class="load-bar-svg" viewBox="0 0 200 6" preserveAspectRatio="none" aria-hidden="true"><rect class="load-track" x="0" y="0" width="200" height="6" rx="3"/><rect class="load-fill slot-3" x="0" y="0" width="${Math.round((Math.min(record.boundMembers || 0, record.memberCount) / record.memberCount) * 200)}" height="6" rx="3"/></svg></div>` : '';
  return `<section class="inspector-section collab-section">
    <h3>${esc(label(record.mode))} collaboration</h3>
    ${stageBar}
    <dl class="detail-meta">
      <dt>Phase</dt><dd>${badge(record.phase, label(record.phase))}</dd>
      <dt>Next action</dt><dd>${esc(state.snapshot?.control?.paused && detail.workRun && record.phase === 'active' ? 'Wait for the bridge to resume' : collaborationActions[record.next?.action] || label(record.next?.action))}${record.next?.stepIds?.length ? ` <div class="mono-id">${esc(record.next.stepIds.join(', '))}</div>` : ''}</dd>
      <dt>Lead</dt><dd>${esc(lead)} · ${record.leadBound ? 'Session bound' : 'Awaiting session'}</dd>
      ${record.route ? `<dt>Route</dt><dd>${esc(label(record.route))}</dd>` : ''}
      ${record.memberCount ? `<dt>Members bound</dt><dd class="tabular">${esc(record.boundMembers)} of ${esc(record.memberCount)}${bindingMeter}</dd>` : ''}
      ${record.milestoneCount ? `<dt>Milestones</dt><dd class="tabular">${esc(record.milestoneCount)}</dd>` : ''}
      ${strategy.teamSize === 'large' ? '<dt>Team size</dt><dd>Large team requested</dd>' : ''}
      ${strategy.boostScope === 'substantive_tracks' ? '<dt>Nested Boost</dt><dd>Each substantive assignment</dd>' : ''}
      ${record.boostPairCount ? `<dt>Candidate/challenger pairs</dt><dd class="tabular">${esc(record.boostPairCount)}</dd>` : ''}
      ${strategy.maxParallel ? `<dt>Wave capacity</dt><dd class="tabular">${esc(strategy.maxParallel)} concurrent assignments · ${esc(record.queuedCount)} queued</dd>` : ''}
      ${scopes('Approved read roots', record.scope?.readRoots)}${scopes('Approved write roots', record.scope?.writeRoots)}
    </dl>
    ${record.approval ? `<details class="record-disclosure"><summary>Approved conditions</summary>${record.approval.successCriteria.map(value => `<p>${esc(value)}</p>`).join('')}</details>` : ''}
    ${record.constraints?.length ? `<details class="record-disclosure"><summary>User constraints</summary>${record.constraints.map(value => `<p>${esc(value)}</p>`).join('')}</details>` : ''}
    ${!record.leadBound ? `<details class="record-disclosure" open><summary>Connect ${esc(lead)}</summary><p>Open a Lead conversation in this project and give it this bridge request.</p><pre class="record-json">${esc(JSON.stringify({action:'claim_lead',taskId:rootId,eventId:'claim-lead',claimKey:record.claimKey},null,2))}</pre><p class="hint">Call bridge_collaborate. The Lead uses this durable intake to build and advance the workflow.</p></details>` : !detail.workRun ? '<p class="hint">The bound Lead can resume this intake using the task ID. Provider execution has not started.</p>' : ''}
    ${instructionAvailable ? `<div class="inspector-actions"><button type="button" class="button primary small" data-action="collaboration-instruction">${icon('message')}Send instruction to Lead</button></div>` : ''}
  </section>`;
}

function collaborationBoardMarkup(detail) {
  const board = detail.board;
  if (board?.error) return `<p class="empty-inline">${esc(board.error)}</p><button type="button" class="text-button" data-action="board-refresh">Check access again</button>`;
  if (!board) return '<p class="loading-inline">Reading work board…</p>';
  return `<button type="button" class="text-button" data-action="board-refresh">Check for new posts</button>${board.entries.length ? board.entries.map(entry => `<article class="detail-record"><div class="record-head"><span class="tabular">#${esc(entry.seq)} · ${esc(entry.fromMemberId)}</span>${time(entry.createdAt)}</div><h4>${esc(label(entry.type))}</h4>${entry.toMemberIds?.length ? `<p>To ${esc(entry.toMemberIds.join(', '))}</p>` : ''}<p>${esc(entry.text || '')}</p></article>`).join('') : '<p class="empty-inline">No posts recorded on the main board.</p>'}${board.hasMore ? '<button type="button" class="text-button" data-action="board-refresh">Load more posts</button>' : ''}`;
}

async function loadCollaborationBoard() {
  const detail = state.detail;
  if (!detail?.collaboration || !detail.workRun) return;
  try {
    const page = await api(endpoint('/api/tasks/' + encodeURIComponent(detail.collaboration.taskId) + '/board', { since: detail.board?.nextSince || 0 }));
    if (state.detail !== detail) return;
    detail.board = { ...page, entries: [...(detail.board?.entries || []), ...page.entries] };
  } catch (error) {
    if (state.detail !== detail) return;
    detail.board = { error: error.message };
  }
  if (state.detailTab === 'board') renderTaskInspector();
}

function showCollaborationInstruction() {
  const record = state.detail?.collaboration;
  if (!record?.leadBound) return;
  openDialog(`${dialogHeader('Instruction to Lead','Add direction to this collaboration','The instruction is recorded for the currently bound Lead.')}<form id="collaboration-instruction-form" data-task="${esc(record.taskId)}"><div class="dialog-body"><div class="form-field"><label for="lead-instruction">Instruction</label><textarea id="lead-instruction" name="content" rows="5" maxlength="16000" required></textarea></div><div class="dialog-message" role="status"></div></div><footer class="dialog-footer"><button class="button quiet" type="button" data-close="action-dialog">Cancel</button><button class="button primary" type="submit">${icon('send')}Record instruction</button></footer></form>`);
}

function workflowMarkup(task, why = []) {
  const w = task.workflow;
  if (!w) return '';
  const describe = value => typeof value === 'string' ? value : JSON.stringify(value);
  const pending = Object.entries(w.decisions || {}).filter(([, d]) => d.status === 'open');
  return `<section class="inspector-section"><h3>Current work</h3><dl class="detail-meta"><dt>Responsible agent</dt><dd>${esc(person(w.owner?.agent || task.assignedTo))}</dd><dt>Work state</dt><dd>${badge(w.status || task.phase, label(w.status || task.phase))}</dd><dt>Waiting for</dt><dd>${esc(w.status === 'waiting_user' ? 'A decision below' : w.continuation?.trigger || w.summary || 'No wait recorded')}</dd><dt>Next action</dt><dd>${esc(describe(w.continuation?.action || 'No continuation recorded'))}</dd><dt>Next check</dt><dd>${esc(w.continuation?.nextCheckAt ? absoluteDate(w.continuation.nextCheckAt) : 'Event driven')}</dd></dl>${(w.artifacts || []).length ? `<h4>Delivered material</h4>${w.artifacts.map(a => `<p class="description">${esc(describe(a))}</p>`).join('')}` : ''}${pending.map(([id, d]) => `<div class="scope-note"><p>${esc(d.question)}</p><button type="button" class="text-button" data-action="answer-decision" data-id="${esc(id)}">Answer this decision</button></div>`).join('')}${why.length ? `<details class="record-disclosure"><summary>Why this state</summary>${why.map(e => `<p>${esc(label(e.kind))} · ${esc(absoluteDate(e.at || e.createdAt))}</p>`).join('')}</details>` : ''}</section>`;
}

function dagStatusGlyph(stTone) {
  if (stTone === 'good') return '<path d="M2 6.5 4.8 9.2 10 3.2"/>';
  if (stTone === 'active') return '<path d="M3.5 2.5 9.5 6 3.5 9.5Z"/>';
  if (stTone === 'warning') return '<circle cx="6" cy="6" r="4.4"/><path d="M6 3.6V6l1.8 1.2"/>';
  if (stTone === 'critical') return '<path d="M6 2 10.6 10H1.4Z"/><path d="M6 5.1v2.2m0 1.4v.1"/>';
  return '<circle cx="6" cy="6" r="3.6"/>';
}

function workRunDagMarkup(run, members) {
  const steps = run?.steps || [];
  if (!steps.length) return '';
  const byId = new Map(steps.map(step => [step.stepId, step]));
  const depth = new Map();
  const visiting = new Set();
  function layerOf(id) {
    if (depth.has(id)) return depth.get(id);
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const step = byId.get(id);
    const deps = (step?.dependsOn || []).filter(dep => byId.has(dep) && dep !== id);
    const val = deps.length ? Math.max(...deps.map(layerOf)) + 1 : 0;
    visiting.delete(id);
    depth.set(id, val);
    return val;
  }
  for (const step of steps) layerOf(step.stepId);
  const rows = new Map();
  for (const step of steps) {
    const r = depth.get(step.stepId) || 0;
    if (!rows.has(r)) rows.set(r, []);
    rows.get(r).push(step);
  }
  const orderedRows = [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, list]) => list);
  const maxCols = Math.max(1, ...orderedRows.map(row => row.length));
  const colInfo = new Map();
  orderedRows.forEach((row, rIdx) => {
    row.forEach((step, cIdx) => {
      colInfo.set(step.stepId, { row: rIdx, col: cIdx, countInRow: row.length });
    });
  });

  const edgeSpecs = [];
  let leftChannelCount = 0, rightChannelCount = 0;
  const gapCounts = new Array(orderedRows.length + 1).fill(0);
  for (const step of steps) {
    const toInfo = colInfo.get(step.stepId);
    for (const depId of new Set(step.dependsOn || [])) {
      if (!byId.has(depId)) continue;
      const fromInfo = colInfo.get(depId);
      const blocked = (step.blockedBy || []).includes(depId);
      const needsSide = toInfo.row <= fromInfo.row || toInfo.row > fromInfo.row + 1;
      let side = null, lane = -1, directExit = true, directEntry = true, exitTrack = -1, entryTrack = -1;
      if (needsSide) {
        side = 'right';
        if (fromInfo.countInRow > 1) {
          if (fromInfo.col < fromInfo.countInRow - 1 && fromInfo.col <= (fromInfo.countInRow - 1) / 2) side = 'left';
        } else if (toInfo.countInRow > 1 && toInfo.col < toInfo.countInRow - 1 && toInfo.col <= (toInfo.countInRow - 1) / 2) {
          side = 'left';
        }
        directExit = side === 'left' ? fromInfo.col === 0 : fromInfo.col === fromInfo.countInRow - 1;
        directEntry = side === 'left' ? toInfo.col === 0 : toInfo.col === toInfo.countInRow - 1;
        if (!directExit) exitTrack = gapCounts[fromInfo.row + 1]++;
        if (!directEntry) entryTrack = gapCounts[toInfo.row]++;
        lane = side === 'left' ? leftChannelCount++ : rightChannelCount++;
      }
      edgeSpecs.push({ fromId: depId, toId: step.stepId, fromRow: fromInfo.row, toRow: toInfo.row, blocked, side, lane, directExit, directEntry, exitTrack, entryTrack });
    }
  }

  const padLeft = 14 + (leftChannelCount ? leftChannelCount * 12 + 16 : 0);
  const padRight = 14 + (rightChannelCount ? rightChannelCount * 12 + 16 : 0);
  const padTop = 14 + (gapCounts[0] ? gapCounts[0] * 10 + 12 : 0);
  const padBottom = 14 + (gapCounts[orderedRows.length] ? gapCounts[orderedRows.length] * 10 + 12 : 0);
  const maxInnerGapTracks = orderedRows.length > 1 ? Math.max(0, ...gapCounts.slice(1, orderedRows.length)) : 0;
  const rowGap = Math.max(34, maxInnerGapTracks ? 22 + maxInnerGapTracks * 9 : 34);
  const colGap = 12, nodeH = 60;
  const baseNodeW = maxCols === 1 ? 300 : Math.max(168, Math.floor((324 - 24 - colGap * (maxCols - 1)) / maxCols));
  const coreWidth = Math.max(300, maxCols * baseNodeW + Math.max(0, maxCols - 1) * colGap);
  const width = padLeft + coreWidth + padRight;
  const height = padTop + orderedRows.length * nodeH + Math.max(0, orderedRows.length - 1) * rowGap + padBottom;
  const pos = new Map();
  orderedRows.forEach((row, rIdx) => {
    const countInRow = row.length;
    const nodeW = countInRow === 1 ? Math.min(300, coreWidth) : baseNodeW;
    const rowWidth = countInRow * nodeW + Math.max(0, countInRow - 1) * colGap;
    const startX = padLeft + Math.round((coreWidth - rowWidth) / 2);
    row.forEach((step, cIdx) => {
      pos.set(step.stepId, { row: rIdx, col: cIdx, countInRow, x: startX + cIdx * (nodeW + colGap), y: padTop + rIdx * (nodeH + rowGap), w: nodeW, h: nodeH, step });
    });
  });

  const leftGutterBase = padLeft - 16;
  const rightGutterBase = padLeft + coreWidth + 16;
  let hasBlocked = false;
  const edges = edgeSpecs.map(spec => {
    const from = pos.get(spec.fromId), to = pos.get(spec.toId);
    if (!from || !to) return '';
    if (spec.blocked) hasBlocked = true;
    const cls = `dag-edge ${spec.blocked ? 'blocked' : 'satisfied'}${spec.toRow <= spec.fromRow ? ' back-edge' : ''}`;
    let d;
    if (spec.side) {
      const laneX = spec.side === 'left' ? leftGutterBase - spec.lane * 12 : rightGutterBase + spec.lane * 12;
      const waypoints = [];
      if (spec.directExit) {
        const sx = spec.side === 'left' ? from.x : from.x + from.w;
        const sy = Math.round(from.y + from.h * (spec.toRow <= spec.fromRow ? 0.68 : 0.56));
        waypoints.push([sx, sy], [laneX, sy]);
      } else {
        const sx = Math.round(from.x + from.w / 2), sy = from.y + from.h;
        const exitGapY = from.row === orderedRows.length - 1
          ? from.y + from.h + 12 + spec.exitTrack * 10
          : from.y + from.h + 12 + spec.exitTrack * 9;
        waypoints.push([sx, sy], [sx, exitGapY], [laneX, exitGapY]);
      }
      if (spec.directEntry) {
        const ex = spec.side === 'left' ? to.x - 4 : to.x + to.w + 4;
        const ey = Math.round(to.y + to.h * (spec.toRow <= spec.fromRow ? 0.32 : 0.44));
        waypoints.push([laneX, ey], [ex, ey]);
      } else {
        const ex = Math.round(to.x + to.w / 2), ey = to.y - 4;
        const entryGapY = to.row === 0
          ? to.y - 12 - spec.entryTrack * 10
          : (to.y - rowGap) + 12 + spec.entryTrack * 9;
        waypoints.push([laneX, entryGapY], [ex, entryGapY], [ex, ey]);
      }
      d = orthogonalRoundedPath(waypoints, 7);
    } else {
      const sx = Math.round(from.x + from.w / 2), sy = from.y + from.h;
      const ex = Math.round(to.x + to.w / 2), ey = to.y - 4;
      const midY = Math.round((sy + ey) / 2);
      d = `M${sx},${sy} C${sx},${midY} ${ex},${midY} ${ex},${ey}`;
    }
    return `<path class="${cls}" data-from="${esc(spec.fromId)}" data-to="${esc(spec.toId)}" d="${d}" marker-end="url(#dag-arrow-${spec.blocked ? 'blocked' : 'ok'})"/>`;
  });

  const blockedStepsCount = steps.filter(step => step.blockedBy?.length).length;
  const defaultReadout = `${count(steps.length)} ${steps.length === 1 ? 'step' : 'steps'}${blockedStepsCount ? ` · ${count(blockedStepsCount)} waiting on dependencies` : ''} · Hover or focus a step to inspect owner, receipt, or blockers.`;
  const nodes = [...pos.values()].map(({ x, y, w, h, step }) => {
    const member = members.get(step.memberId);
    const agent = member?.agent || '';
    const slot = agent ? agentSlot(agent) : 'slot-1';
    const stTone = tone(step.status);
    const statusRaw = label(step.status);
    const titleUnits = Math.max(8, (w - 54) / 7.2);
    const titleText = fitSvgText(step.stepId, titleUnits);
    const ownerRaw = member?.agent ? `${step.memberId} · ${person(member.agent)}` : step.memberId || 'Unassigned';
    const row2Units = Math.max(13, (w - 26) / 6.8);
    const statusFit = fitSvgText(statusRaw, Math.min(12, Math.floor(row2Units * 0.46)));
    const ownerFit = fitSvgText(ownerRaw, Math.max(6, row2Units - textUnits(statusFit) - 1.5));
    const receiptParts = [];
    if (step.receipt?.summary) receiptParts.push(step.receipt.summary);
    if (step.receipt?.receiptId) {
      const refCount = step.receipt.evidenceRefs?.length || 0;
      receiptParts.push(`Receipt ${step.receipt.receiptId}${refCount ? ` (${refCount} ${refCount === 1 ? 'ref' : 'refs'})` : ''}`);
    }
    const receiptSummary = receiptParts.join(' · ');
    const readoutParts = [
      `${step.stepId} (${statusRaw})`,
      ownerRaw,
      step.description || '',
      receiptSummary,
      step.blockedBy?.length ? `Blocked by ${step.blockedBy.join(', ')}` : '',
    ].filter(Boolean);
    const readout = readoutParts.join(' · ');
    return `<g class="dag-node ${stTone}" role="button" tabindex="0" aria-pressed="false" data-step-id="${esc(step.stepId)}" data-readout="${esc(readout)}" aria-label="${esc(readout)}" transform="translate(${x},${y})">
      <title>${esc(readout)}</title>
      <rect class="dag-box" width="${w}" height="${h}" rx="7"/>
      <rect class="dag-stripe ${stTone}" x="0" y="0" width="4" height="${h}" rx="2"/>
      <circle class="dag-agent-dot ${slot}" cx="16" cy="21" r="4"/>
      <text class="dag-step-id" x="26" y="25">${esc(titleText)}</text>
      <g class="dag-status-icon ${stTone}" transform="translate(${w - 22},15)" aria-hidden="true">${dagStatusGlyph(stTone)}</g>
      <text class="dag-step-owner" x="14" y="46">${esc(ownerFit)}</text>
      <text class="dag-step-status ${stTone}" x="${w - 10}" y="46" text-anchor="end">${esc(statusFit)}</text>
    </g>`;
  }).join('');

  return `<div class="work-run-dag">
    <div class="dag-scroll">
      <svg class="dag-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="group" aria-label="Work run step dependency diagram">
        <defs>
          <marker id="dag-arrow-ok" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M1 1.5 8.5 5 1 8.5Z" class="dag-arrow-head ok"/></marker>
          <marker id="dag-arrow-blocked" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M1 1.5 8.5 5 1 8.5Z" class="dag-arrow-head blocked"/></marker>
        </defs>
        ${edges.join('')}${nodes}
      </svg>
    </div>
    <div class="dag-readout" data-default-readout="${esc(defaultReadout)}" aria-live="polite">${esc(defaultReadout)}</div>
    ${edges.length ? `<div class="dag-legend" aria-hidden="true"><span class="dag-legend-item"><span class="dag-line satisfied"></span>Dependency ready</span>${hasBlocked ? '<span class="dag-legend-item"><span class="dag-line blocked"></span>Waiting / blocked</span>' : ''}</div>` : ''}
  </div>`;
}

function workRunMarkup(task, run) {
  const recorded = 'Not recorded';
  if (!run) {
    return `<section class="inspector-section"><h3>Work mode</h3>
      <p class="empty-inline">${task.requestedWorkMode ? `Requested ${esc(label(task.requestedWorkMode))}. Work run unavailable.` : recorded}</p></section>`;
  }
  const steps = run.steps || [];
  const acceptance = run.acceptance;
  const members = new Map((run.members || []).map(member => [member.memberId, member]));
  const sources = refs => (refs || []).map(ref => typeof ref === 'string' ? ref : JSON.stringify(ref)).join(', ');
  const evidenceMarkup = entry => {
    const provenance = [
      entry.stepId,
      entry.stepVersion != null ? `Version ${entry.stepVersion}` : null,
      entry.receiptId ? `Receipt ${entry.receiptId}` : null,
    ].filter(Boolean).join(' · ');
    const references = sources(entry.evidenceRefs);
    return `${entry.assessment ? `<p>Assessment · ${esc(label(entry.assessment))}</p>` : ''}
      ${entry.explanation ? `<p>${esc(entry.explanation)}</p>` : ''}
      ${provenance || references ? `<p>${provenance ? esc(provenance) + '<br>' : ''}${esc(references || 'References unavailable')}</p>` : ''}`;
  };
  const actor = step => {
    const member = members.get(step.memberId);
    return member?.agent ? `${step.memberId} (${person(member.agent)})` : step.memberId || recorded;
  };
  const ready = (run.readySteps || []).map(id => {
    const step = steps.find(item => item.stepId === id);
    return step ? `${actor(step)} · ${step.stepId}` : id;
  });
  const next = run.status === 'awaiting_acceptance' && run.acceptor
    ? `${person(run.acceptor)} · Accept delivery`
    : ready.join(', ') || (Array.isArray(run.readySteps) ? 'No ready steps' : recorded);
  const blocked = steps.filter(step => step.blockedBy?.length);
  const requirements = (run.requirements || []).map(requirement => {
    const accepted = (acceptance?.requirementEvidence || []).filter(entry => entry.requirementId === requirement.requirementId);
    const current = (requirement.stepIds || []).flatMap(id => {
      const step = steps.find(item => item.stepId === id);
      return step?.receipt?.receiptId
        ? [{ stepId: id, stepVersion: step.receipt.stepVersion, receiptId: step.receipt.receiptId, evidenceRefs: step.receipt.evidenceRefs }]
        : [];
    });
    const hasReferences = current.some(entry => entry.evidenceRefs?.length);
    const evidenceSummary = accepted.length
      ? accepted.some(entry => entry.assessment) ? '' : 'Accepted delivery evidence'
      : hasReferences ? 'Delivery evidence recorded' : 'No evidence references available';
    return `<article class="detail-record">
      <h4>${esc(requirement.requirementId)} · ${esc(requirement.description || recorded)}</h4>
      ${evidenceSummary ? `<p>${evidenceSummary}</p>` : ''}
      ${(requirement.stepIds || []).length ? `<p>Required steps · ${esc(requirement.stepIds.join(', '))}</p>` : ''}
      ${(accepted.length ? accepted : current).map(evidenceMarkup).join('')}
    </article>`;
  }).join('');
  return `<section class="inspector-section work-run">
    <h3>Work run</h3>
    ${workRunDagMarkup(run, members)}
    <dl class="detail-meta">
      <dt>Work mode</dt><dd>${esc(run.workMode ? label(run.workMode) : recorded)}</dd>
      ${run.requestedMode && run.requestedMode !== run.workMode ? `<dt>Requested mode</dt><dd>${esc(label(run.requestedMode))}</dd>` : ''}
      <dt>Run status</dt><dd>${badge(run.status || 'unknown', run.status ? label(run.status) : recorded)}</dd>
      ${acceptance?.disposition ? `<dt>Delivery acceptance</dt><dd>${esc(label(acceptance.disposition))}</dd>` : ''}
      <dt>Next action by</dt><dd>${esc(next)}</dd>
      <dt>Blocked steps</dt><dd>${blocked.length ? blocked.map(step => `<div>${esc(step.stepId)} waits for ${esc(step.blockedBy.join(', '))}</div>`).join('') : Array.isArray(run.steps) ? 'None recorded' : recorded}</dd>
      ${run.workMode === 'investigate' && typeof run.evidenceUnlocked === 'boolean' ? `<dt>Independent evidence</dt><dd>${run.evidenceUnlocked ? 'Released' : 'Release pending'}</dd>` : ''}
    </dl>
    ${run.selectionReason ? `<p class="hint">${esc(run.selectionReason)}</p>` : ''}
    ${run.taskId && run.taskId !== task.id ? taskButton(run.taskId, 'Open work run task') : ''}
    ${run.collaboration ? `<details class="record-disclosure"><summary>Members, assignments and write scope</summary>${steps.map(step => `<article class="detail-record"><h4>${esc(step.description || step.stepId)}</h4><p>${esc(actor(step))} · ${esc(label(step.status))}</p><p>${esc(step.writeRoots?.length ? step.writeRoots.join(', ') : 'Read-only scope')}</p></article>`).join('')}</details>` : ''}
    ${requirements ? `<h3 class="space-top-16">Delivery requirements</h3>${requirements}` : '<p class="empty-inline">No delivery requirements recorded.</p>'}
    ${acceptance?.openQuestions?.length ? `<h3 class="space-top-16">Open questions</h3>
      <ul class="description work-run-questions">${acceptance.openQuestions.map(question => `<li>${esc(question)}</li>`).join('')}</ul>` : ''}
  </section>`;
}

function operationMarkup(operation) {
  return `<div class="operation"><div class="operation-head"><strong>${esc(label(operation.type))}</strong>${badge(operation.state)}</div><p>${esc(operation.summary || operation.error?.message || (typeof operation.error === 'string' ? operation.error : '') || 'Workbench operation recorded.')}</p>${operation.result ? `<p class="mono-id">${esc(typeof operation.result === 'string' ? operation.result : JSON.stringify(operation.result))}</p>` : ''}<p class="hint">Operation ${esc(operation.id)}. This state describes the request.</p></div>`;
}

function taskDetailContent() {
  const detail = state.detail, task = detail.task, tab = state.detailTab;
  if (tab === 'board') return collaborationBoardMarkup(detail);
  if (tab === 'scope') {
    return `<h3 class="scope-heading">Read scope</h3><div class="scope-paths">${(task.readRoots || []).map(p => `<code>${esc(p)}</code>`).join('') || '<span class="hint">No read roots recorded.</span>'}</div>
      <h3 class="scope-heading space-top-16">Write scope</h3><div class="scope-paths">${(task.writeRoots || []).map(p => `<code>${esc(p)}</code>`).join('') || '<span class="hint">No write roots recorded.</span>'}</div>
      <section class="inspector-section"><h3>Session binding &amp; wakeup route</h3>${detail.route ? `<div class="route-panel"><strong>${esc(label(detail.route.driver))}</strong> · ${detail.route.enabled === true ? 'Route enabled' : detail.route.enabled === false ? 'Route disabled' : 'Route state unknown'}<p>Recipient: ${esc(person(detail.route.toAgent))}<br>Target session: <span class="mono-id">${esc(detail.route.targetSessionId || 'Not bound')}</span><br>Last dispatch: ${esc(absoluteDate(detail.route.lastDispatchAt))}<br>Last delivery: ${esc(absoluteDate(detail.route.lastDeliveryAt))}</p>${detail.route.receipt ? `<p>Receipt: ${esc(typeof detail.route.receipt === 'string' ? detail.route.receipt : JSON.stringify(detail.route.receipt))}</p>` : ''}${detail.route.lastError ? `<p>Last error: ${esc(typeof detail.route.lastError === 'string' ? detail.route.lastError : JSON.stringify(detail.route.lastError))}</p>` : ''}</div>` : '<p class="empty-inline">No automatic wakeup route recorded.</p>'}<dl class="detail-meta"><dt>Required session</dt><dd class="mono-id">${esc(task.requiredConversationId || 'Not specified')}</dd><dt>Bound session</dt><dd class="mono-id">${esc(task.boundConversationId || 'Not recorded')}</dd></dl></section>
      ${task.resultPreview ? `<section class="inspector-section"><h3>Result preview</h3><p class="description">${esc(task.resultPreview)}</p><div class="record-actions">${sourceButton('task', task.id, 'Read full result', task.title, 'result')}</div></section>` : ''}`;
  }
  const records = detail[tab] || [];
  const omitted = detail.limits?.[tab];
  const loadMore = detail._hasMore?.[tab] ?? (typeof omitted === 'number' ? omitted > 0 : !!omitted?.hasMore || !!omitted?.omitted);
  return (records.length ? records.map(record => {
    if (tab === 'messages') {
      return `<article class="detail-record"><div class="record-head"><span>${esc(person(record.fromAgent))}${record.toAgent ? ` → ${esc(person(record.toAgent))}` : ''}</span>${time(record.createdAt)}</div><h4>${esc(record.subject || 'Message')}</h4><p>${esc(record.preview || 'No preview recorded.')}</p><div class="receipt-line">${esc(label(record.status))} · wakeup ${esc(label(record.wakeupStatus).toLowerCase())}${record.replyTo ? ` · reply to ${esc(record.replyTo)}` : ''}</div><div class="record-actions">${sourceButton('message', record.id, 'Read original', record.subject)}<button type="button" class="text-button" data-action="reply" data-id="${esc(record.id)}">Reply</button></div></article>`;
    }
    if (tab === 'patches') {
      return `<article class="detail-record"><div class="record-head"><span>${esc(person(record.fromAgent))}</span>${time(record.createdAt)}</div><h4>${esc(record.summary || 'Submitted artifact')}</h4><p>${esc((record.targetFiles || []).join(', ') || 'No target files declared.')}</p><div class="receipt-line">${esc(label(record.kind))} · ${esc(label(record.status))}${record.supersedes ? ` · supersedes ${esc(record.supersedes)}` : ''}${record.supersededBy ? ` · superseded by ${esc(record.supersededBy)}` : ''}</div>${record.dependsOn?.length ? `<p>Depends on: ${esc(record.dependsOn.join(', '))}</p>` : ''}<div class="record-actions">${sourceButton('patch', record.id, 'Read artifact', record.summary)}</div></article>`;
    }
    return `<article class="detail-record"><div class="record-head"><span>${esc(person(record.actor))}</span>${time(record.createdAt)}</div><h4>${record.passed === true ? 'Passing check declared' : record.passed === false ? 'Failing check declared' : 'Check result unknown'}</h4><p>${esc(record.summary || 'No validation summary recorded.')}</p><div class="receipt-line">Applied: ${record.applied === true ? 'yes' : record.applied === false ? 'no' : 'unknown'} · ${esc(record.id)}</div></article>`;
  }).join('') : `<p class="empty-inline">No ${tab === 'patches' ? 'artifacts' : tab === 'validations' ? 'validation records' : 'messages'} recorded for this task.</p>`) + (loadMore ? `<button type="button" class="text-button" data-action="detail-more" data-tab="${tab}">Load more ${tab === 'patches' ? 'artifacts' : tab === 'validations' ? 'checks' : 'messages'}</button>` : '');
}

async function loadDetailMore(tab) {
  const detail = state.detail, id = detail.task.id;
  const button = $('[data-action="detail-more"]');
  if (button) { button.disabled = true; button.textContent = 'Loading records…'; }
  try {
    const result = await api(endpoint('/api/' + tab, { taskId: id, cursor: detail._cursors?.[tab], limit: 100 }));
    if (state.selection?.type !== 'task' || state.selection.id !== id) return;
    const known = new Set(detail[tab].map(item => item.id));
    detail[tab].push(...result.items.filter(item => !known.has(item.id)));
    detail._cursors = { ...detail._cursors, [tab]: result.nextCursor };
    detail._hasMore = { ...detail._hasMore, [tab]: result.hasMore };
    renderTaskInspector();
  } catch (error) {
    toast(error.message);
    if (button) { button.disabled = false; button.textContent = 'Try loading more'; }
  }
}

function selectEvidence(id, open = true) {
  const pool = [...state.items, ...(state.snapshot?.recentEvidence || [])];
  const uniquePool = [...new Map(pool.map(record => [String(record.id), record])).values()];
  const item = uniquePool.find(record => String(record.id) === String(id));
  if (!item) return;
  ++state.detailVersion;
  clearTimeout(state.pollTimer);
  state.selection = { type: 'evidence', id };
  state.detail = null;
  const dependents = uniquePool.filter(other => (other.dependsOn || []).map(String).includes(String(item.id)));
  $('#inspector').innerHTML = inspectorHeader('Evidence record') + `
    <span class="mono-id inspector-id">${esc(label(item.kind))} · #${esc(item.id)}</span>
    <h2>${esc(item.title)}</h2>
    <div class="status-row space-top-12">${badge(item.claimStatus || item.recordState)}</div>
    <p class="description">${esc(item.summary || 'No summary recorded.')}</p>
    <div class="inspector-actions">${sourceButton('memory', item.id, 'Read original record', item.title)}</div>
    <dl class="detail-meta">
      <dt>Record ID</dt><dd class="mono-id">#${esc(item.id)}</dd>
      <dt>Record state</dt><dd>${esc(label(item.recordState))}</dd>
      <dt>Claim status</dt><dd>${esc(item.kind === 'claim' ? label(item.claimStatus) : 'Not applicable')}</dd>
      <dt>Scope</dt><dd>${esc(item.scope || 'Not recorded')}</dd>
      <dt>Source</dt><dd class="mono-id">${esc(item.source || 'Not recorded')}</dd>
      <dt>Updated</dt><dd>${esc(absoluteDate(item.updatedAt))}</dd>
    </dl>
    <section class="inspector-section">
      <h3>Depends on (upstream)</h3>
      ${item.dependsOn?.length ? item.dependsOn.map(dependency => {
        const refRecord = uniquePool.find(r => String(r.id) === String(dependency));
        return `<div class="dependency-source">${refRecord ? `<button type="button" class="text-button" data-action="evidence" data-id="${esc(refRecord.id)}">#${esc(refRecord.id)} · ${esc(refRecord.title)}</button>` : ''}${sourceButton('memory', dependency, refRecord ? 'Source' : 'Read #' + dependency, 'Memory dependency: ' + dependency)}</div>`;
      }).join('') : '<p class="empty-inline">No upstream dependencies recorded.</p>'}
    </section>
    <section class="inspector-section">
      <h3>Referenced by (downstream)</h3>
      ${dependents.length ? dependents.map(child => `<div class="dependency-source"><button type="button" class="text-button" data-action="evidence" data-id="${esc(child.id)}">#${esc(child.id)} · ${esc(child.title)}</button><span class="dep-kind">${esc(label(child.kind))}</span></div>`).join('') : '<p class="empty-inline">No loaded records depend on this record.</p>'}
    </section>
    <div class="model-note">Read the original wording before relying on a claim. Record state and claim status are declarations from research memory.</div>`;
  if (open) showInspector();
  renderView();
}

async function pollOperation(id, taskId) {
  clearTimeout(state.pollTimer);
  state.pollTimer = setTimeout(async () => {
    if (state.selection?.type !== 'task' || state.selection.id !== taskId) return;
    try {
      const operation = await api('/api/operations/' + encodeURIComponent(id));
      if (state.selection?.id !== taskId) return;
      state.detail.operation = operation;
      renderTaskInspector();
      if (['pending','running'].includes(operation.state)) pollOperation(id, taskId);
      else { toast(`Dispatch operation ${label(operation.state).toLowerCase()}.`); await refresh(); }
    } catch (error) { toast(`Operation status could not be refreshed: ${error.message}`); }
  }, 2000);
}
async function openSource(kind, id, title, field = '') {
  const version = ++state.sourceVersion;
  state.source = { kind, id, title, field, offset: 0, totalLength: null, hasMore: false };
  $('#source-title').textContent = title || 'Original source';
  $('#source-text').textContent = '';
  $('#source-meta').textContent = 'Fetching a bounded section of the original record.';
  $('#source-status').textContent = 'Loading source…';
  $('#source-more').hidden = true;
  $('#source-copy').disabled = true;
  $('#source-download').disabled = true;
  if (!$('#source-dialog').open) $('#source-dialog').showModal();
  await loadSource(version);
}
async function loadSource(version = state.sourceVersion) {
  const source = state.source;
  if (!source) return;
  $('#source-more').disabled = true;
  $('#source-status').textContent = 'Loading source…';
  try {
    const result = await api(endpoint('/api/source', { kind: source.kind, id: source.id, field: source.field, offset: source.offset, limit: 16000 }));
    if (version !== state.sourceVersion) return;
    $('#source-text').textContent += result.text;
    source.offset = result.offset + Array.from(result.text).length;
    source.totalLength = result.totalLength;
    source.hasMore = result.hasMore;
    $('#source-meta').textContent = `${result.sourceLabel || source.id} · ${source.offset.toLocaleString()} of ${count(result.totalLength)} characters loaded`;
    $('#source-status').textContent = result.hasMore ? 'More of this source is available.' : 'End of original source.';
    $('#source-more').hidden = !result.hasMore;
    $('#source-more').textContent = 'Load next section';
    $('#source-copy').disabled = source.offset === 0;
    $('#source-download').disabled = source.offset === 0;
  } catch (error) {
    if (version === state.sourceVersion) {
      $('#source-status').textContent = error.message;
      $('#source-more').hidden = false;
      $('#source-more').textContent = 'Retry section';
    }
  } finally {
    if (version === state.sourceVersion) $('#source-more').disabled = false;
  }
}
async function copyLoadedSource() {
  if (!state.source || !state.source.offset) return;
  const version = state.sourceVersion;
  const text = $('#source-text').textContent;
  const button = $('#source-copy');
  button.disabled = true;
  try {
    await navigator.clipboard.writeText(text);
    if (version === state.sourceVersion) $('#source-status').textContent = 'Copied the currently loaded text. Unloaded sections are not included.';
  } catch {
    if (version === state.sourceVersion) $('#source-status').textContent = 'The browser blocked clipboard access. Download the loaded text to save a local copy.';
  } finally {
    if (version === state.sourceVersion) button.disabled = false;
  }
}
function downloadLoadedSource() {
  const source = state.source;
  if (!source || !source.offset) return;
  const blob = new Blob([$('#source-text').textContent], { type: 'text/plain;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeId = String(source.id).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'source';
  link.href = objectUrl;
  link.download = `${source.kind}-${safeId}-loaded-0-${source.offset}.txt`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  $('#source-status').textContent = 'Prepared a local text download of the currently loaded range. Unloaded sections are not included.';
}
const dialogHeader = (context, title, description = '') => `<header class="dialog-heading"><div><h2 id="dialog-title">${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : `<p class="dialog-subtitle">${esc(context)}</p>`}</div><button class="icon-button" type="button" data-close="action-dialog" aria-label="Close dialog">${icon('close')}</button></header>`;
function openDialog(markup) {
  $('#dialog-content').innerHTML = markup;
  const dialog = $('#action-dialog');
  if (!dialog.open) dialog.showModal();
  const focusTarget = $('form input:not([type="hidden"]), form textarea, form select', dialog) || $('.dialog-footer button', dialog) || $('button', dialog);
  focusTarget?.focus();
}
function showAccess() {
  openDialog(`${dialogHeader('Local access','Connect to this workspace','Use the access token from the local server URL. It is kept only in this browser tab’s session.')}<form id="access-form"><div class="dialog-body"><div class="form-field"><label for="access-token">Access token</label><input type="password" id="access-token" name="token" autocomplete="off" required placeholder="Paste the token printed by the server"><small>The token is sent only to this workbench’s same-origin API.</small></div><div class="dialog-message" role="status"></div></div><footer class="dialog-footer"><button type="button" class="button quiet" data-close="action-dialog">Cancel</button><button class="button primary" type="submit">Connect workspace</button></footer></form>`);
}
const nativeCollaborationPrefix = /^\s*(?:\[\/(boost|swarm|teamwork)\]\\?\(slashCommand;\1\\?\)|[/$](?:boost|swarm|teamwork))(?=\s|$|[:：])/i;
function collaborationFields() {
  return `<div class="form-field"><label for="collaboration-mode">Collaboration</label><select id="collaboration-mode" name="collaborationMode"><option value="">Standard task</option><option value="auto">Auto · Lead selects workflow</option><option value="boost">Boost · draft, challenge, retest</option><option value="swarm">Swarm · independent tracks</option><option value="teamwork">Teamwork · approved milestones</option></select><small>Choose a workflow or begin the instructions with /boost, /swarm, or /teamwork.</small></div>`;
}
function updateCollaborationForm(form) {
  const native = Boolean(form.elements.collaborationMode.value || nativeCollaborationPrefix.test(form.elements.prompt.value));
  const manual = $('[data-manual-task-fields]', form);
  if (manual) manual.hidden = native;
  const advanced = $('[data-advanced-task-fields]', form);
  if (advanced) advanced.hidden = native;
  const button = $('[type="submit"]', form);
  if (!button.disabled) button.textContent = native ? 'Prepare collaboration' : 'Create task';
}
function workPlanFields() {
  if (!state.capabilities?.workRunsAvailable) {
    return '<p class="hint">For work modes, open the workbench from a bound Codex coordinator session.</p>';
  }
  return `<div class="form-field">
    <label for="task-work-mode">Work mode</label>
    <select id="task-work-mode" name="workMode" aria-describedby="task-work-plan-help">
      <option value="auto">Automatic</option>
      <option value="single">Single</option>
      <option value="parallel">Parallel</option>
      <option value="investigate">Investigate</option>
      <option value="milestone">Milestone</option>
    </select>
  </div>
  <div class="form-field">
    <label for="task-work-plan">Work plan (JSON)</label>
    <textarea id="task-work-plan" name="workPlan" rows="5" spellcheck="false" aria-describedby="task-work-plan-help" placeholder='{"members": [], "steps": [], "requirements": []}'></textarea>
    <small id="task-work-plan-help">Required for parallel, investigate, and milestone. Declare members by memberId and agent, steps by stepId and memberId, and delivery requirements by requirementId. Use dependsOn for step dependencies and stepIds to connect a requirement to its evidence. Multi-member runs require existing conversation bindings.</small>
  </div>`;
}
function showCreate() {
  openDialog(`${dialogHeader('New task','Give the work a clear shape','Create a scoped assignment. Creating a task runs preflight; it does not dispatch a provider.')}<form id="create-form"><div class="dialog-body"><div class="form-field"><label for="task-title">Task title</label><input id="task-title" name="title" required maxlength="200" placeholder="What should this contribution resolve?"></div><div class="form-field"><label for="task-prompt">Instructions and completion conditions</label><textarea id="task-prompt" name="prompt" required rows="5" placeholder="Describe the question, relevant context, and what a useful result includes."></textarea></div>${collaborationFields()}<div class="form-grid" data-manual-task-fields><div class="form-field"><label for="task-owner">Assign to</label><select id="task-owner" name="assignedTo"><option value="codex">Codex</option><option value="claude-code">Claude Code</option><option value="antigravity">Antigravity</option></select></div><div class="form-field"><label for="task-role">Role <span class="optional">optional</span></label><input id="task-role" name="role" placeholder="e.g. implementation"></div><div class="form-field"><label for="task-model">Requested model <span class="optional">optional for creation</span></label><input id="task-model" name="requiredModel" placeholder="Explicit model identity"><small>Required before dispatch. An available CLI does not verify model access.</small></div><div class="form-field"><label for="task-priority">Priority</label><select id="task-priority" name="priority"><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option><option value="low">Low</option></select></div><div class="form-field"><label for="task-isolation">Isolation profile</label><select id="task-isolation" name="isolationProfile"><option value="shared">Shared (default)</option><option value="blind_review">Blind review (no thread fan-out)</option><option value="blind_analysis">Blind analysis (no thread fan-out)</option></select></div></div><hr class="form-divider"><div class="form-grid"><div class="form-field"><label for="task-read">Read roots</label><textarea id="task-read" name="readRoots" rows="2" class="short-textarea">.</textarea><small>One project-relative path per line.</small></div><div class="form-field"><label for="task-write">Write roots</label><textarea id="task-write" name="writeRoots" rows="2" class="short-textarea" placeholder="No write roots by default"></textarea><small>Paths must remain inside the project.</small></div></div><div data-advanced-task-fields><div class="form-field space-top-16 no-bottom"><label for="task-session">Required conversation ID <span class="optional">optional</span></label><input id="task-session" name="requiredConversationId" placeholder="Leave empty for a new binding"></div><hr class="form-divider">${workPlanFields()}</div><div class="scope-note"><strong>Action scope</strong><p>The assignment is saved to the selected project. Review its preflight result before choosing the separate Dispatch action.</p></div><div class="dialog-message" role="status"></div></div><footer class="dialog-footer"><button type="button" class="button quiet" data-close="action-dialog">Cancel</button><button type="submit" class="button primary">${icon('plus')}Create task</button></footer></form>`);
}
async function createBoundFollowup() {
  const task = state.detail?.task;
  if (!task) return;
  try {
    const original = await api(endpoint('/api/source', { kind: 'task', id: task.id, field: 'prompt', limit: 64000 }));
    if (original.hasMore) { toast('This brief exceeds the task form limit. Read the full source and create a scoped follow-up.'); return; }
    showCreate();
    const form = $('#create-form');
    const values = { title: task.title, prompt: original.text, assignedTo: task.assignedTo, role: task.role || '', priority: task.priority || 'normal', readRoots: (task.readRoots || ['.']).join('\n'), writeRoots: (task.writeRoots || []).join('\n') };
    for (const [name, value] of Object.entries(values)) if (form.elements.namedItem(name)) form.elements.namedItem(name).value = value;
    form.elements.namedItem('requiredModel')?.focus();
  } catch (error) { toast(error.message); }
}
function showMessage(replyId, resolveHandback = false, decisionId = null) {
  const task = state.detail?.task;
  if (!task) return;
  const reply = replyId ? (state.detail.messages || []).find(message => message.id === replyId) : null;
  const decision = decisionId ? task.workflow?.decisions?.[decisionId] : null;
  const recipient = reply?.fromAgent || task.assignedTo;
  const senderDefault = reply?.toAgent || (recipient === (task.fromAgent || 'codex') ? (['codex','claude-code','antigravity'].find(a => a !== recipient) || 'codex') : (task.fromAgent || 'codex'));
  openDialog(`${dialogHeader(resolveHandback ? 'Answer & resume' : reply ? 'Reply to message' : 'Task message', resolveHandback ? 'Provide human direction and clear the attention flag' : reply ? 'Continue the conversation' : 'Add context to the work', `Task: ${task.title}`)}<form id="message-form" data-task="${esc(task.id)}" data-reply="${esc(reply?.id || '')}" data-resolve-handback="${resolveHandback ? 'true' : ''}" data-decision="${esc(decisionId || '')}" data-event="${esc(decisionId ? `answer-${decisionId}-${Date.now()}` : '')}"><div class="dialog-body">${resolveHandback && (task.humanAction?.question || task.handback?.summary) ? `<div class="scope-note"><strong>Escalation reason (${esc(task.handback?.reasonCode || 'attention')})</strong><p>${esc(task.humanAction?.question || task.handback?.summary)}</p></div>` : ''}${decision ? `<div class="scope-note"><strong>Decision</strong><p>${esc(decision.question)}</p>${decision.options?.length ? `<p>${decision.options.map((option, i) => `${i + 1}. ${esc(option)}`).join('<br>')}</p>` : ''}</div>` : ''}${reply ? `<div class="scope-note"><strong>Replying to ${esc(person(reply.fromAgent))}</strong><p>${esc(reply.preview || reply.subject || 'Message ' + reply.id)}</p></div>` : ''}<div class="form-grid"><div class="form-field"><label for="message-from">Send on behalf of</label><select id="message-from" name="fromAgent">${['codex','claude-code','antigravity'].map(id => `<option value="${id}" ${id === senderDefault ? 'selected' : ''}>${esc(person(id))}</option>`).join('')}</select></div><div class="form-field"><label for="message-to">To</label><select id="message-to" name="toAgent">${['codex','claude-code','antigravity'].map(id => `<option value="${id}" ${id === recipient ? 'selected' : ''}>${esc(person(id))}</option>`).join('')}</select></div></div><div class="form-field space-top-16"><label for="message-subject">Subject <span class="optional">optional</span></label><input id="message-subject" name="subject" value="${esc(resolveHandback ? `[Human Answer] ${task.title}` : reply?.subject ? `Re: ${reply.subject.replace(/^Re:\s*/i,'')}` : '')}" maxlength="500"></div><div class="form-field"><label for="message-content">Message</label><textarea id="message-content" name="content" rows="6" required placeholder="Share a finding, answer the escalated question, or clarify the scope."></textarea></div><div class="scope-note">This records your user-initiated workbench message with human priority. It is not autonomous model output.${state.snapshot.control?.paused ? ' Execution is paused; automatic follow-up remains held.' : ''}</div><div class="dialog-message" role="status"></div></div><footer class="dialog-footer"><button type="button" class="button quiet" data-close="action-dialog">Cancel</button><button type="submit" class="button primary">${icon('send')}${resolveHandback ? 'Answer & resume' : reply ? 'Send reply' : 'Send message'}</button></footer></form>`);
}
function showDispatch() {
  const task = state.detail?.task;
  if (!task) return;
  const provider = state.capabilities?.providers?.find(item => item.id === task.assignedTo);
  openDialog(`${dialogHeader('Explicit dispatch','Start this assignment?','This admits one provider operation with the recorded task, model, scope, and session bindings.')}<form id="dispatch-form" data-task="${esc(task.id)}"><div class="dialog-body"><div class="confirmation-summary"><h3>${esc(task.title)}</h3><dl class="detail-meta"><dt>Provider</dt><dd>${esc(person(task.assignedTo))}</dd><dt>Requested model</dt><dd>${esc(task.requiredModel || 'Not recorded')}</dd><dt>Session</dt><dd class="mono-id">${esc(task.boundConversationId || task.requiredConversationId || 'New binding')}</dd><dt>Read roots</dt><dd>${esc((task.readRoots || []).join(', ') || 'None recorded')}</dd><dt>Write roots</dt><dd>${esc((task.writeRoots || []).join(', ') || 'None recorded')}</dd></dl></div><p class="capability">${icon('info')} CLI ${provider?.executableAvailable === true ? 'found' : provider?.executableAvailable === false ? 'unavailable' : 'availability unknown'}; authentication ${esc(provider?.authentication || 'not verified')}.</p><div class="form-grid space-top-20"><div class="form-field"><label for="dispatch-effort">Effort</label><select id="dispatch-effort" name="effort"><option value="low">Low (default)</option><option value="medium">Medium</option><option value="high">High</option></select></div><div class="form-field"><label for="dispatch-timeout">Timeout (seconds)</label><input id="dispatch-timeout" name="timeoutSeconds" type="number" min="1" max="600" step="1" value="120" required></div></div><div class="scope-note">${state.snapshot.mode === 'demo' ? '<strong>Simulated demo operation</strong><p>No provider will be contacted.</p>' : '<strong>This can start a real provider call.</strong><p>Provider permissions and model access must be available. A successful operation does not mark the task complete or accept its scientific result.</p>'}</div><div class="dialog-message" role="status"></div></div><footer class="dialog-footer"><button type="button" class="button quiet" data-close="action-dialog">Cancel</button><button type="submit" class="button primary">${icon('play')}${state.snapshot.mode === 'demo' ? 'Simulate dispatch' : 'Dispatch task'}</button></footer></form>`);
}
function showControl() {
  if (!state.snapshot) return;
  const paused = state.snapshot.control?.paused;
  openDialog(`${dialogHeader('Execution control', paused ? 'Resume new work?' : 'Pause new work?', paused ? 'Pending work can continue under its existing routes and bindings.' : 'Hold new provider execution and automatic continuation across the bridge.')}<form id="control-form" data-paused="${!paused}"><div class="dialog-body"><div class="scope-note">${paused ? '<p>Resume allows pending work to continue. It preserves each route’s enabled or disabled setting and its session binding.</p>' : '<p>Already admitted operations may finish. Pause does not kill processes or change task completion states.</p>'}<p>Reads, task creation, messages, results, and validation remain available.</p>${state.snapshot.mode === 'demo' ? '<p><strong>Demo:</strong> this changes only this server’s fictional in-memory state.</p>' : ''}</div><div class="form-field"><label for="control-reason">Reason <span class="optional">optional</span></label><textarea name="reason" id="control-reason" rows="3" class="medium-textarea" placeholder="Leave context for the next person."></textarea></div><div class="dialog-message" role="status"></div></div><footer class="dialog-footer"><button class="button quiet" type="button" data-close="action-dialog">Cancel</button><button class="button ${paused ? 'primary' : 'danger'}" type="submit">${icon(paused ? 'play' : 'pause')}${paused ? 'Resume new work' : 'Pause new work'}</button></footer></form>`);
}
async function submitForm(form) {
  const data = Object.fromEntries(new FormData(form));
  const message = $('.dialog-message', form);
  const submit = $('[type="submit"]', form);
  const original = submit.innerHTML;
  message.innerHTML = '';
  submit.disabled = true;
  submit.textContent = 'Saving…';
  try {
    if (form.id === 'access-form') {
      token = data.token.trim();
      try { sessionStorage.setItem(tokenKey, token); } catch {}
      await api('/api/snapshot');
      $('#action-dialog').close();
      await refresh();
      return;
    }
    if (form.id === 'create-form') {
      const native = Boolean(data.collaborationMode || nativeCollaborationPrefix.test(data.prompt));
      const roots = value => value.split('\n').map(p => p.trim()).filter(Boolean);
      const body = { title: data.title.trim(), prompt: native ? data.prompt : data.prompt.trim(), priority: data.priority, readRoots: roots(data.readRoots), writeRoots: roots(data.writeRoots) };
      if (native) {
        if (data.collaborationMode) body.collaborationMode = data.collaborationMode;
      } else {
        body.assignedTo = data.assignedTo;
        body.isolationProfile = data.isolationProfile || 'shared';
        for (const key of ['role','requiredModel','requiredConversationId']) if (data[key].trim()) body[key] = data[key].trim();
        if (data.workMode) body.workMode = data.workMode;
        if (data.workPlan?.trim()) {
          try { body.workPlan = JSON.parse(data.workPlan); }
          catch { throw new Error('Enter a valid JSON work plan.'); }
        }
      }
      const result = await api('/api/tasks', { method: 'POST', body });
      const collaboration = result.collaboration;
      const heading = collaboration ? 'Collaboration prepared' : 'Task created';
      const next = collaboration ? collaborationActions[collaboration.next?.action] : 'Review preflight before starting execution.';
      openDialog(`${dialogHeader(heading, collaboration ? 'The intake is recorded' : 'The assignment is recorded', next)}<div class="dialog-body"><div class="confirmation-summary"><h3>${esc(result.task.title)}</h3><p class="hint">${esc(result.task.id)} · ${esc(person(result.task.assignedTo))}</p></div><div class="${result.preflight?.ok ? 'inline-success' : 'scope-note'} space-top-20">${result.preflight?.ok ? 'Preflight checks passed for the recorded scope.' : 'Preflight does not report ready. Inspect its findings before dispatch.'}</div><details class="record-disclosure"><summary>View preflight record</summary><pre class="preflight-list record-json">${esc(JSON.stringify(result.preflight, null, 2))}</pre></details><p class="hint">Task creation has not started a provider.</p></div><footer class="dialog-footer"><button type="button" class="button quiet" data-close="action-dialog">Close</button><button type="button" class="button primary" data-action="inspect-created" data-id="${esc(result.task.id)}">Inspect task</button></footer>`);
      await refresh();
      await selectTask(result.task.id, false);
      return;
    }
    if (form.id === 'collaboration-instruction-form') {
      const taskId = form.dataset.task;
      await api('/api/tasks/' + encodeURIComponent(taskId) + '/collaboration-instructions', { method: 'POST', body: { content: data.content, eventId: crypto.randomUUID() } });
      $('#action-dialog').close();
      toast('Instruction recorded for the bound Lead.');
      await selectTask(taskId);
      return;
    }
    if (form.id === 'message-form') {
      const body = { taskId: form.dataset.task, fromAgent: data.fromAgent, toAgent: data.toAgent, content: data.content.trim(), ...(form.dataset.resolveHandback === 'true' ? { resolveHandback: true } : {}) };
      if (data.subject.trim()) body.subject = data.subject.trim();
      if (form.dataset.reply) body.replyTo = form.dataset.reply;
      if (form.dataset.decision) { body.decisionId = form.dataset.decision; body.eventId = form.dataset.event; }
      const receipt = await api('/api/messages', { method: 'POST', body });
      openDialog(`${dialogHeader('Message recorded','Your context is saved','Delivery and processing depend on the recorded receipt and route.')}<div class="dialog-body"><div class="inline-success">${form.dataset.decision ? 'Decision answer recorded for ' : form.dataset.resolveHandback === 'true' ? 'Human answer recorded and attention flag cleared for ' : form.dataset.reply ? 'Reply saved to ' : 'Message saved to '}${esc(form.dataset.task)}.</div><p class="hint">${esc(person(body.fromAgent))} → ${esc(person(body.toAgent))}</p><details class="record-disclosure"><summary>View message receipt</summary><pre class="preflight-list record-json">${esc(JSON.stringify(receipt, null, 2))}</pre></details></div><footer class="dialog-footer"><button type="button" class="button primary" data-close="action-dialog">Done</button></footer>`);
      await refresh();
      return;
    }
    if (form.id === 'dispatch-form') {
      const operation = await api('/api/tasks/' + encodeURIComponent(form.dataset.task) + '/dispatch', { method: 'POST', body: { effort: data.effort, timeoutSeconds: Number(data.timeoutSeconds) } });
      $('#action-dialog').close();
      if (state.detail?.task.id === form.dataset.task) { state.detail.operation = operation; renderTaskInspector(); }
      else await selectTask(form.dataset.task);
      toast('Dispatch operation accepted. Follow its recorded status in the inspector.');
      pollOperation(operation.id, form.dataset.task);
      await refresh();
      return;
    }
    if (form.id === 'control-form') {
      const control = await api('/api/control', { method: 'POST', body: { paused: form.dataset.paused === 'true', ...(data.reason.trim() ? { reason: data.reason.trim() } : {}) } });
      $('#action-dialog').close();
      toast(control.paused ? 'New execution is paused. Already admitted operations may finish.' : 'Execution resumed with existing route settings.');
      await refresh();
    }
  } catch (error) {
    message.innerHTML = `<div class="inline-error">${esc(error.message)}${error.status === 403 ? ' Check the token, local origin, and project permissions.' : ''}${error.details ? `<br>${esc(typeof error.details === 'string' ? error.details : JSON.stringify(error.details))}` : ''}</div>`;
  } finally {
    if (submit.isConnected) { submit.disabled = false; submit.innerHTML = original; }
  }
}
function clearFilters() {
  state.query = ''; state.agent = ''; state.phase = ''; state.kind = ''; state.recordState = '';
  $('#search').value = ''; $('#agent-filter').value = ''; $('#phase-filter').value = '';
  loadView();
}
function applyTheme(mode) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (mode === 'dark' || mode === 'light') root.dataset.theme = mode;
  else delete root.dataset.theme;
  const isDark = root.dataset.theme === 'dark' || (!root.dataset.theme && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches);
  const button = $('#theme-toggle');
  if (button) {
    const labelText = isDark ? 'Switch to light mode' : 'Switch to dark mode';
    button.innerHTML = `${icon(isDark ? 'sun' : 'moon')}<span>${isDark ? 'Light mode' : 'Dark mode'}</span>`;
    button.setAttribute('aria-label', labelText);
    button.setAttribute('title', labelText);
    button.setAttribute('aria-pressed', String(isDark));
  }
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', isDark ? '#0F151F' : '#F3F6FA');
}
function highlightGraphFocus(element) {
  const svg = element?.closest?.('.collaboration-graph');
  const readout = svg?.parentElement?.querySelector('.map-readout') || $('#map-readout');
  if (!svg) return;
  const node = element.closest?.('.graph-node');
  const edge = element.closest?.('.graph-edge');
  const focusKey = node ? `n:${node.dataset.id}` : edge ? `e:${edge.dataset.from}:${edge.dataset.to}` : '';
  if (svg.dataset.focusKey === focusKey) return;
  svg.dataset.focusKey = focusKey;
  for (const el of svg.querySelectorAll('.is-highlighted')) el.classList.remove('is-highlighted');
  if (!node && !edge) {
    svg.classList.remove('has-focus');
    if (readout) readout.textContent = readout.dataset.defaultReadout || 'Select any participant or directed flow arrow to inspect recorded work and messages.';
    return;
  }
  svg.classList.add('has-focus');
  if (node) {
    const id = node.dataset.id;
    node.classList.add('is-highlighted');
    for (const e of svg.querySelectorAll('.graph-edge')) {
      if (e.dataset.from === id || e.dataset.to === id) {
        e.classList.add('is-highlighted');
        const peer = e.dataset.from === id ? e.dataset.to : e.dataset.from;
        for (const n of svg.querySelectorAll('.graph-node')) if (n.dataset.id === peer) n.classList.add('is-highlighted');
      }
    }
    if (readout) readout.textContent = node.dataset.readout || '';
  } else if (edge) {
    edge.classList.add('is-highlighted');
    for (const n of svg.querySelectorAll('.graph-node')) {
      if (n.dataset.id === edge.dataset.from || n.dataset.id === edge.dataset.to) n.classList.add('is-highlighted');
    }
    if (readout) readout.textContent = edge.dataset.readout || '';
  }
}
function highlightLineageFocus(element) {
  const svg = element?.closest?.('.lineage-svg');
  const panel = svg?.closest?.('.lineage-panel');
  const readout = panel?.querySelector('.lineage-readout');
  if (!svg) return;
  const node = element.closest?.('.lineage-node');
  const focusId = node ? String(node.dataset.id) : '';
  if (svg.dataset.focusId === focusId) return;
  svg.dataset.focusId = focusId;
  const hoverClasses = ['is-hover-chain', 'is-hover-focus', 'is-hover-upstream', 'is-hover-downstream'];
  for (const el of svg.querySelectorAll('.is-hover-chain, .is-hover-focus, .is-hover-upstream, .is-hover-downstream')) {
    for (const cls of hoverClasses) el.classList.remove(cls);
  }
  if (!node) {
    svg.classList.remove('has-hover');
    for (const e of svg.querySelectorAll('.lineage-edge')) {
      const defMarker = e.dataset.defaultMarker || (e.classList.contains('active') ? 'url(#lineage-arrow-active)' : 'url(#lineage-arrow)');
      e.setAttribute('marker-end', defMarker);
    }
    if (readout) readout.textContent = readout.dataset.defaultReadout || 'Select or hover any evidence record to trace its upstream dependencies and derived claims.';
    return;
  }
  const { upstream, downstream } = evidenceChainSets(state.items, focusId);
  const upSet = new Set([focusId, ...upstream]);
  const downSet = new Set([focusId, ...downstream]);
  svg.classList.add('has-hover');
  for (const n of svg.querySelectorAll('.lineage-node')) {
    const nid = String(n.dataset.id);
    if (nid === focusId) {
      n.classList.add('is-hover-chain', 'is-hover-focus');
    } else if (upstream.has(nid)) {
      n.classList.add('is-hover-chain', 'is-hover-upstream');
    } else if (downstream.has(nid)) {
      n.classList.add('is-hover-chain', 'is-hover-downstream');
    }
  }
  for (const e of svg.querySelectorAll('.lineage-edge')) {
    const fromId = String(e.dataset.from), toId = String(e.dataset.to);
    const isUp = upSet.has(fromId) && upSet.has(toId);
    const isDown = downSet.has(fromId) && downSet.has(toId);
    if (isUp || isDown) {
      e.classList.add('is-hover-chain');
      e.classList.add(isDown && (!isUp || fromId === focusId) ? 'is-hover-downstream' : 'is-hover-upstream');
      e.setAttribute('marker-end', 'url(#lineage-arrow-active)');
    } else {
      e.setAttribute('marker-end', 'url(#lineage-arrow)');
    }
  }
  if (readout) readout.textContent = node.dataset.readout || '';
}
function highlightDagFocus(element) {
  const svg = element?.closest?.('.dag-svg');
  const panel = svg?.closest?.('.work-run-dag');
  const readout = panel?.querySelector('.dag-readout');
  if (!svg) return;
  let node = element.closest?.('.dag-node');
  if (!node && svg.dataset.pinnedId) {
    for (const candidate of svg.querySelectorAll('.dag-node')) {
      if (String(candidate.dataset.stepId || '') === svg.dataset.pinnedId) { node = candidate; break; }
    }
  }
  const focusId = node ? String(node.dataset.stepId || '') : '';
  if (svg.dataset.focusId === focusId) return;
  svg.dataset.focusId = focusId;
  for (const el of svg.querySelectorAll('.is-highlighted, .is-focused')) el.classList.remove('is-highlighted', 'is-focused');
  if (!node) {
    svg.classList.remove('has-focus');
    if (readout) readout.textContent = readout.dataset.defaultReadout || '';
    return;
  }
  svg.classList.add('has-focus');
  node.classList.add('is-highlighted', 'is-focused');
  for (const e of svg.querySelectorAll('.dag-edge')) {
    if (e.dataset.from === focusId || e.dataset.to === focusId) {
      e.classList.add('is-highlighted');
      const peerId = e.dataset.from === focusId ? e.dataset.to : e.dataset.from;
      for (const n of svg.querySelectorAll('.dag-node')) {
        if (n.dataset.stepId === peerId) n.classList.add('is-highlighted');
      }
    }
  }
  if (readout) readout.textContent = node.dataset.readout || '';
}
function toggleDagPin(node) {
  const svg = node?.closest?.('.dag-svg');
  if (!svg || !node) return;
  const stepId = String(node.dataset.stepId || '');
  const nextPin = svg.dataset.pinnedId === stepId ? '' : stepId;
  svg.dataset.pinnedId = nextPin;
  for (const n of svg.querySelectorAll('.dag-node')) {
    const pinned = Boolean(nextPin) && String(n.dataset.stepId || '') === nextPin;
    n.classList.toggle?.('is-pinned', pinned);
    if (!n.classList.toggle) { if (pinned) n.classList.add('is-pinned'); else n.classList.remove('is-pinned'); }
    n.setAttribute?.('aria-pressed', String(pinned));
  }
  delete svg.dataset.focusId;
  highlightDagFocus(nextPin ? node : svg);
}
function highlightMatrixFocus(element) {
  const table = element?.closest?.('.exchange-matrix');
  const panel = table?.closest?.('.map-panel');
  const readout = panel?.querySelector('.map-readout');
  if (!table) return;
  const cell = element.closest?.('td[data-row][data-col]');
  const focusKey = cell ? `${cell.dataset.row}::${cell.dataset.col}` : '';
  if (table.dataset.focusKey === focusKey) return;
  table.dataset.focusKey = focusKey;
  for (const el of table.querySelectorAll('.is-matrix-row')) el.classList.remove('is-matrix-row');
  for (const el of table.querySelectorAll('.is-matrix-col')) el.classList.remove('is-matrix-col');
  if (!cell) {
    if (readout) readout.textContent = readout.dataset.defaultReadout || '';
    return;
  }
  const rowId = cell.dataset.row, colId = cell.dataset.col;
  for (const tr of table.querySelectorAll('tbody tr[data-row]')) {
    if (tr.dataset.row === rowId) tr.classList.add('is-matrix-row');
  }
  for (const el of table.querySelectorAll('[data-col]')) {
    if (el.dataset.col === colId) el.classList.add('is-matrix-col');
  }
  const btn = cell.querySelector?.('.matrix-cell');
  if (readout) readout.textContent = btn?.dataset?.readout || cell.dataset.readout || readout.dataset.defaultReadout || '';
}
document.addEventListener('click',async event=>{
  const close = event.target.closest('[data-close]');
  if (close) { $('#' + close.dataset.close).close(); return; }
  const target = event.target.closest('[data-action]');
  if (!target) {
    const dagNode = event.target.closest('.dag-node');
    if (dagNode) { toggleDagPin(dagNode); return; }
    const row = event.target.closest('[data-task-row]');
    if (row) selectTask(row.dataset.taskRow);
    return;
  }
  const action = target.dataset.action, id = target.dataset.id;
  if (action === 'refresh') refresh();
  if (action === 'reload-view') loadView();
  if (action === 'access') showAccess();
  if (action === 'create') showCreate();
  if (action === 'clear') clearFilters();
  if (action === 'project') projectInspector();
  if (action === 'task') selectTask(id);
  if (action === 'evidence') selectEvidence(id);
  if (action === 'participant') {
    ++state.detailVersion; clearTimeout(state.pollTimer);
    state.selection = { type: 'participant', id }; state.detail = null;
    renderParticipantInspector(id); showInspector(); renderView();
  }
  if (action === 'exchange') selectExchange(target.dataset.from, target.dataset.to);
  if (action === 'exchange-more') selectExchange(target.dataset.from, target.dataset.to, false, true);
  if (action === 'participant-tasks') {
    state.agent = id; $('#agent-filter').value = id; location.hash = 'tasks';
    if (state.view === 'tasks') loadView();
  }
  if (action === 'phase-filter') {
    const nextPhase = target.dataset.phase || '';
    state.phase = state.phase === nextPhase ? '' : nextPhase;
    $('#phase-filter').value = state.phase;
    loadView();
  }
  if (action === 'source') openSource(target.dataset.kind, id, target.dataset.title, target.dataset.field);
  if (action === 'event') {
    if (target.dataset.kind === 'validation' && target.dataset.task) {
      await selectTask(target.dataset.task);
      state.detailTab = 'validations';
      if (state.detail) renderTaskInspector();
    } else openSource(target.dataset.kind, id, 'Original ' + target.dataset.kind);
  }
  if (action === 'layout') { state.taskLayout = target.dataset.layout; renderTasks(); }
  if (action === 'map-layout') { state.mapLayout = target.dataset.layout; renderView(); }
  if (action === 'evidence-layout') { state.evidenceLayout = target.dataset.layout; renderEvidence(); }
  if (action === 'kind') { state.kind = target.dataset.kind; loadView(); }
  if (action === 'load-more') loadView(true);
  if (action === 'detail-tab') {
    state.detailTab = target.dataset.tab;
    renderTaskInspector();
    $('#tab-' + state.detailTab)?.focus();
    if (state.detailTab === 'board' && !state.detail.board) loadCollaborationBoard();
  }
  if (action === 'board-refresh') loadCollaborationBoard();
  if (action === 'collaboration-instruction') showCollaborationInstruction();
  if (action === 'detail-more') loadDetailMore(target.dataset.tab);
  if (action === 'bind-followup') createBoundFollowup();
  if (action === 'compose-message') showMessage();
  if (action === 'reply') showMessage(id);
  if (action === 'dispatch') showDispatch();
  if (action === 'answer-decision') showMessage(null, false, id);
  if (action === 'answer-attention') { await selectTask(id, false); if (state.detail) showMessage(null, true); }
  if (action === 'router-mode') {
    const mode = target.dataset.mode;
    if (!mode || target.disabled) return;
    const buttons = [...document.querySelectorAll('.router-option')];
    buttons.forEach(b => { b.disabled = true; });
    try {
      await api('/api/router-mode', { method: 'POST', body: { mode } });
      toast(`Research Router mode set to ${label(mode).toLowerCase()}.`);
      await refresh();
    } catch (error) {
      toast(error.message);
      if (state.snapshot) renderProject();
    }
  }
  if (action === 'retry-delivery') {
    target.disabled = true;
    try {
      await api('/api/tasks/' + encodeURIComponent(id) + '/retry-delivery', { method: 'POST', body: {} });
      toast('Delivery circuit breaker reset; human-priority wakeup queued.');
      await refresh();
    } catch (error) { toast(error.message); target.disabled = false; }
  }
  if (action === 'approve-decision') {
    target.disabled = true;
    try {
      await api('/api/decisions/' + encodeURIComponent(id) + '/approve', { method: 'POST', body: {} });
      toast('Shadow dispatch proposal approved with human priority.');
      await refresh();
    } catch (error) { toast(error.message); target.disabled = false; }
  }
  if (action === 'inspect-created') { $('#action-dialog').close(); selectTask(id); }
  if (action === 'close-inspector') { $('#inspector').classList.remove('is-open'); }
});
document.addEventListener('pointerover', event => {
  const interactive = event.target?.closest?.('.graph-node, .graph-edge');
  if (interactive) highlightGraphFocus(interactive);
  const lineageNode = event.target?.closest?.('.lineage-node');
  if (lineageNode) highlightLineageFocus(lineageNode);
  const dagNode = event.target?.closest?.('.dag-node');
  if (dagNode) highlightDagFocus(dagNode);
  const matrixCell = event.target?.closest?.('.exchange-matrix td[data-row][data-col]');
  if (matrixCell) highlightMatrixFocus(matrixCell);
});
document.addEventListener('pointerout', event => {
  const svg = event.target?.closest?.('.collaboration-graph');
  if (svg && (!event.relatedTarget || !event.relatedTarget.closest?.('.graph-node, .graph-edge'))) {
    highlightGraphFocus(svg);
  }
  const lineageSvg = event.target?.closest?.('.lineage-svg');
  if (lineageSvg && (!event.relatedTarget || !event.relatedTarget.closest?.('.lineage-node'))) {
    highlightLineageFocus(lineageSvg);
  }
  const dagSvg = event.target?.closest?.('.dag-svg');
  if (dagSvg && (!event.relatedTarget || !event.relatedTarget.closest?.('.dag-node'))) {
    highlightDagFocus(dagSvg);
  }
  const matrixTable = event.target?.closest?.('.exchange-matrix');
  if (matrixTable && (!event.relatedTarget || !event.relatedTarget.closest?.('.exchange-matrix td[data-row][data-col]'))) {
    highlightMatrixFocus(matrixTable);
  }
});
document.addEventListener('focusin', event => {
  const interactive = event.target.closest?.('.graph-node, .graph-edge');
  if (interactive) highlightGraphFocus(interactive);
  const lineageNode = event.target.closest?.('.lineage-node');
  if (lineageNode) highlightLineageFocus(lineageNode);
  const dagNode = event.target.closest?.('.dag-node');
  if (dagNode) highlightDagFocus(dagNode);
  const matrixCell = event.target.closest?.('.exchange-matrix td[data-row][data-col]');
  if (matrixCell) highlightMatrixFocus(matrixCell);
});
document.addEventListener('focusout', event => {
  const svg = event.target.closest?.('.collaboration-graph');
  if (svg && (!event.relatedTarget || !svg.contains(event.relatedTarget))) highlightGraphFocus(svg);
  const lineageSvg = event.target.closest?.('.lineage-svg');
  if (lineageSvg && (!event.relatedTarget || !lineageSvg.contains(event.relatedTarget))) highlightLineageFocus(lineageSvg);
  const dagSvg = event.target.closest?.('.dag-svg');
  if (dagSvg && (!event.relatedTarget || !dagSvg.contains(event.relatedTarget))) highlightDagFocus(dagSvg);
  const matrixTable = event.target.closest?.('.exchange-matrix');
  if (matrixTable && (!event.relatedTarget || !event.relatedTarget.closest?.('.exchange-matrix td[data-row][data-col]'))) highlightMatrixFocus(matrixTable);
});
document.addEventListener('submit', event => {
  if (event.target.id === 'filter-form') { event.preventDefault(); loadView(); }
  else if (['access-form','create-form','message-form','dispatch-form','control-form','collaboration-instruction-form'].includes(event.target.id)) {
    event.preventDefault(); submitForm(event.target);
  }
});
document.addEventListener('input', event => {
  const form = event.target.form;
  if (form?.id === 'create-form' && ['prompt','collaborationMode'].includes(event.target.name)) updateCollaborationForm(form);
});
let searchTimer;
$('#search').addEventListener('input', event => { state.query = event.target.value; clearTimeout(searchTimer); searchTimer = setTimeout(() => loadView(), 220); });
$('#agent-filter').addEventListener('change', event => { state.agent = event.target.value; loadView(); });
$('#phase-filter').addEventListener('change', event => { state.phase = event.target.value; loadView(); });
document.addEventListener('change', event => {
  if (event.target.id === 'evidence-state') { state.recordState = event.target.value; loadView(); }
  if (event.target.id === 'task-work-mode') {
    $('#task-work-plan').required = ['parallel','investigate','milestone'].includes(event.target.value);
  }
});
$('#clear-filters').addEventListener('click', clearFilters);
$('#refresh-button').addEventListener('click', refresh);
$('#create-button').addEventListener('click', showCreate);
$('#control-button').addEventListener('click', showControl);
$('#access-button').addEventListener('click', showAccess);
$('#theme-toggle').addEventListener('click', () => {
  const isDark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  const next = isDark ? 'light' : 'dark';
  try { localStorage.setItem(themeKey, next); } catch {}
  applyTheme(next);
});
$('#source-more').addEventListener('click', () => loadSource());
$('#source-copy').addEventListener('click', copyLoadedSource);
$('#source-download').addEventListener('click', downloadLoadedSource);
document.addEventListener('keydown', event => {
  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName) && !$('dialog[open]')) {
    event.preventDefault(); $('#search').focus();
  }
  if (event.key === 'Escape' && !$('dialog[open]')) $('#inspector').classList.remove('is-open');
  const svgBtn = event.target.closest?.('.graph-node, .graph-edge, .lineage-node, .phase-segment');
  if (svgBtn && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    svgBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }
  const dagNode = event.target.closest?.('.dag-node');
  if (dagNode && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    toggleDagPin(dagNode);
  }
  if (event.target.getAttribute?.('role') === 'tab' && ['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) {
    event.preventDefault();
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    let index = tabs.indexOf(event.target);
    index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[index].click();
  }
  if (event.target.getAttribute?.('role') === 'radio' && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) {
    const group = event.target.closest?.('[role="radiogroup"]');
    if (group) {
      const radios = [...group.querySelectorAll('[role="radio"]:not(:disabled)')];
      if (radios.length > 1) {
        event.preventDefault();
        const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
        const next = radios[(radios.indexOf(event.target) + delta + radios.length) % radios.length];
        next.focus();
        next.click();
      }
    }
  }
});
window.addEventListener('hashchange', () => {
  const view = location.hash.slice(1);
  if (views[view] && view !== state.view) { state.view = view; state.kind = ''; state.recordState = ''; loadView(); }
});
$('#source-dialog').addEventListener('close', () => { ++state.sourceVersion; state.source = null; $('#source-text').textContent = ''; });
$('#refresh-button').innerHTML = icon('refresh');
$('#search-icon').innerHTML = icon('search');
$('[data-close="source-dialog"]').innerHTML = icon('close');
$('#create-button').innerHTML = icon('plus') + '<span>New task</span>';
$('#access-button').innerHTML = icon('key') + '<span>Access settings</span>';
let savedTheme = '';
try { savedTheme = localStorage.getItem(themeKey) || ''; } catch {}
applyTheme(savedTheme);
renderNavigation();
renderDefaultInspector();
refresh();
setInterval(updateFreshness, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) updateFreshness(); });
