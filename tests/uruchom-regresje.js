const { spawn } = require("node:child_process");
const { existsSync } = require("node:fs");
const { mkdtemp, rm } = require("node:fs/promises");
const { once } = require("node:events");
const { tmpdir } = require("node:os");
const { basename, dirname, join, resolve } = require("node:path");
const { setTimeout: odczekaj } = require("node:timers/promises");
const utwórzSerwerTestów = require("../test-server");

async function poczekaj(odczytaj, opiszTimeout, limitMs = 15000) {
  const koniec = Date.now() + limitMs;
  while (Date.now() < koniec) {
    const wynik = await odczytaj();
    if (wynik) { return wynik; }
    await odczekaj(100);
  }
  throw new Error(await opiszTimeout());
}

function podłączDevTools(chrome) {
  let bufor = "";
  let numer = 0;
  let błądZdarzenia;
  const oczekujące = new Map();
  const nasłuchy = new Map();
  chrome.stdio[4].setEncoding("utf8").on("data", (tekst) => {
    bufor += tekst;
    let znacznik;
    while ((znacznik = bufor.indexOf("\0")) !== -1) {
      const dane = JSON.parse(bufor.slice(0, znacznik));
      bufor = bufor.slice(znacznik + 1);
      const odpowiedź = oczekujące.get(dane.id);
      if (odpowiedź) { odpowiedź(dane); }
      const nasłuch = nasłuchy.get(dane.sessionId + ":" + dane.method);
      if (nasłuch) {
        Promise.resolve().then(() => nasłuch(dane.params)).catch((błąd) => { błądZdarzenia = błąd; });
      }
    }
  });
  chrome.stdio[3].on("error", (błąd) => { błądZdarzenia = błąd; });

  chrome.once("close", () => {
    for (const odbierz of oczekujące.values()) { odbierz({ error: { message: "Chrome został zamknięty." } }); }
  });

  function polecenie(method, params = {}, sessionId) {
    if (błądZdarzenia) { return Promise.reject(błądZdarzenia); }
    const id = ++numer;
    return new Promise((zwróć, odrzuć) => {
      const czas = setTimeout(() => {
        oczekujące.delete(id);
        odrzuć(new Error("DevTools nie odpowiedział na " + method + "."));
      }, 10000);
      oczekujące.set(id, (dane) => {
        clearTimeout(czas);
        oczekujące.delete(id);
        if (dane.error) { odrzuć(new Error(method + ": " + dane.error.message)); }
        else { zwróć(dane.result); }
      });
      chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
  }

  async function karta() {
    const { targetId } = await polecenie("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await polecenie("Target.attachToTarget", { targetId, flatten: true });
    const wyślij = (metoda, dane) => polecenie(metoda, dane, sessionId);
    return {
      wyślij,
      zamknij: () => polecenie("Target.closeTarget", { targetId }),
      uaktywnij: () => polecenie("Target.activateTarget", { targetId }),
      nasłuchuj: (zdarzenie, nasłuch) => nasłuchy.set(sessionId + ":" + zdarzenie, nasłuch),
      async przejdź(url) {
        const wynik = await wyślij("Page.navigate", { url });
        if (wynik.errorText) { throw new Error(wynik.errorText + " · " + url); }
      },
      async odczytaj(expression) {
        const wynik = await wyślij("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
        if (wynik.exceptionDetails) {
          throw new Error(wynik.exceptionDetails.exception?.description || wynik.exceptionDetails.text);
        }
        return wynik.result.value;
      }
    };
  }
  return { polecenie, karta };
}

async function testujPrzeglądarkę(devTools, serwer, grupa) {
  serwer.listen(0, "127.0.0.1");
  await once(serwer, "listening");
  const adres = new URL("http://127.0.0.1:" + serwer.address().port + "/tests/test-runner.html");
  if (grupa) { adres.searchParams.set("grupa", grupa); }

  const karta = await devTools.karta();
  await karta.przejdź(adres.href);
  const wynik = await poczekaj(
    () => karta.odczytaj("document.querySelector('#wyniki h2')?.textContent"),
    async () => "Runner nie zakończył testów. " + await karta.odczytaj("document.querySelector('#aktualny-test')?.textContent"),
    360000
  );
  const szczegóły = await karta.odczytaj("({ błędy: [...document.querySelectorAll('#wyniki .blad')].map(wpis => wpis.textContent), załadowane: window.testyBurAsystent.length, skrypty: window.błędyŁadowaniaTestów })");
  console.log(wynik + " (zarejestrowano " + szczegóły.załadowane + ")");
  [...szczegóły.błędy, ...szczegóły.skrypty].forEach((błąd) => console.error(błąd));
  if (szczegóły.błędy.length || szczegóły.skrypty.length || !/Wynik: [1-9]/.test(wynik)) { process.exitCode = 1; }
  await karta.zamknij();
}

async function zChrome(przeglądarka, profil, operacja) {
  let logi = "";
  const chrome = spawn(przeglądarka, [
    "--headless", "--no-first-run", "--disable-background-networking", "--no-proxy-server",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--enable-unsafe-extension-debugging",
    "--remote-debugging-pipe", "--user-data-dir=" + profil, "about:blank"
  ], { windowsHide: true, stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] });
  chrome.stderr.on("data", (dane) => { logi = (logi + dane).slice(-6000); });
  const koniecChrome = once(chrome, "exit").then(([kod]) => {
    throw new Error("Chrome zakończył pracę (kod " + kod + "). " + logi);
  });
  const devTools = podłączDevTools(chrome);
  try {
    return await Promise.race([operacja(devTools), koniecChrome]);
  } finally {
    if (chrome.pid && chrome.exitCode === null && chrome.signalCode === null) {
      const zakończenie = once(chrome, "close");
      devTools.polecenie("Browser.close").catch(() => {});
      await Promise.race([zakończenie, odczekaj(3000, undefined, { ref: false })]);
      if (chrome.exitCode === null && chrome.signalCode === null) {
        chrome.kill();
        await Promise.race([zakończenie, odczekaj(2000, undefined, { ref: false })]);
      }
    }
  }
}

async function uruchom() {
  const przeglądarka = process.env.BUR_CHROME || [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome"
  ].find((plik) => existsSync(plik));
  if (!przeglądarka) { throw new Error("Ustaw BUR_CHROME na ścieżkę do Chrome lub Chromium."); }

  const grupa = process.argv[2];
  const katalogTymczasowy = resolve(tmpdir());
  const profil = await mkdtemp(join(katalogTymczasowy, "bur-regresja-"));
  const serwer = utwórzSerwerTestów();
  try {
    const integracja = require("./integracja-refresh-rozszerzenia");
    const sesja = await zChrome(przeglądarka, profil, async (devTools) => {
      if (grupa !== "--rozszerzenie") { await testujPrzeglądarkę(devTools, serwer, grupa); }
      if (!grupa || grupa === "--rozszerzenie") { return integracja.sprawdźRozszerzenie(devTools, poczekaj); }
    });
    if (sesja) {
      await zChrome(przeglądarka, profil, (devTools) => integracja.sprawdźPoRestarcieChrome(devTools, poczekaj, sesja));
    }
  } finally {
    serwer.close();
    if (dirname(resolve(profil)) === katalogTymczasowy && /^bur-regresja-[a-zA-Z0-9]+$/.test(basename(profil))) {
      try { await rm(profil, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
      catch (błąd) { console.error("Profil testowy pozostał w " + profil + ": " + błąd.message); }
    }
  }
}

uruchom().catch((błąd) => { console.error(błąd.message); process.exitCode = 1; });
