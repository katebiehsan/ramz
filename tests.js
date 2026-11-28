// Selbsttest: prueft auf dem Geraet, was der Editor spaeter braucht.

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const LIMIT = 120000;

async function capture(engine, source, { onOutput } = {}) {
  let out = '';
  let err = '';
  let timer;
  const run = engine.run(source, {
    onOutput(text, stream) {
      if (out.length + err.length < 20000) {
        if (stream === 'out') out += text;
        else err += text;
      }
      onOutput?.(text, stream);
    },
  });
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      engine.stop();
      reject(new Error('Keine Antwort nach 2 Minuten.'));
    }, LIMIT);
  });
  try {
    const result = await Promise.race([run, timeout]);
    return { ...result, out, err };
  } finally {
    clearTimeout(timer);
  }
}

function expect(condition, result, message) {
  if (condition) return;
  const detail = (result?.err || result?.out || '').trim().slice(0, 600);
  throw new Error(detail ? `${message}\n${detail}` : message);
}

const HELLO = 'void main() {\n    IO.println("Hallo Ramz");\n}\n';

async function stillRuns(engine) {
  const r = await capture(engine, HELLO);
  expect(r.code === 0 && r.out === 'Hallo Ramz\n', r, 'Nach dem Stopp startet Java nicht mehr.');
}

// Startet ein endloses Programm, wartet auf die erste Ausgabe und stoppt es.
async function stopEndless(engine, source) {
  let first;
  const started = new Promise((resolve) => (first = resolve));
  const run = capture(engine, source, { onOutput: () => first(true) });
  const ok = await Promise.race([started, run.then(() => false)]);
  expect(ok, ok ? null : await run, 'Das Programm ist nicht gestartet.');
  const before = performance.now();
  await sleep(1500);
  const lag = performance.now() - before - 1500;
  engine.stop();
  const result = await run;
  expect(result.stopped, result, 'Das Programm ließ sich nicht stoppen.');
  return Math.round(lag);
}

export const TESTS = [
  {
    name: 'Java startet',
    info: 'void main und IO.println',
    async run(engine) {
      const r = await capture(engine, HELLO);
      expect(r.code === 0 && r.out === 'Hallo Ramz\n', r, 'Falsche oder fehlende Ausgabe.');
    },
  },
  {
    name: 'Eingabe',
    info: 'IO.readln',
    async run(engine) {
      let asked = false;
      const r = await capture(engine, 'void main() {\n    String name = IO.readln("Name? ");\n    IO.println("Hallo " + name);\n}\n', {
        onOutput(text) {
          if (!asked && text.includes('?')) {
            asked = true;
            engine.input('Ehsan\n');
          }
        },
      });
      expect(r.code === 0 && r.out.includes('Hallo Ehsan'), r, 'Die Eingabe kam nicht an.');
    },
  },
  {
    name: 'Sprache der Vorlesung',
    info: 'record, switch, Stream, Thread, Komma bei printf',
    async run(engine) {
      const source = `sealed interface Form permits Kreis, Quadrat {}
record Kreis(double r) implements Form {}
record Quadrat(double a) implements Form {}

double flaeche(Form f) {
    return switch (f) {
        case Kreis(var r) -> Math.PI * r * r;
        case Quadrat(var a) -> a * a;
    };
}

void main() throws InterruptedException {
    var formen = List.of(new Kreis(1), new Quadrat(2));
    double summe = formen.stream().mapToDouble(this::flaeche).sum();
    System.out.printf("%.2f%n", summe);
    var t = Thread.ofVirtual().start(() -> IO.println("Thread fertig"));
    t.join();
}
`;
      const r = await capture(engine, source);
      expect(r.code === 0 && r.out === '7,14\nThread fertig\n', r, 'Ergebnis weicht ab.');
    },
  },
  {
    name: 'Fehler beim Übersetzen',
    info: 'Meldung von javac mit Zeile',
    async run(engine) {
      const r = await capture(engine, 'void main() {\n    int x = "a";\n}\n');
      expect(r.compileError && /Main\.java:2: error: incompatible types/.test(r.err), r, 'Die Meldung von javac fehlt.');
    },
  },
  {
    name: 'Fehler beim Ausführen',
    info: 'Exception mit Zeile',
    async run(engine) {
      const r = await capture(engine, 'void main() {\n    int[] a = new int[2];\n    a[5] = 1;\n}\n');
      expect(r.code !== 0 && r.err.includes('ArrayIndexOutOfBoundsException') && r.err.includes('Main.java:3'), r, 'Die Exception fehlt.');
    },
  },
  {
    name: 'Endlosschleife stoppen',
    info: 'ohne Ausgabe',
    async run(engine) {
      await stopEndless(engine, 'void main() {\n    IO.println("los");\n    while (true) {}\n}\n');
      await stillRuns(engine);
    },
  },
  {
    name: 'Endlosausgabe stoppen',
    info: 'die Seite muss bedienbar bleiben',
    async run(engine) {
      const lag = await stopEndless(engine, 'void main() {\n    long i = 0;\n    while (true) IO.println(i++);\n}\n');
      await stillRuns(engine);
      expect(lag < 1000, null, `Die Seite hing ${lag} ms.`);
      return `Verzögerung ${lag} ms`;
    },
  },
  {
    name: 'Datei bleibt gespeichert',
    info: 'schreiben, Java neu starten, lesen',
    async run(engine) {
      const stamp = String(Date.now());
      const write = await capture(engine, `void main() throws IOException {\n    Files.writeString(Path.of("ramz-test.txt"), "${stamp}");\n}\n`);
      expect(write.code === 0, write, 'Schreiben ging nicht.');
      await engine.restart();
      const read = await capture(engine, 'void main() throws IOException {\n    IO.print(Files.readString(Path.of("ramz-test.txt")));\n}\n');
      expect(read.out === stamp, read, 'Die Datei war nach dem Neustart weg.');
    },
  },
];
