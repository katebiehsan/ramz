import { JavaEngine } from './engine.js';
import { TESTS } from './tests.js';

const $ = (id) => document.getElementById(id);
const engine = new JavaEngine('./vendor/java-web/');
const VISIT = 'ramz-besuch.txt';
const CODE = 'ramz.test.code';

const testButton = $('test');
const copyButton = $('copy');
const runButton = $('run');
const code = $('code');
const out = $('out');
const inputForm = $('inputForm');
const input = $('input');
const status = $('status');
const fileList = $('files');

let busy = null; // 'test' | 'run' | null
let report = '';

function setBusy(value) {
  busy = value;
  testButton.disabled = value !== null;
  runButton.disabled = value === 'test';
  runButton.textContent = value === 'run' ? 'Stopp' : 'Ausführen';
  $('import').disabled = value !== null;
}

/* ---------- Selbsttest ---------- */

const rows = TESTS.map((test) => {
  const li = document.createElement('li');
  li.innerHTML = '<div class="row"><div><div class="name"></div><div class="info"></div></div><div class="state"></div></div><pre class="detail" hidden></pre>';
  li.querySelector('.name').textContent = test.name;
  li.querySelector('.info').textContent = test.info;
  $('tests').append(li);
  return li;
});

function mark(li, text, kind, detail = '') {
  const state = li.querySelector('.state');
  state.textContent = text;
  state.className = `state ${kind}`;
  const pre = li.querySelector('.detail');
  pre.textContent = detail;
  pre.hidden = !detail;
}

async function visitCheck() {
  let before = false;
  try {
    await engine.readFile(VISIT);
    before = true;
  } catch { /* erster Besuch */ }
  await engine.writeFile(VISIT, new TextEncoder().encode(new Date().toISOString()));
  return before;
}

testButton.addEventListener('click', async () => {
  if (busy) return;
  setBusy('test');
  copyButton.hidden = true;
  $('summary').textContent = 'Läuft. Beim ersten Mal wird Java geladen, das dauert länger.';
  rows.forEach((li) => mark(li, '', ''));
  const lines = [];
  let passed = 0;
  let before = null;
  try {
    for (const [i, test] of TESTS.entries()) {
      const li = rows[i];
      mark(li, 'läuft', 'wait');
      const start = performance.now();
      try {
        const note = await test.run(engine);
        const time = `${((performance.now() - start) / 1000).toFixed(1).replace('.', ',')} s`;
        passed++;
        mark(li, time, 'ok');
        lines.push(`OK     ${test.name} (${time}${note ? `, ${note}` : ''})`);
      } catch (error) {
        mark(li, 'Fehler', 'bad', error.message);
        lines.push(`FEHLER ${test.name}: ${error.message}`);
        engine.stop();
      }
    }
    before = await visitCheck();
  } catch (error) {
    lines.push(`ABBRUCH: ${error.message}`);
  } finally {
    const visit = before === null ? 'nicht geprüft' : before ? 'ja' : 'noch nicht prüfbar (Seite neu laden und erneut testen)';
    const summary = `${passed} von ${TESTS.length} bestanden`;
    $('summary').textContent = `${summary}. Datei vom letzten Besuch noch da: ${visit}.`;
    report = [
      `Ramz Testseite: ${summary}`,
      ...lines,
      `Datei vom letzten Besuch: ${visit}`,
      `Breite: ${innerWidth} px, Home-Bildschirm: ${matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 'ja' : 'nein'}`,
      navigator.userAgent,
    ].join('\n');
    copyButton.hidden = false;
    setBusy(null);
    refreshFiles();
  }
});

copyButton.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(report);
    copyButton.textContent = 'Kopiert';
  } catch {
    $('reportText').textContent = report;
    $('reportText').hidden = false;
    copyButton.textContent = 'Unten markieren und kopieren';
  }
  setTimeout(() => (copyButton.textContent = 'Ergebnis kopieren'), 2000);
});

/* ---------- Selbst ausprobieren ---------- */

const EXAMPLE = `void main() throws IOException {
    String name = IO.readln("Wie heißt du? ");
    IO.println("Hallo " + name);

    var datei = Path.of("namen.txt");
    Files.writeString(datei, name + "\\n",
        StandardOpenOption.CREATE, StandardOpenOption.APPEND);
    IO.println("Bisher: " + Files.readAllLines(datei));
}
`;

function load() {
  try { return localStorage.getItem(CODE); } catch { return null; }
}
function save() {
  try { localStorage.setItem(CODE, code.value); } catch { /* privat */ }
}

code.value = load() ?? EXAMPLE;

// iPad setzt beim Tippen gern typografische Anfuehrungszeichen ein.
code.addEventListener('beforeinput', (event) => {
  const text = event.data;
  if (event.inputType !== 'insertText' && event.inputType !== 'insertReplacementText') return;
  if (!text || !/[“”„‘’‚]/.test(text)) return;
  event.preventDefault();
  code.setRangeText(text.replace(/[“”„]/g, '"').replace(/[‘’‚]/g, "'"), code.selectionStart, code.selectionEnd, 'end');
  save();
});
code.addEventListener('input', save);
code.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab') return;
  event.preventDefault();
  code.setRangeText('    ', code.selectionStart, code.selectionEnd, 'end');
  save();
});

$('reset').addEventListener('click', () => {
  const old = code.value;
  if (old === EXAMPLE) return;
  code.value = EXAMPLE;
  save();
  const undo = $('undo');
  undo.hidden = false;
  undo.onclick = () => {
    code.value = old;
    save();
    undo.hidden = true;
  };
});

// Ausgabe gesammelt einmal pro Bild zeichnen, damit Endlosausgaben nicht bremsen.
let queue = [];
let scheduled = false;
const MAX = 40000;

function print(text, stream) {
  queue.push([text.length > MAX ? text.slice(-MAX) : text, stream]);
  if (queue.length > 4000) queue.splice(0, 2000);
  if (!scheduled) {
    scheduled = true;
    requestAnimationFrame(flush);
  }
}

function flush() {
  scheduled = false;
  const fragment = document.createDocumentFragment();
  let last = null;
  for (const [text, stream] of queue) {
    if (last?.className === stream) last.textContent += text;
    else {
      last = document.createElement('span');
      last.className = stream;
      last.textContent = text;
      fragment.append(last);
    }
  }
  queue = [];
  out.append(fragment);
  let extra = out.textContent.length - MAX;
  while (extra > 0 && out.firstChild) {
    const node = out.firstChild;
    const length = node.textContent.length;
    if (length <= extra) node.remove();
    else node.textContent = node.textContent.slice(extra);
    extra -= length;
  }
  out.scrollTop = out.scrollHeight;
}

async function runCode() {
  if (busy === 'run') {
    engine.stop();
    return;
  }
  if (busy) return;
  setBusy('run');
  queue = [];
  out.textContent = '';
  inputForm.hidden = false;
  const labels = { boot: 'Java wird geladen', compile: 'Übersetzt', run: 'Läuft' };
  try {
    const result = await engine.run(code.value, {
      onOutput: print,
      onPhase: (phase) => (status.textContent = labels[phase]),
    });
    status.textContent = result.stopped ? 'Gestoppt' : result.compileError ? 'Fehler beim Übersetzen' : result.code === 0 ? 'Fertig' : 'Mit Fehler beendet';
  } catch (error) {
    print(`${error.message}\n`, 'err');
    status.textContent = 'Java-Fehler';
  } finally {
    inputForm.hidden = true;
    setBusy(null);
    setTimeout(refreshFiles, 200);
  }
}

runButton.addEventListener('click', runCode);
document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && (event.key === 'Enter' || event.key.toLowerCase() === 'r')) {
    event.preventDefault();
    if (busy !== 'run') runCode();
  }
});

inputForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (busy !== 'run') return;
  print(`${input.value}\n`, 'in');
  engine.input(`${input.value}\n`);
  input.value = '';
});

/* ---------- Dateien ---------- */

async function refreshFiles() {
  if (busy) return;
  try {
    const names = (await engine.listFiles()).filter((name) => name !== VISIT && name !== 'ramz-test.txt' && !name.startsWith('.'));
    fileList.replaceChildren(...names.map((name) => {
      const li = document.createElement('li');
      li.textContent = name;
      return li;
    }));
    $('noFiles').textContent = 'Noch keine Dateien.';
    $('noFiles').hidden = names.length > 0;
  } catch (error) {
    $('noFiles').hidden = false;
    $('noFiles').textContent = error.message;
  }
}

$('import').addEventListener('click', () => $('picker').click());
$('picker').addEventListener('change', async (event) => {
  const picked = [...event.target.files];
  event.target.value = '';
  for (const file of picked) {
    const name = file.name.replace(/[/\\]/g, '_');
    await engine.writeFile(name, new Uint8Array(await file.arrayBuffer()));
  }
  refreshFiles();
});

refreshFiles();
