(function zarejestrujRaportDiagnostycznyRefresh(globalny) {
  const przestrzeń = globalny.BurAsystent || {};
  const LIMIT_FRAGMENTU = 3000;
  const PARAMETRY_WRAŻLIWE = /([?&;](?:token|klucz|sid|sess(?:ion)?(?:id)?|csrf|auth|key|pass(?:word)?|pwd|jwt)[^=&"'\s]*=)[^&"'\s<>]*/gi;

  /**
   * Usuwa z fragmentu HTML skrypty, wartości pól, adresy z tokenami, adresy e-mail, numery telefonów i długie
   * ciągi cyfr (PESEL, NIP, konta), zostawiając strukturę potrzebną do oceny parserów.
   */
  function zanonimizujHtml(html, limit = LIMIT_FRAGMENTU) {
    const tekst = String(html || "")
      .replace(/<script\b[\s\S]*?<\/script>/gi, "<script>…</script>")
      .replace(/<style\b[\s\S]*?<\/style>/gi, "<style>…</style>")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/\s(?:data-url|data-token|data-key|data-csrf|nonce|integrity)=("[^"]*"|'[^']*')/gi, "")
      .replace(/(<input\b[^>]*?\svalue=)("[^"]*"|'[^']*')/gi, '$1"…"')
      .replace(/(<textarea\b[^>]*>)[\s\S]*?(<\/textarea>)/gi, "$1…$2")
      .replace(PARAMETRY_WRAŻLIWE, "$1[ukryto]")
      .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[e-mail]")
      .replace(/(?:\+?\d{2}[\s-]?)?\b\d{3}[\s-]\d{3}[\s-]\d{3}\b/g, "[telefon]")
      .replace(/\b\d{9,}\b/g, "[numer]")
      .replace(/\s+/g, " ")
      .trim();
    return tekst.length > limit ? tekst.slice(0, limit) + "…[obcięto " + (tekst.length - limit) + " znaków]" : tekst;
  }

  function fragment(dokument, selektor, limit) {
    const element = dokument?.querySelector(selektor);
    return element ? zanonimizujHtml(element.outerHTML, limit) : null;
  }

  function opisFiltrów(filtry) {
    if (!filtry) { return null; }
    return {
      ostatnieMiejscaTak: filtry.potwierdzone,
      neutralnaOpcja: filtry.neutralne,
      formatDatyZPola: filtry.formatDaty || null,
      kategoria: filtry.kategorie
        ? { nazwaPola: filtry.kategorie.nazwa, liczbaOpcji: filtry.kategorie.opcje.length } : null,
      zastosowane: filtry.zastosowane || null
    };
  }

  /**
   * Zbiera z jednej strony kalendarza SEMPER dane diagnostyczne parserów i zanonimizowane fragmenty HTML.
   * `dokument` to sparsowany DOM, `wynikParsera` to wynik `parsujStronęKalendarzaSemper` dla tego dokumentu.
   */
  function zbierzPróbkęKalendarzaSemper(dokument, wynikParsera, adres) {
    const wiersze = [...dokument.querySelectorAll("tr.bg1, tr.bg2")].filter((wiersz) => wiersz.cells.length >= 5);
    const pierwszyWiersz = wiersze.find((wiersz) => wiersz.querySelector('a[href*="/trainings/details/"]')) || wiersze[0];
    const numeryStron = wynikParsera.strony.map((strona) => strona.numer);
    return {
      adres: zanonimizujHtml(adres, 400),
      liczbaSzkoleń: wynikParsera.liczbaSzkoleń,
      liczbaWierszyParsera: wynikParsera.terminy.length,
      liczbaWierszyDom: wiersze.length,
      niewczytaneWiersze: wynikParsera.niewczytaneWiersze,
      błędyPaginacji: wynikParsera.błędyPaginacji,
      najwyższaStronaPaginacji: numeryStron.length ? Math.max(...numeryStron) : null,
      znacznikiOstatnichMiejsc: wynikParsera.terminy.filter((termin) => termin.potwierdzony === true).length,
      filtry: opisFiltrów(wynikParsera.filtry),
      fragmenty: {
        formularz: fragment(dokument, "form.wyszukaj", 2500),
        nagłówekTabeli: fragment(dokument, "th#start, th.sort_tab", 400),
        pierwszyWiersz: pierwszyWiersz ? zanonimizujHtml(pierwszyWiersz.outerHTML, 2500) : null,
        paginacja: fragment(dokument, "table.nums", 1800)
      }
    };
  }

  function nierozpoznane(sesja, próby, bur) {
    const lista = [];
    for (const [faza, próba] of Object.entries(próby || {})) {
      if (!próba || próba.błąd) { continue; }
      const filtry = próba.filtry;
      if (!filtry) { lista.push("[" + faza + "] nie rozpoznano pola „Ostatnie miejsca” (select[name=last])"); continue; }
      if (filtry.ostatnieMiejscaTak == null) { lista.push("[" + faza + "] nie rozpoznano opcji „Tak” filtra „Ostatnie miejsca”"); }
      if (filtry.neutralnaOpcja == null) { lista.push("[" + faza + "] nie rozpoznano neutralnej opcji filtra „Ostatnie miejsca”"); }
      if (!filtry.kategoria) { lista.push("[" + faza + "] nie rozpoznano listy kategorii"); }
      if (próba.niewczytaneWiersze) { lista.push("[" + faza + "] wierszy tabeli niezrozumianych przez parser: " + próba.niewczytaneWiersze); }
      if (próba.błędyPaginacji) { lista.push("[" + faza + "] odnośników paginacji niezrozumianych przez parser: " + próba.błędyPaginacji); }
      if (próba.liczbaSzkoleń == null) { lista.push("[" + faza + "] nie odczytano licznika „Liczba szkoleń”"); }
    }
    for (const faza of ["potwierdzone", "wszystkie"]) {
      const statystyki = sesja?.diagnostyka?.[faza];
      if (statystyki?.nierozpoznaneWiersze) { lista.push("[sesja:" + faza + "] wiersze bez dat lub adresu: " + statystyki.nierozpoznaneWiersze); }
      if (statystyki?.błędyPaginacji) { lista.push("[sesja:" + faza + "] błędy paginacji: " + statystyki.błędyPaginacji); }
    }
    if (bur) {
      if (!bur.lista) { lista.push("[BUR] nie znaleziono tabeli „Lista moich usług”"); }
      else {
        const brakujące = ["numer", "tytuł", "miejscowość", "dataOd", "dataDo", "status"]
          .filter((klucz) => bur.lista.kolumny?.[klucz] === undefined);
        if (brakujące.length) { lista.push("[BUR] nie rozpoznano kolumn: " + brakujące.join(", ")); }
        if (bur.lista.stanListy && !bur.lista.stanListy.wiersze?.some((wiersz) => wiersz.edytujUrl)) {
          lista.push("[BUR] brak odnośników „Edycja usługi” w odczytanych wierszach");
        }
      }
    }
    return lista;
  }

  function rozbieżności(sesja, próby) {
    const lista = [];
    for (const faza of ["potwierdzone", "wszystkie"]) {
      const statystyki = sesja?.diagnostyka?.[faza];
      if (statystyki && statystyki.zadeklarowanaLiczba != null && statystyki.zadeklarowanaLiczba !== statystyki.rekordyUnikalne) {
        lista.push("[sesja:" + faza + "] licznik SEMPER " + statystyki.zadeklarowanaLiczba + " ≠ unikalne terminy " + statystyki.rekordyUnikalne);
      }
      statystyki?.ostrzeżenia?.forEach((ostrzeżenie) => lista.push("[sesja:" + faza + "] " + ostrzeżenie));
    }
    const a = sesja?.diagnostyka?.potwierdzone;
    const b = sesja?.diagnostyka?.wszystkie;
    if (a && b && b.potwierdzone != null && b.potwierdzone !== a.rekordyUnikalne) {
      lista.push("Faza B ma " + b.potwierdzone + " terminów oznaczonych jako ostatnie miejsca, a faza A zwróciła " + a.rekordyUnikalne + ".");
    }
    for (const [faza, próba] of Object.entries(próby || {})) {
      if (próba && !próba.błąd && próba.liczbaWierszyDom !== próba.liczbaWierszyParsera) {
        lista.push("[" + faza + "] wierszy w DOM " + próba.liczbaWierszyDom + ", rozpoznanych " + próba.liczbaWierszyParsera);
      }
    }
    return lista;
  }

  function opiszTypStrony(adres) {
    const url = String(adres || "");
    if (przestrzeń.czyAdresListyUsługBur?.(url)) { return "BUR: lista „Moje usługi”"; }
    if (/^https:\/\/([a-z0-9-]+\.)?uslugirozwojowe\.parp\.gov\.pl\//i.test(url)) { return "BUR: inna strona"; }
    if (/^https:\/\/(www\.)?szkolenia-semper\.pl\//i.test(url)) { return "SEMPER"; }
    if (/^chrome-extension:\/\//i.test(url)) { return "panel rozszerzenia"; }
    return url ? "inna strona" : "nieznana";
  }

  function zbudujRaportDiagnostycznyRefresh(wejście) {
    const sesja = wejście.sesja || null;
    const próby = wejście.próbySemper || {};
    const a = sesja?.diagnostyka?.potwierdzone || null;
    const b = sesja?.diagnostyka?.wszystkie || null;
    const kategoria = sesja?.filtry
      ? { wartość: sesja.filtry.kategoria || null, etykieta: sesja.filtry.etykietaKategorii || null } : null;
    const bur = wejście.bur || null;
    const raport = {
      raport: "Diagnostyka Refresh BUR",
      wygenerowano: wejście.czas || new Date().toISOString(),
      wersjaRozszerzenia: wejście.wersja || null,
      profil: wejście.profil || null,
      aktywnaKarta: { typStrony: opiszTypStrony(wejście.adresKarty), host: wejście.adresKarty ? safeHost(wejście.adresKarty) : null },
      sesja: sesja ? {
        status: sesja.status, postęp: sesja.postęp, próba: sesja.próba, zakres: sesja.zakres?.tekstPola || null,
        zakresIso: sesja.zakres ? [sesja.zakres.odIso, sesja.zakres.doIso] : null, kategoria,
        tytuł: sesja.filtry?.tytuł ? "(ustawiony, " + sesja.filtry.tytuł.length + " znaków)" : null,
        błędy: (sesja.błędy || []).map((błąd) => ({ faza: błąd.faza, opis: String(błąd.opis).slice(0, 300) }))
      } : null,
      filtry: Object.fromEntries(Object.entries(próby).map(([faza, próba]) => [faza, próba?.błąd ? { błąd: próba.błąd } : próba?.filtry || null])),
      liczby: {
        stronyWyników: { potwierdzone: a?.liczbaStron ?? próby.potwierdzone?.najwyższaStronaPaginacji ?? null, wszystkie: b?.liczbaStron ?? próby.wszystkie?.najwyższaStronaPaginacji ?? null },
        pobraneRekordy: { potwierdzone: a?.rekordyUnikalne ?? null, wszystkie: b?.rekordyUnikalne ?? null },
        deklarowaneLicznikiSemper: { potwierdzone: a?.zadeklarowanaLiczba ?? próby.potwierdzone?.liczbaSzkoleń ?? null, wszystkie: b?.zadeklarowanaLiczba ?? próby.wszystkie?.liczbaSzkoleń ?? null },
        zakwalifikowaneTematy: sesja?.plan?.podsumowanie?.tematy ?? null,
        terminyPotwierdzone: sesja?.plan?.podsumowanie?.potwierdzone ?? null,
        terminyNiepotwierdzone: sesja?.plan?.podsumowanie?.niepotwierdzone ?? null,
        terminyWPlanie: sesja?.plan?.podsumowanie?.terminy ?? null,
        duplikaty: { potwierdzone: a?.duplikaty ?? null, wszystkie: b?.duplikaty ?? null }
      },
      nierozpoznaneElementy: nierozpoznane(sesja, próby, bur),
      błędyParserów: (wejście.błędy || []).map((błąd) => String(błąd).slice(0, 300)),
      rozbieżnościLicznikow: rozbieżności(sesja, próby),
      bur: bur ? {
        profilKonta: bur.profilKonta || null,
        kolumny: bur.lista?.kolumny || null,
        liczbaWierszyDanych: bur.lista?.liczbaWierszyDanych ?? null,
        stronicowanie: bur.lista?.stanListy ? {
          liczbaWszystkich: bur.lista.stanListy.liczbaWszystkich ?? null, widocznychWierszy: bur.lista.stanListy.wiersze?.length ?? null
        } : null,
        filtry: bur.lista?.filtry || null
      } : (wejście.błądBur ? { błąd: String(wejście.błądBur).slice(0, 300) } : null),
      fragmentyHtml: {
        semper: Object.fromEntries(Object.entries(próby).map(([faza, próba]) => [faza, próba?.fragmenty || null])),
        bur: bur?.lista?.pierwszyWierszHtml ? { pierwszyWiersz: zanonimizujHtml(bur.lista.pierwszyWierszHtml, 2500) } : null
      },
      pominięto: "Raport nie zawiera haseł, ciasteczek, tokenów sesji ani wartości pól formularzy. Fragmenty HTML są skrócone i zanonimizowane."
    };
    return { raport, tekst: JSON.stringify(raport, null, 2) };
  }

  function safeHost(adres) {
    try { return new URL(adres).host; } catch (błąd) { return null; }
  }

  Object.assign(przestrzeń, {
    zanonimizujHtmlDiagnostyczny: zanonimizujHtml,
    zbierzPróbkęKalendarzaSemper,
    zbudujRaportDiagnostycznyRefresh
  });
  globalny.BurAsystent = przestrzeń;
})(globalThis);
