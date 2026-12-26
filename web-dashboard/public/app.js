const $ = (id) => document.getElementById(id);
const editor = $('config-json');
const resource = $('config-resource');
let loadedResource = null;
const initializedLogs = new Set();

function renderLog(target, content) {
  const el = $(target);
  const text = content || 'Waiting for server output…';
  if (el.textContent === text) return;
  const scrollTop = el.scrollTop;
  el.textContent = text;
  if (!initializedLogs.has(target)) {
    el.scrollTop = el.scrollHeight;
    if (content) initializedLogs.add(target);
  } else {
    el.scrollTop = scrollTop;
  }
}
async function refreshLogs() {
  try {
    const response = await fetch('/api/logs', { cache: 'no-store' });
    if (!response.ok) throw new Error('dashboard log endpoint failed');
    const data = await response.json();
    renderLog('login-log', data.login.text);
    renderLog('game-log', data.game.text);
    $('login-file').textContent = data.login.file || 'No log file yet';
    $('game-file').textContent = data.game.file || 'No log file yet';
    $('connection').textContent = 'Connected';
    $('updated').textContent = `Updated ${new Date(data.updatedAt).toLocaleTimeString()}`;
  } catch {
    $('connection').textContent = 'Reconnecting';
    $('updated').textContent = 'Dashboard connection interrupted';
  }
}
function setMessage(text, type = '') { const el = $('config-message'); el.textContent = text; el.className = `message ${type}`; }
async function loadConfig() {
  loadedResource = null;
  editor.disabled = true;
  setMessage('Loading…');
  try {
    const response = await fetch(`/${resource.value}`, { cache: 'no-store' });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || `API returned ${response.status}`);
    editor.value = JSON.stringify(body, null, 2);
    loadedResource = resource.value;
    editor.disabled = false;
    $('editor-state').textContent = 'LOADED · JSON';
    setMessage('Configuration loaded');
  } catch (error) {
    editor.value = '';
    $('editor-state').textContent = 'UNAVAILABLE';
    setMessage(error.message, 'error');
  }
}
async function saveConfig() {
  if (!loadedResource || loadedResource !== resource.value) return setMessage('Reload this resource before applying.', 'error');
  let body;
  try { body = JSON.parse(editor.value); } catch (error) { return setMessage(`Invalid JSON: ${error.message}`, 'error'); }
  setMessage('Applying…');
  try {
    const response = await fetch(`/${resource.value}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `API returned ${response.status}`);
    setMessage(result.response || 'Changes applied to the running server', 'success');
  } catch (error) { setMessage(error.message, 'error'); }
}
$('load-config').addEventListener('click', loadConfig);
$('save-config').addEventListener('click', saveConfig);
resource.addEventListener('change', () => { loadedResource = null; editor.value = ''; editor.disabled = true; $('editor-state').textContent = 'READ ONLY UNTIL LOADED'; setMessage('Load the selected resource to edit it.'); });
editor.disabled = true;
refreshLogs();
setInterval(refreshLogs, 2000);
