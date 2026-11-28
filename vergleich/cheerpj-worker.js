// CheerpJ 5 (Leaning Technologies) im Worker. Wird vom Server des Herstellers
// geladen; selbst hosten erlaubt die kostenlose Lizenz nicht.
// Ein- und Ausgabe laufen ueber ConInodeOps. Das ist nicht dokumentiert, so
// macht es auch der Editor des Herstellers (leaningtech/browsercode).

const LOADER = 'https://cjrtnc.leaningtech.com/5.0/loader.js';

let queued = new Uint8Array(0);
let pending = null;
let writes = 0;

function serve() {
  if (!pending || queued.length === 0) return;
  const { target, done } = pending;
  pending = null;
  const n = Math.min(target.length, queued.length);
  target.set(queued.subarray(0, n));
  queued = queued.slice(n);
  done(n);
}

function hookConsole() {
  const ops = self.ConInodeOps;
  if (!ops) throw new Error('CheerpJ: ConInodeOps fehlt, Ein- und Ausgabe nicht erreichbar.');
  ops.writeAsync = (_file, _position, buffer, offset, length, done) => {
    const data = new Uint8Array(buffer.buffer, buffer.byteOffset + offset, length).slice();
    postMessage({ type: 'out', data }, [data.buffer]);
    // Bei sehr viel Ausgabe kurz abgeben, damit die Seite bedienbar bleibt.
    if (++writes < 100) done(length);
    else {
      writes = 0;
      setTimeout(() => done(length), 10);
    }
  };
  ops.readAsync = (_file, _position, buffer, offset, length, _flags, done) => {
    pending = { target: new Uint8Array(buffer.buffer, buffer.byteOffset + offset, length), done };
    serve();
  };
}

onmessage = async ({ data: message }) => {
  try {
    if (message.type === 'init') {
      importScripts(LOADER);
      await cheerpjInit({
        version: 25,
        status: 'none',
        // Meldungen von Java bleiben Englisch, Zahlenformate sind deutsch.
        javaProperties: ['user.dir=/files', 'user.language=en', 'user.language.format=de', 'user.country.format=DE'],
      });
      hookConsole();
      postMessage({ type: 'ready' });
    } else if (message.type === 'file') {
      cheerpOSAddStringFile(message.path, message.data);
    } else if (message.type === 'stdin') {
      const next = new Uint8Array(queued.length + message.data.length);
      next.set(queued);
      next.set(message.data, queued.length);
      queued = next;
      serve();
    } else if (message.type === 'run') {
      const code = await cheerpjRunMain(message.what, message.classpath, ...message.args);
      postMessage({ type: 'exit', id: message.id, code });
    }
  } catch (error) {
    postMessage({ type: 'error', message: String(error?.message ?? error) });
  }
};
