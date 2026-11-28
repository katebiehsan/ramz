// Dieselben Pruefungen fuer beide Java-Loesungen. Rueckgabe eines Tests:
// optional { value } (statt der Gesamtzeit anzeigen).

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const LIMIT = 180000;
const seconds = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

async function capture(engine, source, { onOutput, ...options } = {}) {
  let out = '';
  let err = '';
  let timer;
  const run = engine.run(source, {
    ...options,
    onOutput(text, stream) {
      if (out.length + err.length < 20000) {
        if (stream === 'out') out += text;
        else err += text;
      }
      onOutput?.(text, stream, out + err);
    },
  });
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      engine.stop();
      reject(new Error(`Keine Antwort nach 3 Minuten. Bisher: ${(out + err).slice(0, 300) || 'nichts'}`));
    }, LIMIT);
  });
  try {
    const result = await Promise.race([run, timeout]);
    // all: beide Stroeme zusammen, weil nicht jede Loesung sie trennt.
    return { ...result, out, err, all: out + err };
  } finally {
    clearTimeout(timer);
  }
}

function expect(condition, result, message) {
  if (condition) return;
  const code = result?.code === undefined ? '' : ` (Code ${result.code})`;
  const detail = (result?.all || '').trim().slice(0, 600);
  throw new Error(detail ? `${message}${code}\n${detail}` : `${message}${code}`);
}

const hello = (text) => `void main() {\n    IO.println("${text}");\n}\n`;

async function stillRuns(engine) {
  const r = await capture(engine, hello('Hallo Ramz'));
  expect(r.code === 0 && r.out === 'Hallo Ramz\n', r, 'Danach läuft Java nicht mehr.');
}

async function stopEndless(engine, source) {
  let first;
  const started = new Promise((resolve) => (first = resolve));
  const run = capture(engine, source, { onOutput: () => first(true) });
  const ok = await Promise.race([started, run.then(() => false)]);
  expect(ok, ok ? null : await run, 'Das Programm hat nichts ausgegeben.');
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
    name: 'Erster Start',
    info: 'Java laden, übersetzen, ausführen',
    async run(engine) {
      const r = await capture(engine, hello('Hallo Ramz'));
      expect(r.code === 0 && r.out === 'Hallo Ramz\n', r, 'Falsche oder fehlende Ausgabe.');
    },
  },
  {
    name: 'Ändern und neu starten',
    info: 'Schnitt aus drei Läufen, Java schon geladen',
    async run(engine) {
      const start = performance.now();
      for (const n of [1, 2, 3]) {
        const r = await capture(engine, hello(`Lauf ${n}`));
        expect(r.code === 0 && r.out === `Lauf ${n}\n`, r, 'Falsche oder fehlende Ausgabe.');
      }
      return { value: seconds((performance.now() - start) / 3) };
    },
  },
  {
    name: 'Eingabe',
    info: 'zweimal IO.readln, mit Umlaut',
    async run(engine) {
      let step = 0;
      const r = await capture(engine, 'void main() {\n    String name = IO.readln("Name? ");\n    int zahl = Integer.parseInt(IO.readln("Zahl? "));\n    IO.println("Hallo " + name + ", " + zahl * 2);\n}\n', {
        onOutput(_text, _stream, all) {
          if (step === 0 && all.includes('Name?')) {
            step = 1;
            engine.input('Jürgen\n');
          }
          if (step === 1 && all.includes('Zahl?')) {
            step = 2;
            engine.input('21\n');
          }
        },
      });
      expect(r.code === 0 && r.out.includes('Hallo Jürgen, 42'), r, 'Die Eingabe kam nicht richtig an.');
    },
  },
  {
    name: 'Sprache der Vorlesung',
    info: 'record, switch, Stream, virtueller Thread, Komma bei printf',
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
    name: 'Threads mit synchronized',
    info: '8 Threads zählen gemeinsam bis 80',
    async run(engine) {
      const source = `int zaehler = 0;

synchronized void erhoehen() throws InterruptedException {
    Thread.sleep(2);
    zaehler++;
}

void main() throws InterruptedException {
    var threads = new ArrayList<Thread>();
    for (int i = 0; i < 8; i++) {
        threads.add(Thread.ofPlatform().start(() -> {
            try {
                for (int j = 0; j < 10; j++) erhoehen();
            } catch (InterruptedException e) {
                throw new RuntimeException(e);
            }
        }));
    }
    for (var t : threads) t.join();
    IO.println("Zähler " + zaehler);
}
`;
      const r = await capture(engine, source);
      expect(r.code === 0 && r.out === 'Zähler 80\n', r, 'Falsches Ergebnis.');
    },
  },
  {
    name: 'Fehler beim Übersetzen',
    info: 'Meldung von javac mit Zeile',
    async run(engine) {
      const r = await capture(engine, 'void main() {\n    int x = "a";\n}\n');
      expect(r.compileError && /Main\.java:2: error: incompatible types/.test(r.all), r, 'Die Meldung von javac fehlt.');
    },
  },
  {
    name: 'Fehler beim Ausführen',
    info: 'Exception mit Zeile',
    async run(engine) {
      const r = await capture(engine, 'void main() {\n    int[] a = new int[2];\n    a[5] = 1;\n}\n');
      expect(r.code !== 0 && r.all.includes('ArrayIndexOutOfBoundsException') && r.all.includes('Main.java:3'), r, 'Die Exception fehlt.');
    },
  },
  {
    name: 'Fehlerausgabe getrennt',
    info: 'System.err lässt sich rot anzeigen',
    async run(engine) {
      const r = await capture(engine, 'void main() {\n    System.out.println("normal");\n    System.err.println("fehler");\n}\n');
      expect(r.out === 'normal\n' && r.err === 'fehler\n', r, 'Ausgabe und Fehlerausgabe sind nicht getrennt.');
    },
  },
  {
    name: 'JUnit-Test',
    info: 'ein Test besteht, einer schlägt fehl',
    async run(engine) {
      const source = `import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertEquals;

class Main {
    @Test void richtig() { assertEquals(4, 2 + 2); }
    @Test void falsch() { assertEquals(5, 2 + 2, "Absicht"); }
}
`;
      const r = await capture(engine, source, {
        jars: ['junit.jar'],
        main: 'org.junit.platform.console.ConsoleLauncher',
        args: ['--disable-banner', '--disable-ansi-colors', '--details=summary', '--select-class=Main'],
      });
      expect(/1 tests successful/.test(r.all) && /1 tests failed/.test(r.all), r, 'JUnit lief nicht richtig.');
    },
  },
  {
    name: 'Rechentempo',
    info: 'Primzahlen bis 300.000, reine Rechenzeit',
    async run(engine) {
      const source = `void main() {
    long start = System.nanoTime();
    int anzahl = 0;
    for (int n = 2; n < 300_000; n++) {
        boolean prim = true;
        for (int d = 2; (long) d * d <= n; d++) {
            if (n % d == 0) { prim = false; break; }
        }
        if (prim) anzahl++;
    }
    IO.println(anzahl + " " + (System.nanoTime() - start) / 1_000_000);
}
`;
      const r = await capture(engine, source);
      const match = /^25997 (\d+)$/m.exec(r.out);
      expect(r.code === 0 && match, r, 'Falsches Ergebnis.');
      return { value: seconds(Number(match[1])) };
    },
  },
  {
    name: 'System.exit',
    info: 'Programm beendet sich, Java läuft weiter',
    async run(engine) {
      const r = await capture(engine, 'void main() {\n    IO.println("Ende");\n    System.exit(3);\n}\n');
      expect(r.code === 3 && r.out === 'Ende\n', r, 'Der Rückgabewert stimmt nicht.');
      await stillRuns(engine);
    },
  },
  {
    name: 'Endlosschleife stoppen',
    info: 'stoppen und danach neu starten',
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
    },
  },
  {
    name: 'Datei bleibt gespeichert',
    info: 'schreiben, Java neu starten, lesen',
    async run(engine) {
      const stamp = String(Date.now());
      const write = await capture(engine, `void main() throws IOException {\n    Files.writeString(Path.of(".vergleich-test.txt"), "${stamp}");\n}\n`);
      expect(write.code === 0, write, 'Schreiben ging nicht.');
      await engine.restart();
      const read = await capture(engine, 'void main() throws IOException {\n    IO.print(Files.readString(Path.of(".vergleich-test.txt")));\n}\n');
      expect(read.out === stamp, read, 'Die Datei war nach dem Neustart weg.');
    },
  },
];
