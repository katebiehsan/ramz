"""Testet die veroeffentlichte Seite. Ergebnisse erscheinen als Hinweise
(Annotations) am Lauf.  Aufruf: test.py chromium|webkit|safari-mac|safari-ipad"""
import json, os, sys, time, traceback
from urllib.parse import urlsplit

BASE = 'https://katebiehsan.github.io/ramz/'
target = sys.argv[1]


def emit(title, text, kind='notice'):
    print(f'===== {title}\n{text}\n', flush=True)
    parts = [text[i:i + 3500] for i in range(0, len(text), 3500)] or ['']
    for n, part in enumerate(parts[:4], 1):
        escaped = part.replace('%', '%25').replace('\r', '%0D').replace('\n', '%0A')
        suffix = f' {n}/{len(parts)}' if len(parts) > 1 else ''
        print(f'::{kind} title={target} {title}{suffix}::{escaped}', flush=True)


PROBE = """
const which = arguments[0], done = arguments[arguments.length - 1];
(async () => {
  const engine = which === 'cheerpj'
    ? new (await import(new URL('./cheerpj-engine.js', location.href))).CheerpjEngine()
    : new (await import(new URL('../engine.js', location.href))).JavaEngine('../vendor/java-web/');
  const times = [], outputs = [];
  try {
    for (let i = 0; i < 4; i++) {
      let out = '';
      const start = performance.now();
      const result = await Promise.race([
        engine.run('void main() {\\n    IO.println("Hallo");\\n}\\n', { onOutput: (t) => (out += t) }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('nach 3 Minuten keine Antwort, Ausgabe: ' + out)), 180000)),
      ]);
      times.push(((performance.now() - start) / 1000).toFixed(2));
      outputs.push(JSON.stringify(result) + ' ' + JSON.stringify(out.slice(0, 300)));
      if (result.code !== 0) break;
    }
  } catch (error) {
    outputs.push('FEHLER ' + error.message);
  }
  engine.stop();
  done({ times, first: outputs[0], last: outputs[outputs.length - 1] });
})().catch((error) => done({ error: String(error) }));
"""

ROWS = """return {
  done: !document.querySelector('#copy').hidden,
  summary: document.querySelector('#summary').textContent,
  rows: [...document.querySelectorAll('#tests li')].map((li) => [li.querySelector('.name').textContent,
    [...li.querySelectorAll('.state')].map((c) => c.textContent), li.querySelector('.detail').textContent]),
};"""


def full(driver, title, button, minutes):
    driver.script(f"document.querySelector('{button}').click();")
    began, last = time.time(), ''
    while True:
        driver.sleep(4)
        state = driver.script(ROWS)
        if state['summary'] != last:
            last = state['summary']
            print(f'  [{time.time() - began:5.0f} s] {last}', flush=True)
        if state['done'] or time.time() - began > minutes * 60:
            break
    lines = [f'{"fertig" if state["done"] else "ABGEBROCHEN"} nach {time.time() - began:.0f} s. {state["summary"]}']
    details = []
    for name, cells, detail in state['rows']:
        lines.append(f'{name} | ' + ' | '.join(c or '-' for c in cells))
        if detail:
            details.append(f'--- {name}\n{detail[:700]}')
    emit(title, '\n'.join(lines + details))
    return state['done']


class PlaywrightDriver:
    def __init__(self, browser):
        self.browser, self.context = browser, None
        self.fresh()

    def fresh(self):
        if self.context:
            self.context.close()
        self.context = self.browser.new_context(viewport={'width': 820, 'height': 1180})
        self.requests, self.logs = [], []
        self.recording = True
        self.context.on('requestfinished', lambda r: self.recording and self.requests.append(r))
        self.page = self.context.new_page()
        self.page.set_default_timeout(600000)
        self.page.on('console', lambda m: self.logs.append(f'{m.type}: {m.text[:300]}'))
        self.page.on('pageerror', lambda e: self.logs.append(f'pageerror: {str(e)[:300]}'))

    def get(self, url):
        self.page.goto(url)
        self.page.wait_for_selector('#tests li')

    def script(self, code):
        return self.page.evaluate(f'() => {{ {code} }}')

    def probe(self, which):
        return self.page.evaluate('(which) => new Promise((resolve) => { (function () {' + PROBE + '})(which, resolve); })', which)

    def sleep(self, seconds):
        self.page.wait_for_timeout(seconds * 1000)

    def traffic(self):
        total = {}
        for request in self.requests:
            host = urlsplit(request.url).netloc
            try:
                size = request.sizes()['responseBodySize']
            except Exception:
                continue
            count, bytes_ = total.get(host, (0, 0))
            total[host] = (count + 1, bytes_ + max(size, 0))
        self.recording, self.requests = False, []
        return ', '.join(f'{h}: {c} Abrufe, {b / 1e6:.1f} MB' for h, (c, b) in total.items())

    def version(self):
        return f'{target} {self.browser.version}'


class SafariDriver:
    def __init__(self):
        from selenium import webdriver
        from selenium.webdriver.safari.options import Options
        self.webdriver, self.Options = webdriver, Options
        self.driver = None
        self.logs = []
        self.fresh()

    def fresh(self):
        if self.driver:
            self.driver.quit()
            time.sleep(3)
        options = self.Options()
        if target == 'safari-ipad':
            options.set_capability('platformName', 'iOS')
            options.set_capability('safari:useSimulator', True)
            options.set_capability('safari:deviceUDID', os.environ['IPAD_UDID'])
        for attempt in range(3):
            try:
                self.driver = self.webdriver.Safari(options=options)
                break
            except Exception:
                if attempt == 2:
                    raise
                time.sleep(20)
        self.driver.set_script_timeout(800)
        self.driver.set_page_load_timeout(120)

    def get(self, url):
        self.driver.get(url)
        for _ in range(60):
            if self.script("return document.querySelectorAll('#tests li').length > 0;"):
                return
            time.sleep(1)
        raise RuntimeError('Seite nicht geladen')

    def script(self, code):
        return self.driver.execute_script(code)

    def probe(self, which):
        return self.driver.execute_async_script(PROBE, which)

    def sleep(self, seconds):
        time.sleep(seconds)

    def traffic(self):
        return ''

    def version(self):
        c = self.driver.capabilities
        return f"{c.get('browserName')} {c.get('browserVersion')} {c.get('platformName')} | " + self.script('return navigator.userAgent;')


def run(driver):
    compare = BASE + 'vergleich/'
    # 1. Kurzprobe: jede Loesung einzeln in frischem Browser, vier Laeufe Hallo.
    lines = [driver.version()]
    for which in ('javaweb', 'cheerpj'):
        try:
            driver.fresh()
            driver.get(compare)
            result = driver.probe(which)
            lines.append(f'{which}: Zeiten {result.get("times")} s\n  erster: {result.get("first")}\n  letzter: {result.get("last")}\n  {result.get("error", "")}')
            traffic = driver.traffic()
            if traffic:
                lines.append(f'  Netz: {traffic}')
        except Exception as error:
            lines.append(f'{which}: {type(error).__name__}: {str(error)[:600]}')
    emit('Kurzprobe', '\n'.join(lines))
    if driver.logs:
        emit('Konsole Kurzprobe', '\n'.join(driver.logs[-40:])[:3500], 'warning')
    # 2. Voller Vergleich zweimal (kalt, dann mit gefuelltem Cache), 3. Ramz-Selbsttest.
    for label, url, button, minutes in (('Vergleich 1', compare, '#start', 30), ('Vergleich 2', compare, '#start', 25),
                                        ('Ramz-Selbsttest', BASE, '#test', 12)):
        try:
            if label != 'Vergleich 2':
                driver.fresh()
            driver.get(url)
            full(driver, label, button, minutes)
        except Exception as error:
            emit(label, f'{type(error).__name__}: {str(error)[:1500]}', 'error')
    if driver.logs:
        emit('Konsole Ende', '\n'.join(driver.logs[-40:])[:3500], 'warning')


try:
    if target.startswith('safari'):
        driver = SafariDriver()
        try:
            run(driver)
        finally:
            driver.driver.quit()
    else:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            run(PlaywrightDriver(getattr(p, target).launch()))
except Exception:
    emit('Abbruch', traceback.format_exc()[-3000:], 'error')
    sys.exit(1)
