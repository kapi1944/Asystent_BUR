(function zarejestrujRefreshPanelu(globalny) {
  const przestrzeń = globalny.BurAsystent || {};
  const panel = przestrzeń.panel || {};
  const POSTĘP = Object.freeze({
    potwierdzone: "Pobieranie potwierdzonych szkoleń…",
    tematy: "Rozpoznawanie tematów…",
    wszystkie: "Pobieranie wszystkich terminów zakwalifikowanych tematów…",
    przygotowanie: "Deduplikacja i przygotowanie wyników…"
  });

  const SZABLON_HTML = `
    <h2>Refresh BUR</h2>
    <p class="opis-akcji">Temat kwalifikuje się, gdy ma potwierdzony termin w wybranym zakresie. Kolejka obejmuje wszystkie terminy tego tematu w tym zakresie.</p>
    <form class="refresh-opcje" data-refresh="formularz">
      <label>Zakres dat <select data-refresh="tryb"><option value="auto">Automatyczny</option><option value="ręczny">Ręczny</option></select></label>
      <label>Od <input type="date" data-refresh="od"></label>
      <label>Do <input type="date" data-refresh="do"></label>
      <label>Kategoria <select data-refresh="kategoria"><option value="">Wszystkie kategorie</option></select></label>
      <button type="button" data-refresh="kategorie">Wczytaj kategorie SEMPER</button>
      <label>Tytuł szkolenia <input type="search" data-refresh="tytuł" maxlength="250"></label>
      <button type="submit" class="przycisk-główny" data-refresh="analizuj">Analizuj szkolenia</button>
    </form>
    <div class="siatka-przycisków">
      <button type="button" data-refresh="zatrzymaj" hidden>Zatrzymaj analizę</button>
      <button type="button" data-refresh="wznów" hidden>Wznów analizę</button>
      <button type="button" data-refresh="bur" hidden>Porównaj z widoczną listą BUR</button>
    </div>
    <details class="refresh-temat">
      <summary>Diagnostyka Refresh</summary>
      <button type="button" data-refresh="diagnostyka">Odczytaj strukturę listy BUR</button>
      <pre class="refresh-diagnostyka-dom" data-refresh="struktura" hidden></pre>
      <button type="button" data-refresh="raport">Kopiuj raport diagnostyczny</button>
      <p class="opis-akcji">Raport zawiera liczniki, rozpoznane filtry i zanonimizowane fragmenty HTML. Nie zawiera haseł, ciasteczek ani tokenów. Jeśli Chrome zablokuje schowek, zaznacz i skopiuj tekst poniżej.</p>
      <textarea readonly rows="8" class="refresh-diagnostyka-dom" data-refresh="raportTekst" hidden></textarea>
    </details>
    <p class="komunikat status-neutralny" role="status" data-refresh="status">Wczytuję sesję Refreshu…</p>
    <section data-refresh="wyniki" hidden>
      <h3>Kolejka Refresh</h3>
      <p data-refresh="podsumowanie"></p>
      <div class="refresh-opcje">
        <label>Szukaj w wynikach <input type="search" data-refresh="szukaj"></label>
        <label>Sortuj <select data-refresh="sortuj"><option value="tytuł">Według tematu</option><option value="data">Według daty</option></select></label>
        <label>Widoczność <select data-refresh="widoczność">
          <option value="wszystko">Wszystkie wpisy</option><option value="aktywne">Aktywne</option><option value="wykluczone">Wykluczone</option>
          <option value="potwierdzone">Potwierdzone terminy</option><option value="niepotwierdzone">Niepotwierdzone terminy</option>
          <option value="online">Online</option><option value="stacjonarne">Stacjonarne</option>
        </select></label>
      </div>
      <div data-refresh="lista"></div>
      <div data-refresh="niejednoznaczne"></div>
    </section>
  `;

  function zamontuj({ dokument, mount, chromeApi = globalny.chrome, pobierz = globalny.fetch }) {
    const komunikaty = przestrzeń.KOMUNIKATY;
    const klucz = przestrzeń.KLUCZE_STORAGE.SESJA_REFRESH_BUR;
    const storage = przestrzeń.utwórzStorageApi(chromeApi);
    let pola;
    let sesja = null;
    let analiza = null;
    let stanWczytany = false;

    function element(tag, tekst) {
      const węzeł = dokument.createElement(tag);
      if (tekst !== undefined) { węzeł.textContent = tekst; }
      return węzeł;
    }

    function status(tekst, klasa = "status-neutralny") {
      pola.status.textContent = tekst;
      pola.status.className = "komunikat " + klasa;
    }

    function zgłośBłąd(błąd) {
      status(błąd.message, "status-blad");
    }

    function wyślij(akcja, dane) {
      const wiadomość = przestrzeń.utwórzWiadomość(komunikaty.REFRESH_SESJA, { akcja, ...dane });
      return new Promise((zwróć, odrzuć) => {
        chromeApi.runtime.sendMessage(wiadomość, (odpowiedź) => {
          const błąd = chromeApi.runtime.lastError?.message || odpowiedź?.błąd;
          if (!odpowiedź?.ok || błąd) { odrzuć(new Error(błąd || "Brak odpowiedzi koordynatora Refresh.")); }
          else { zwróć(odpowiedź.sesja); }
        });
      }).then((zapisana) => {
        zastosujSesję(zapisana);
        return zapisana;
      });
    }

    async function pobierzHtml(url, sygnał) {
      if (new URL(url).origin !== new URL(przestrzeń.ADRES_KALENDARZA_SEMPER).origin) {
        throw new Error("Nieprawidłowy adres kalendarza SEMPER.");
      }
      const limit = AbortSignal.timeout(30000);
      const odpowiedź = await pobierz(url, {
        credentials: "omit", redirect: "error", signal: sygnał ? AbortSignal.any([sygnał, limit]) : limit
      });
      if (!odpowiedź.ok) { throw new Error("Kalendarz SEMPER zwrócił HTTP " + odpowiedź.status + "."); }
      return odpowiedź.text();
    }

    function parsujHtml(tekst, url) {
      return przestrzeń.parsujStronęKalendarzaSemper(new DOMParser().parseFromString(tekst, "text/html"), url);
    }

    function ustawOpcjęKategorii(wartość, etykieta) {
      const opcja = element("option", etykieta);
      opcja.value = wartość;
      pola.kategoria.append(opcja);
    }

    async function wczytajKategorie() {
      pola.kategorie.disabled = true;
      try {
        const adres = przestrzeń.ADRES_KALENDARZA_SEMPER;
        const kategorie = parsujHtml(await pobierzHtml(adres), adres).filtry?.kategorie;
        if (!kategorie) { throw new Error("Nie rozpoznano listy kategorii w formularzu SEMPER."); }
        const wybrana = pola.kategoria.value;
        if (wybrana && !kategorie.opcje.some((opcja) => opcja.wartość === wybrana)) {
          throw new Error("Zapisanej kategorii brakuje w kalendarzu SEMPER. Wybierz kategorię ponownie.");
        }
        while (pola.kategoria.options.length > 1) { pola.kategoria.remove(1); }
        for (const opcja of kategorie.opcje) {
          if (opcja.wartość) { ustawOpcjęKategorii(opcja.wartość, opcja.etykieta); }
        }
        pola.kategoria.value = wybrana;
        renderujStatus();
      } finally {
        pola.kategorie.disabled = false;
      }
    }

    function zaktualizujZakres() {
      const ręczny = pola.tryb.value === "ręczny";
      pola.od.disabled = pola.do.disabled = !ręczny;
      pola.od.required = pola.do.required = ręczny;
      if (!ręczny) {
        const zakres = przestrzeń.obliczZakresDatRefresh();
        pola.od.value = zakres.odIso;
        pola.do.value = zakres.doIso;
      }
    }

    function odtwórzFormularz(zapisana) {
      pola.tryb.value = zapisana?.filtry.ręczny ? "ręczny" : "auto";
      zaktualizujZakres();
      if (!zapisana) { return; }
      pola.od.value = zapisana.zakres.odIso;
      pola.do.value = zapisana.zakres.doIso;
      pola.tytuł.value = zapisana.filtry.tytuł;
      if (zapisana.filtry.kategoria) {
        ustawOpcjęKategorii(zapisana.filtry.kategoria, zapisana.filtry.etykietaKategorii || "Zapisana kategoria (" + zapisana.filtry.kategoria + ")");
        pola.kategoria.value = zapisana.filtry.kategoria;
      }
    }

    function zastosujSesję(zapisana) {
      if (sesja && zapisana && sesja.wersja >= zapisana.wersja) { return; }
      sesja = zapisana;
      if (!stanWczytany) { odtwórzFormularz(sesja); stanWczytany = true; }
      if (analiza?.próba && (sesja?.id !== analiza.id || sesja.próba !== analiza.próba
        || sesja.status === "wstrzymana")) { analiza.kontroler.abort(); }
      renderujStatus();
      renderujListę();
    }

    async function uruchomAnalizę(akcja) {
      if (analiza) { return; }
      const blokady = dokument.defaultView?.navigator.locks;
      if (!blokady) { throw new Error("Przeglądarka nie udostępnia blokady sesji Refresh."); }
      const kontroler = new AbortController();
      const bieżąca = analiza = { kontroler };
      const oczekiwanie = AbortSignal.timeout(2000);
      renderujStatus();
      try {
        await blokady.request(klucz, { signal: oczekiwanie }, async () => {
          const zapisana = await wyślij(akcja, akcja === "wznów" ? { id: sesja.id } : {
            filtry: { ręczny: pola.tryb.value === "ręczny", od: pola.od.value, do: pola.do.value,
              kategoria: pola.kategoria.value, etykietaKategorii: pola.kategoria.selectedOptions[0]?.textContent,
              tytuł: pola.tytuł.value }
          });
          Object.assign(bieżąca, { id: zapisana.id, próba: zapisana.próba });
          const identyfikator = { id: bieżąca.id, próba: bieżąca.próba };
          const zmieńSesję = (czynność, dane) => wyślij(czynność, { ...identyfikator, ...dane });
          if (sesja.status === "wstrzymana") { kontroler.abort(); }
          try {
            await przestrzeń.przeanalizujKalendarzRefresh(zapisana, {
              pobierzHtml: (url) => pobierzHtml(url, kontroler.signal), parsujHtml, zmieńSesję
            });
          } catch (błąd) {
            if (!kontroler.signal.aborted) {
              await zmieńSesję("błąd", { błąd: błąd.message, diagnostyka: błąd.diagnostyka });
            }
          }
        });
      } catch (błąd) {
        if (błąd === oczekiwanie.reason) { throw new Error("Analiza trwa w innym panelu."); }
        throw błąd;
      } finally {
        analiza = null;
        renderujStatus();
      }
    }

    function renderujStatus() {
      const skanowanie = sesja?.status === "skanowanie";
      pola.analizuj.disabled = Boolean(analiza) || !stanWczytany;
      pola.zatrzymaj.hidden = !skanowanie;
      pola.wznów.hidden = !sesja || sesja.status === "gotowa" || Boolean(analiza);
      pola.bur.hidden = sesja?.status !== "gotowa" || !sesja.plan.grupy.length;
      pola.wyniki.hidden = sesja?.status !== "gotowa";
      if (!sesja) { status("Ustaw zakres i rozpocznij analizę SEMPER."); return; }

      const zakres = " Zakres sesji " + sesja.zakres.tekstPola + ".";
      if (skanowanie) {
        const wznowienie = analiza ? "" : " Możesz wznowić analizę, jeśli poprzedni panel został zamknięty.";
        status(POSTĘP[sesja.postęp] + zakres + wznowienie);
      } else if (sesja.status === "gotowa") {
        status((sesja.plan.grupy.length ? "Analiza zakończona." : "Brak tematów z potwierdzonym terminem.") + zakres, "status-odczytano");
      } else if (sesja.status === "błąd") {
        status((sesja.błędy.at(-1)?.opis || "Błąd analizy SEMPER.") + zakres, "status-blad");
      } else {
        status("Analiza wstrzymana. Możesz wznowić pobieranie." + zakres, "status-ostrzezenie");
      }
    }

    function ustawWykluczenie(kluczWpisu, wykluczony) {
      return wyślij("wyklucz", { id: sesja.id, klucz: kluczWpisu, wykluczony });
    }

    function przyciskWykluczenia(kluczWpisu, wykluczony, rzeczownik) {
      const przycisk = element("button", (wykluczony ? "Przywróć " : "Wyklucz ") + rzeczownik);
      przycisk.type = "button";
      przycisk.addEventListener("click", () => ustawWykluczenie(kluczWpisu, !wykluczony).catch(zgłośBłąd));
      return przycisk;
    }

    function opisPotwierdzenia(termin) {
      if (termin.potwierdzony === true) { return "Potwierdzony"; }
      if (termin.potwierdzony === false) { return "Niepotwierdzony"; }
      return "Status nieznany";
    }

    function opisTerminu(termin) {
      const daty = termin.dataOd === termin.dataDo ? termin.dataOd : termin.dataOd + " – " + termin.dataDo;
      const tryb = termin.online === true ? "online" : termin.online === false ? "stacjonarne" : "tryb nieznany";
      return [daty, termin.godziny, termin.miejsce, tryb, opisPotwierdzenia(termin), termin.cena]
        .filter(Boolean).join(" · ");
    }

    function odnośnikOferty(termin) {
      const odnośnik = element("a", termin.tytuł);
      odnośnik.href = termin.url;
      odnośnik.target = "_blank";
      odnośnik.rel = "noopener noreferrer";
      return odnośnik;
    }

    function renderujListę() {
      if (sesja?.status !== "gotowa") { return; }
      const { grupy, podsumowanie, niejednoznaczne } = sesja.plan;
      const wykluczenia = new Set(sesja.wykluczenia);
      const wKolejce = grupy.reduce((liczba, grupa) => wykluczenia.has(grupa.klucz) ? liczba : liczba
        + grupa.terminy.filter((termin) => !wykluczenia.has(termin.klucz)).length, 0);
      pola.podsumowanie.textContent = [
        "Pozycje kwalifikujące " + podsumowanie.pozycjePotwierdzone, "tematy " + podsumowanie.tematy,
        "oferty " + podsumowanie.oferty, "terminy " + podsumowanie.terminy, "w kolejce " + wKolejce,
        "potwierdzone " + podsumowanie.potwierdzone, "niepotwierdzone " + podsumowanie.niepotwierdzone,
        "status nieznany " + (podsumowanie.terminy - podsumowanie.potwierdzone - podsumowanie.niepotwierdzone),
        "online " + podsumowanie.online, "stacjonarne " + podsumowanie.stacjonarne,
        "tryb nieznany " + (podsumowanie.terminy - podsumowanie.online - podsumowanie.stacjonarne),
        "błędy " + sesja.błędy.length,
        "dopasowania do weryfikacji " + (niejednoznaczne.length
          + Object.values(sesja.wynikiBur).filter((wynik) => wynik.niejednoznaczny).length)
      ].join(" · ");

      const szukana = przestrzeń.normalizujPorównanieRefresh(pola.szukaj.value);
      const widoczność = pola.widoczność.value;
      const otwarte = new Set([...pola.lista.querySelectorAll("details[open]")].map((węzeł) => węzeł.dataset.klucz));
      const kolekcja = dokument.createDocumentFragment();
      const lista = pola.sortuj.value === "data"
        ? [...grupy].sort((pierwsza, druga) => pierwsza.terminy[0]?.dataOd.localeCompare(druga.terminy[0]?.dataOd || "") || 0)
        : grupy;
      for (const grupa of lista) {
        const wykluczona = wykluczenia.has(grupa.klucz);
        const widoczne = grupa.terminy.filter((termin) => {
          const pominięty = wykluczona || wykluczenia.has(termin.klucz);
          if (!przestrzeń.normalizujPorównanieRefresh([grupa.tytuł, termin.tytuł, opisTerminu(termin)].join(" ")).includes(szukana)) { return false; }
          if (widoczność === "wykluczone") { return pominięty; }
          if (widoczność === "aktywne") { return !pominięty; }
          if (widoczność === "potwierdzone") { return termin.potwierdzony === true; }
          if (widoczność === "niepotwierdzone") { return termin.potwierdzony === false; }
          if (widoczność === "online") { return termin.online === true; }
          if (widoczność === "stacjonarne") { return termin.online === false; }
          return true;
        });
        if (!widoczne.length) { continue; }
        const szczegóły = element("details");
        szczegóły.className = "refresh-temat";
        szczegóły.dataset.klucz = grupa.klucz;
        szczegóły.open = otwarte.has(grupa.klucz);
        szczegóły.append(element("summary", grupa.tytuł + " (" + widoczne.length + ")" + (wykluczona ? " · wykluczony" : "")),
          element("p", "Potwierdzony termin kwalifikujący " + grupa.powód.dataOd + " · " + grupa.powód.miejsce),
          przyciskWykluczenia(grupa.klucz, wykluczona, "temat"));

        const terminy = element("ul");
        for (const termin of widoczne) {
          const wpis = element("li");
          const pominięty = wykluczenia.has(termin.klucz);
          wpis.append(odnośnikOferty(termin), element("div", opisTerminu(termin) + (pominięty ? " · wykluczony" : "")));
          const wynik = sesja.wynikiBur[termin.klucz];
          if (wynik && !pominięty && !wykluczona) {
            const numery = wynik.numery.join(", ");
            wpis.append(element("div", wynik.niejednoznaczny ? "BUR · dopasowanie do weryfikacji (" + numery + ")"
              : numery ? "Numer usługi na widocznej liście BUR · " + numery : "Brak dopasowania na widocznej liście BUR"));
          }
          wpis.append(przyciskWykluczenia(termin.klucz, pominięty, "termin"));
          terminy.append(wpis);
        }
        szczegóły.append(terminy);
        kolekcja.append(szczegóły);
      }
      if (!kolekcja.childNodes.length) { kolekcja.append(element("p", "Brak wpisów do wyświetlenia.")); }
      pola.lista.replaceChildren(kolekcja);

      pola.niejednoznaczne.replaceChildren();
      if (niejednoznaczne.length) {
        const szczegóły = element("details");
        szczegóły.className = "refresh-temat";
        szczegóły.append(element("summary", "Tematy SEMPER do weryfikacji (" + niejednoznaczne.length + ")"));
        for (const termin of niejednoznaczne) {
          const opis = element("p");
          opis.append(odnośnikOferty(termin), element("span", " · " + opisTerminu(termin)));
          szczegóły.append(opis);
        }
        pola.niejednoznaczne.append(szczegóły);
      }
    }

    async function odczytajZListyBur(typ) {
      const [karta] = await chromeApi.tabs.query({ active: true, currentWindow: true });
      if (!przestrzeń.czyAdresListyUsługBur(karta?.url)) { throw new Error("Otwórz listę Moje usługi w aktywnej karcie BUR."); }
      const wykonawca = przestrzeń.utwórzWykonawcęZadańKart({ chromeApi });
      const odpowiedź = await wykonawca.wyślijWiadomość(karta.id, { typ }, { timeoutMs: 10000 });
      if (!odpowiedź?.ok) { throw new Error(odpowiedź?.błąd || "Nie udało się odczytać widocznej listy usług BUR."); }
      return odpowiedź.wynik;
    }

    async function pokażStrukturęBur() {
      pola.diagnostyka.disabled = true;
      pola.struktura.hidden = true;
      try {
        const struktura = await odczytajZListyBur(komunikaty.REFRESH_BUR_DIAGNOSTYKA_DOM);
        pola.struktura.textContent = JSON.stringify(struktura, null, 2);
        pola.struktura.hidden = false;
      } finally {
        pola.diagnostyka.disabled = false;
      }
    }

    async function pobierzPróbkęSemper(faza, filtry, etykieta) {
      const próba = { błąd: null };
      try {
        const zapytanie = przestrzeń.utwórzZapytanieKalendarzaSemper(filtry, sesja?.zakres || przestrzeń.obliczZakresDatRefresh(),
          { kategoria: sesja?.filtry.kategoria ?? pola.kategoria.value, tytuł: sesja?.filtry.tytuł ?? "" }, faza);
        const html = await pobierzHtml(zapytanie.adres.href);
        const dokument = new DOMParser().parseFromString(html, "text/html");
        return przestrzeń.zbierzPróbkęKalendarzaSemper(dokument, przestrzeń.parsujStronęKalendarzaSemper(dokument, zapytanie.adres.href), zapytanie.adres.href);
      } catch (błąd) {
        próba.błąd = etykieta + ": " + błąd.message;
        return próba;
      }
    }

    async function zbudujRaport() {
      const wejście = { wersja: chromeApi.runtime.getManifest?.().version, sesja, próbySemper: {}, błędy: [] };
      try {
        const [karta] = await chromeApi.tabs.query({ active: true, currentWindow: true });
        wejście.adresKarty = karta?.url || "";
        if (przestrzeń.czyAdresListyUsługBur(karta?.url)) {
          try {
            const struktura = await odczytajZListyBur(komunikaty.REFRESH_BUR_DIAGNOSTYKA_DOM);
            wejście.bur = struktura;
            wejście.profil = struktura.profilKonta || null;
          } catch (błąd) { wejście.błądBur = błąd.message; }
        }
      } catch (błąd) { wejście.błędy.push("Karta: " + błąd.message); }
      try {
        const adres = przestrzeń.ADRES_KALENDARZA_SEMPER;
        const filtry = parsujHtml(await pobierzHtml(adres), adres).filtry;
        wejście.próbySemper.potwierdzone = await pobierzPróbkęSemper("potwierdzone", filtry, "faza A");
        wejście.próbySemper.wszystkie = await pobierzPróbkęSemper("wszystkie", filtry, "faza B");
      } catch (błąd) { wejście.błędy.push("Formularz SEMPER: " + błąd.message); }
      return przestrzeń.zbudujRaportDiagnostycznyRefresh(wejście).tekst;
    }

    async function kopiujRaport() {
      pola.raport.disabled = true;
      try {
        const tekst = await zbudujRaport();
        pola.raportTekst.value = tekst;
        pola.raportTekst.hidden = false;
        try {
          await (dokument.defaultView?.navigator.clipboard || globalny.navigator.clipboard).writeText(tekst);
          status("Raport diagnostyczny skopiowany do schowka.", "status-odczytano");
        } catch (błąd) {
          pola.raportTekst.select();
          status("Nie udało się użyć schowka. Zaznacz i skopiuj raport z pola poniżej.", "status-ostrzezenie");
        }
      } finally {
        pola.raport.disabled = false;
      }
    }

    async function porównajBur() {
      pola.bur.disabled = true;
      try {
        const identyfikator = sesja.id;
        const { wiersze } = await odczytajZListyBur(komunikaty.REFRESH_BUR_ODCZYTAJ_LISTĘ);
        await wyślij("zapiszWynikBur", { id: identyfikator, wiersze });
        status("Porównano widoczną stronę listy BUR (" + wiersze.length + " wierszy).", "status-odczytano");
      } finally {
        pola.bur.disabled = false;
      }
    }

    function podłącz() {
      mount.innerHTML = SZABLON_HTML;
      pola = Object.fromEntries([...mount.querySelectorAll("[data-refresh]")].map((węzeł) => [węzeł.dataset.refresh, węzeł]));
      pola.tryb.addEventListener("change", zaktualizujZakres);
      pola.kategorie.addEventListener("click", () => wczytajKategorie().catch(zgłośBłąd));
      pola.formularz.addEventListener("submit", (zdarzenie) => {
        zdarzenie.preventDefault();
        uruchomAnalizę("rozpocznij").catch(zgłośBłąd);
      });
      pola.wznów.addEventListener("click", () => uruchomAnalizę("wznów").catch(zgłośBłąd));
      pola.zatrzymaj.addEventListener("click", () => wyślij("wstrzymaj", { id: sesja.id, próba: sesja.próba }).catch(zgłośBłąd));
      pola.diagnostyka.addEventListener("click", () => pokażStrukturęBur().catch(zgłośBłąd));
      pola.bur.addEventListener("click", () => porównajBur().catch(zgłośBłąd));
      pola.raport.addEventListener("click", () => kopiujRaport().catch(zgłośBłąd));
      for (const pole of [pola.szukaj, pola.sortuj, pola.widoczność]) { pole.addEventListener("input", renderujListę); }

      const nasłuch = (zmiany, obszar) => {
        if (obszar === "local" && zmiany[klucz]) { zastosujSesję(zmiany[klucz].newValue || null); }
      };
      chromeApi.storage?.onChanged?.addListener(nasłuch);
      zaktualizujZakres();
      pola.analizuj.disabled = true;
      storage.pobierzLocal([klucz]).then((dane) => {
        if (!stanWczytany) { zastosujSesję(dane[klucz] || null); }
      }).catch(zgłośBłąd);
      return function odłącz() {
        chromeApi.storage?.onChanged?.removeListener(nasłuch);
        analiza?.kontroler.abort();
      };
    }

    return Object.freeze({ podłącz });
  }

  panel.refresh = Object.freeze({ zamontuj });
  przestrzeń.panel = panel;
  globalny.BurAsystent = przestrzeń;
})(globalThis);
