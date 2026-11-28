// Gleiche Schnittstelle wie JavaEngine (../engine.js), aber mit CheerpJ.
// Stopp beendet auch hier den Worker.

const encoder = new TextEncoder();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class CheerpjEngine {
  #worker = null;
  #ready = null;
  #bootFail = null;
  #nextId = 1;
  #runs = new Map();
  #output = null;
  #decoder = null;
  #generation = 0;
  #builds = 0;
  #inputSent = false;

  boot() {
    if (this.#ready) return this.#ready;
    const worker = new Worker(new URL('cheerpj-worker.js', import.meta.url));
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
        this.#crash(event.message || 'CheerpJ konnte nicht geladen werden.');
      };
    });
    worker.postMessage({ type: 'init' });
    return this.#ready;
  }

  #message(m) {
    if (m.type === 'out') {
      // CheerpJ liefert Ausgabe und Fehlerausgabe in einem Strom.
      const text = this.#decoder?.decode(m.data, { stream: true });
      if (text) this.#output?.(text, 'out');
    } else if (m.type === 'exit') {
      this.#runs.get(m.id)?.resolve({ code: m.code });
      this.#runs.delete(m.id);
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
  }

  stop() {
    this.#generation++;
    for (const run of this.#runs.values()) run.resolve({ stopped: true });
    this.#runs.clear();
    this.#bootFail?.(new Error('Java wurde beendet.'));
    this.#kill();
  }

  #start(what, classpath, args) {
    const id = this.#nextId++;
    this.#decoder = new TextDecoder();
    return new Promise((resolve, reject) => {
      this.#runs.set(id, { resolve, reject });
      this.#worker.postMessage({ type: 'run', id, what, classpath, args });
    });
  }

  async run(source, { onOutput, onPhase, jars = [], main = 'Main', args = [] } = {}) {
    const generation = ++this.#generation;
    const stopped = () => generation !== this.#generation;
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
      // CheerpJ hat nur /files/ als beschreibbaren Ordner.
      const dir = `/files/.build${++this.#builds}`;
      this.#worker.postMessage({ type: 'file', path: '/str/Main.java', data: encoder.encode(source) });
      onPhase?.('compile');
      const extra = jars.map((name) => this.lib(name));
      const classpath = extra.length ? ['-cp', extra.join(':')] : [];
      const compiled = await this.#start('com.sun.tools.javac.Main', '', ['-d', dir, '-encoding', 'UTF-8', '-proc:none', ...classpath, '/str/Main.java']);
      if (compiled.stopped || stopped()) return { stopped: true };
      if (compiled.code !== 0) return { compileError: true, code: compiled.code };
      onPhase?.('run');
      const result = await this.#start(main, [dir, ...extra].join(':'), args);
      return stopped() ? { stopped: true } : result;
    } catch (error) {
      if (stopped()) return { stopped: true };
      throw error;
    }
  }

  /** /app/ ist bei CheerpJ die Wurzel des Webservers. */
  lib(name) {
    return `/app${new URL(`lib/${name}`, import.meta.url).pathname}`;
  }

  input(text) {
    if (!this.#worker) return;
    this.#inputSent = true;
    this.#worker.postMessage({ type: 'stdin', data: encoder.encode(text) });
  }

  async restart() {
    await sleep(500);
    this.stop();
    await this.boot();
  }
}
