// Java 25 im Browser: kleine Huelle um den Worker von java-web (vendor/java-web).
// Das Nachrichtenformat gehoert zu java-web 0.1.3; bei einem Update pruefen.
// Stopp beendet den Worker und damit auch eine Endlosschleife.

const encoder = new TextEncoder();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class JavaEngine {
  #base;
  #worker = null;
  #ready = null;
  #bootFail = null;
  #nextId = 1;
  #runs = new Map();
  #requests = new Map();
  #output = null;
  #decoders = null;
  #generation = 0;
  #builds = 0;
  #inputSent = false;

  constructor(base) {
    this.#base = new URL(base, location.href).href;
  }

  boot() {
    if (this.#ready) return this.#ready;
    const worker = new Worker(new URL('java-web-worker.js', this.#base));
    this.#worker = worker;
    this.#ready = new Promise((resolve, reject) => {
      this.#bootFail = reject;
      worker.onmessage = (event) => {
        if (worker !== this.#worker) return;
        const m = event.data;
        if (m.type === 'ready') resolve();
        else this.#message(m);
      };
      worker.onerror = (event) => {
        if (worker !== this.#worker) return;
        this.#crash(event.message || 'Java konnte nicht geladen werden.');
      };
    });
    worker.postMessage({
      type: 'init',
      runtime: this.#base,
      app: new URL('./', location.href).href,
      // Meldungen von Java bleiben Englisch, Zahlenformate sind deutsch.
      props: { 'user.language': 'en', 'user.language.format': 'de', 'user.country.format': 'DE' },
      env: {},
      localeData: true,
      warmSnapshot: false,
      debug: false,
      maxHeap: 256 * 1024 * 1024,
      natives: [],
      progress: false,
    });
    return this.#ready;
  }

  #message(m) {
    if (m.type === 'out') {
      const stream = m.fd === 1 ? 'out' : 'err';
      const text = this.#decoders?.[stream].decode(m.data, { stream: true });
      if (text) this.#output?.(text, stream);
    } else if (m.type === 'exit') {
      this.#runs.get(m.id)?.resolve({ code: m.code });
      this.#runs.delete(m.id);
    } else if (m.type === 'reply') {
      const request = this.#requests.get(m.id);
      this.#requests.delete(m.id);
      if (m.error !== undefined) request?.reject(new Error(m.error));
      else request?.resolve(m.value);
    } else if (m.type === 'error') {
      this.#crash(m.message);
    }
  }

  #crash(message) {
    const error = new Error(message);
    this.#bootFail?.(error);
    for (const run of this.#runs.values()) run.reject(error);
    this.#runs.clear();
    this.#kill();
  }

  #kill() {
    this.#worker?.terminate();
    this.#worker = null;
    this.#ready = null;
    this.#inputSent = false;
    for (const request of this.#requests.values()) request.reject(new Error('Java wurde beendet.'));
    this.#requests.clear();
  }

  /** Bricht alles Laufende ab. Der naechste Lauf startet Java neu. */
  stop() {
    this.#generation++;
    for (const run of this.#runs.values()) run.resolve({ stopped: true });
    this.#runs.clear();
    this.#bootFail?.(new Error('Java wurde beendet.'));
    this.#kill();
  }

  #start(mainClass, classpath, args) {
    const id = this.#nextId++;
    this.#decoders = { out: new TextDecoder(), err: new TextDecoder() };
    return new Promise((resolve, reject) => {
      this.#runs.set(id, { resolve, reject });
      this.#worker.postMessage({ type: 'run', id, mode: 1, what: mainClass, classpath, args });
    });
  }

  /** Uebersetzt die Quelle als Main.java und fuehrt sie aus. */
  async run(source, { onOutput, onPhase, jars = [], main = 'Main', args = [] } = {}) {
    const generation = ++this.#generation;
    const stopped = () => generation !== this.#generation;
    // Nicht gelesene Eingaben duerfen nicht in den naechsten Lauf rutschen.
    if (this.#inputSent) {
      await sleep(150);
      if (stopped()) return { stopped: true };
      this.#kill();
    }
    try {
      onPhase?.('boot');
      await this.boot();
      if (stopped()) return { stopped: true };
      this.#output = onOutput;
      const dir = `/tmp/build${++this.#builds}`;
      this.#worker.postMessage({ type: 'file', path: '/str/Main.java', data: encoder.encode(source) });
      onPhase?.('compile');
      const extra = jars.map((name) => this.lib(name));
      const classpath = extra.length ? ['-cp', extra.join(':')] : [];
      const compiled = await this.#start('com.sun.tools.javac.Main', [], ['-d', dir, '-encoding', 'UTF-8', '-proc:none', ...classpath, '/str/Main.java']);
      if (compiled.stopped || stopped()) return { stopped: true };
      if (compiled.code !== 0) return { compileError: true, code: compiled.code };
      onPhase?.('run');
      const result = await this.#start(main, [dir, ...extra], args);
      return stopped() ? { stopped: true } : result;
    } catch (error) {
      if (stopped()) return { stopped: true };
      throw error;
    }
  }

  /** Pfad einer JAR-Datei aus dem Ordner lib/ neben der Seite, aus Sicht von Java. */
  lib(name) {
    return `/app/lib/${name}`;
  }

  input(text) {
    if (!this.#worker) return;
    this.#inputSent = true;
    this.#worker.postMessage({ type: 'stdin', data: encoder.encode(text) });
  }

  /** Legt eine Datei im Arbeitsordner der Programme ab. Sie bleibt gespeichert. */
  async writeFile(name, bytes) {
    await this.boot();
    this.#worker.postMessage({ type: 'file', path: `/files/${name}`, data: bytes });
    await sleep(200);
  }

  async readFile(name) {
    await this.boot();
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#requests.set(id, { resolve, reject });
      this.#worker.postMessage({ type: 'readFile', id, path: `/files/${name}` });
    });
  }

  /** Neustart, zum Pruefen der gespeicherten Dateien. */
  async restart() {
    await sleep(200);
    this.stop();
    await this.boot();
  }

  /** Namen der gespeicherten Dateien (aus dem Speicher von java-web). */
  async listFiles() {
    await this.boot();
    const request = (r) => new Promise((resolve, reject) => {
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const db = await request(indexedDB.open('java-web'));
    try {
      if (!db.objectStoreNames.contains('files')) return [];
      const store = db.transaction('files', 'readonly').objectStore('files');
      const [keys, values] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
      return keys.filter((_, i) => values[i] !== 'dir').map((key) => String(key).slice(1)).sort();
    } finally {
      db.close();
    }
  }
}
