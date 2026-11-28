import { JavaEngine } from '../engine.js';
import { CheerpjEngine } from './cheerpj-engine.js';
import { TESTS } from './tests.js';

const $ = (id) => document.getElementById(id);
const ENGINES = [
  { key: 'javaweb', name: 'java-web', engine: new JavaEngine('../vendor/java-web/') },
  { key: 'cheerpj', name: 'CheerpJ', engine: new CheerpjEngine() },
];
const startButton = $('start');
const copyButton = $('copy');

let running = false;
let cancelled = false;
let current = null;
let report = '';

const rows = TESTS.map((test) => {
  const li = document.createElement('li');
  li.innerHTML = '<div class="cols"><div><div class="name"></div><div class="info"></div></div><div class="state" data-engine="javaweb"></div><div class="state" data-engine="cheerpj"></div></div><pre class="detail" hidden></pre>';
  li.querySelector('.name').textContent = test.name;
  li.querySelector('.info').textContent = test.info;
  $('tests').append(li);
  return li;
});

function mark(index, key, text, kind) {
  const cell = rows[index].querySelector(`[data-engine="${key}"]`);
  cell.textContent = text;
  cell.className = `state ${kind}`;
}

function detail(index, text) {
  const pre = rows[index].querySelector('.detail');
  pre.textContent += (pre.textContent ? '\n\n' : '') + text;
  pre.hidden = false;
}

async function runEngine({ key, name, engine }, results) {
  current = engine;
  let skip = false;
  for (const [i, test] of TESTS.entries()) {
    if (cancelled || skip) {
      results[i] = { text: '–' };
      mark(i, key, '–', 'wait');
      continue;
    }
    mark(i, key, 'läuft', 'wait');
    $('summary').textContent = `${name}: ${test.name}`;
    const start = performance.now();
    try {
      const note = await test.run(engine);
      const text = note?.value ?? `${((performance.now() - start) / 1000).toFixed(1).replace('.', ',')} s`;
      results[i] = { ok: true, text };
      mark(i, key, text, 'ok');
    } catch (error) {
      if (cancelled) {
        results[i] = { text: '–' };
        mark(i, key, '–', 'wait');
      } else {
        results[i] = { ok: false, text: 'Fehler', error: error.message };
        mark(i, key, 'Fehler', 'bad');
        detail(i, `${name}: ${error.message}`);
        // Startet Java gar nicht, sind alle weiteren Pruefungen sinnlos.
        if (i === 0) skip = true;
      }
      engine.stop();
    }
  }
  engine.stop();
}

const passed = (results) => results.filter((r) => r.ok).length;

function buildReport(all) {
  const pad = (text, width) => String(text).padEnd(width);
  const lines = [
    `Ramz Vergleich${cancelled ? ' (abgebrochen)' : ''}`,
    `${pad('', 28)}${pad('java-web', 12)}CheerpJ`,
    ...TESTS.map((test, i) => `${pad(test.name, 28)}${pad(all.javaweb[i]?.text ?? '–', 12)}${all.cheerpj[i]?.text ?? '–'}`),
    `${pad('Bestanden', 28)}${pad(`${passed(all.javaweb)}/${TESTS.length}`, 12)}${passed(all.cheerpj)}/${TESTS.length}`,
  ];
  for (const { key, name } of ENGINES) {
    all[key].forEach((r, i) => {
      if (r.error) lines.push('', `${name}, ${TESTS[i].name}:`, r.error.slice(0, 500));
    });
  }
  lines.push('', `Breite: ${innerWidth} px, Home-Bildschirm: ${matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 'ja' : 'nein'}`, navigator.userAgent);
  return lines.join('\n');
}

startButton.addEventListener('click', async () => {
  if (running) {
    cancelled = true;
    current?.stop();
    return;
  }
  running = true;
  cancelled = false;
  startButton.textContent = 'Abbrechen';
  copyButton.hidden = true;
  $('reportText').hidden = true;
  rows.forEach((li, i) => {
    ENGINES.forEach(({ key }) => mark(i, key, '', ''));
    const pre = li.querySelector('.detail');
    pre.textContent = '';
    pre.hidden = true;
  });
  const all = { javaweb: [], cheerpj: [] };
  try {
    for (const entry of ENGINES) await runEngine(entry, all[entry.key]);
  } finally {
    report = buildReport(all);
    $('summary').textContent = `${cancelled ? 'Abgebrochen. ' : ''}java-web ${passed(all.javaweb)} von ${TESTS.length}, CheerpJ ${passed(all.cheerpj)} von ${TESTS.length} bestanden.`;
    copyButton.hidden = false;
    startButton.textContent = 'Beide testen';
    running = false;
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
