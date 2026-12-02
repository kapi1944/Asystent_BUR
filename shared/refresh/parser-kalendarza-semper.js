(function zarejestrujParserKalendarzaSemper(globalny) {
  const przestrzeń = globalny.BurAsystent || {};
  const ADRES_KALENDARZA_SEMPER = "https://www.szkolenia-semper.pl/?option=com_trainings&name=&category_presets=on&city_presets=on&last=1&df=&dt=";

  function oczyśćTekst(tekst) {
    return String(tekst || "").replace(/\s+/g, " ").trim();
  }

  function rozwiążAdres(adres, bazowyUrl) {
    if (!adres) { return ""; }
    try {
      const url = new URL(adres, bazowyUrl);
      if (url.protocol !== "https:" || url.origin !== new URL(bazowyUrl).origin) { return ""; }
      url.hash = "";
      url.searchParams.sort();
      return url.href;
    } catch (błąd) { return ""; }
  }

  function odczytajPotwierdzenie(komórki) {
    // Produkcyjny SEMPER oznacza „ostatnie wolne miejsca” znacznikiem div.gw w komórce z datą.
    // Brak znacznika nie dowodzi braku potwierdzenia, więc zwraca null.
    if (Array.from(komórki).some((komórka) => Array.from(komórka.querySelectorAll(".gw"))
      .some((znacznik) => /ostatnie\s*(?:wolne\s*)?miejsca/i.test(oczyśćTekst(znacznik.textContent))))) { return true; }
    const tekst = Array.from(komórki).slice(5).flatMap((komórka) => [
      komórka.textContent, ...Array.from(komórka.querySelectorAll("[title], [aria-label], img[alt]")).flatMap((element) =>
        [element.getAttribute("title"), element.getAttribute("aria-label"), element.getAttribute("alt")])
    ]).map(oczyśćTekst).join(" ");
    if (/(?:niepotwierdzon|nie\s+potwierdzon|niegwarantowan)/i.test(tekst)) { return false; }
    if (/(?:\bpotwierdzon(?:y|e|a)\b|\bgwarantowan(?:y|e|a)\b|ostatnie\s+(?:wolne\s+)?miejsca)/i.test(tekst)) { return true; }
    return null;
  }

  function parsujWierszKalendarza(wiersz, bazowyUrl) {
    const komórki = wiersz.cells;
    if (!komórki || komórki.length < 5) { return null; }

    const tekstDat = oczyśćTekst(komórki[0].textContent);
    const daty = tekstDat.match(/\d{4}-\d{2}-\d{2}/g) || [];
    const odnośnik = komórki[1].querySelector("a[href]");
    if (!daty.length || !odnośnik) { return null; }

    const tytuł = oczyśćTekst(odnośnik.getAttribute("title") || odnośnik.textContent);
    const miejsce = oczyśćTekst(komórki[2].textContent);
    const url = rozwiążAdres(odnośnik.getAttribute("href"), bazowyUrl);
    if (!tytuł || !url) { return null; }
    const online = /\bonline\b|\bzdalnie\b/i.test(miejsce) || /[–—-]\s*online\s*$/i.test(tytuł);
    try { przestrzeń.utwórzZakresDatRefresh(daty[0], daty[1] || daty[0]); }
    catch (błąd) { return null; }

    return {
      tytuł, url, miejsce,
      ofertaId: przestrzeń.czyŁączeSzczegółówSzkolenia(url)
        ? new URL(url).pathname.match(/,(\d+)(?:\.|,)html$/i)?.[1] || "" : "",
      dataOd: daty[0],
      dataDo: daty[1] || daty[0],
      godziny: tekstDat.match(/\b(?:[01]\d|2[0-3]):[0-5]\d\b/g)?.join(" – ") || "",
      online: online || (miejsce ? false : null),
      czasTrwania: oczyśćTekst(komórki[3].textContent),
      cena: oczyśćTekst(komórki[4].textContent),
      potwierdzony: odczytajPotwierdzenie(komórki)
    };
  }

  function odczytajKategorie(formularz) {
    if (!formularz) { return null; }
    const pola = Array.from(formularz.querySelectorAll("select[name]")).filter((pole) => {
      const etykiety = Array.from(pole.labels || []).map((etykieta) => {
        const kopia = etykieta.cloneNode(true);
        kopia.querySelectorAll("select").forEach((węzeł) => węzeł.remove());
        return kopia.textContent;
      });
      const wskazane = (pole.getAttribute("aria-labelledby") || "").split(/\s+/)
        .map((id) => formularz.ownerDocument.getElementById(id)?.textContent);
      return [pole.getAttribute("aria-label"), ...etykiety, ...wskazane]
        .some((tekst) => /^(?:kategoria|kategorie)\s*:?$/i.test(oczyśćTekst(tekst)));
    });
    if (pola.length !== 1) { return null; }
    const pole = pola[0];
    return { nazwa: pole.name, opcje: odczytajOpcje(pole) };
  }

  function odczytajOpcje(pole) {
    return Array.from(pole?.options || []).filter((opcja) => !opcja.disabled)
      .map((opcja) => ({ wartość: opcja.value, etykieta: oczyśćTekst(opcja.textContent) }));
  }

  function odczytajFiltry(dokument) {
    const pola = dokument.querySelectorAll('select[name="last"]');
    if (pola.length !== 1) { return null; }
    const pole = pola[0];
    const formularz = pole.form;
    const od = formularz?.elements.namedItem("df");
    const doDaty = formularz?.elements.namedItem("dt");
    const opcje = odczytajOpcje(pole);
    const potwierdzone = opcje.filter((opcja) => /^tak$/i.test(opcja.etykieta));
    const neutralne = opcje.filter((opcja) => /^(?:wszystkie(?: szkolenia| terminy)?|dowolne|bez filtra)$/i.test(opcja.etykieta)
      || (opcja.wartość === "" && /^(?:[-–—]+)?$/.test(opcja.etykieta)));
    const kategorie = odczytajKategorie(formularz);
    const formatDaty = od?.getAttribute("data-date-format") || od?.getAttribute("placeholder") || "";
    return {
      potwierdzone: potwierdzone.length === 1 ? potwierdzone[0].wartość : null,
      neutralne: neutralne.length === 1 ? neutralne[0].wartość : null,
      kategorie,
      formatDaty,
      zastosowane: { ostatnie: pole.value, od: od?.value, do: doDaty?.value,
        tytuł: formularz?.elements.namedItem("name")?.value,
        kategoria: kategorie ? formularz.elements.namedItem(kategorie.nazwa)?.value : null }
    };
  }

  function odczytajLicznikSzkoleń(dokument) {
    const etykieta = /Liczba szkoleń:\s*/i;
    const teksty = dokument.createTreeWalker(dokument.body, globalny.NodeFilter.SHOW_TEXT);
    while (teksty.nextNode()) {
      const węzeł = teksty.currentNode;
      if (!etykieta.test(węzeł.textContent)) { continue; }
      for (const tekst of [węzeł.textContent, węzeł.parentElement.textContent]) {
        const dopasowanie = oczyśćTekst(tekst).match(/Liczba szkoleń:\s*(\d+(?: \d{3})*)/i);
        if (dopasowanie) { return Number(dopasowanie[1].replaceAll(" ", "")); }
      }
    }
    return null;
  }

  function parsujStronęKalendarzaSemper(dokument, bazowyUrl = ADRES_KALENDARZA_SEMPER) {
    const wiersze = [...dokument.querySelectorAll("tr.bg1, tr.bg2")];
    const terminy = wiersze.map((wiersz) => parsujWierszKalendarza(wiersz, bazowyUrl)).filter(Boolean);
    const strony = [];
    let błędyPaginacji = 0;
    for (const odnośnik of dokument.querySelectorAll("a[title^='Strona:']")) {
      const numer = Number(odnośnik.getAttribute("title").match(/^Strona:\s*(\d+)\s*$/i)?.[1]);
      const url = rozwiążAdres(odnośnik.getAttribute("href"), bazowyUrl);
      if (numer > 0 && url) { strony.push({ numer, url }); }
      else { błędyPaginacji += 1; }
    }

    return {
      terminy, strony, błędyPaginacji,
      niewczytaneWiersze: wiersze.filter((wiersz) => wiersz.cells.length >= 5).length - terminy.length,
      liczbaSzkoleń: odczytajLicznikSzkoleń(dokument),
      filtry: odczytajFiltry(dokument)
    };
  }

  function formatujDatęKalendarza(iso, format) {
    const wzorzec = format.toLowerCase().trim();
    if (/^(dd|d)[./-](mm|m)[./-](yyyy|yy|y|rrrr)$/.test(wzorzec)) {
      return iso.split("-").reverse().join(wzorzec.match(/[./-]/)[0]);
    }
    return iso;
  }

  function utwórzZapytanieKalendarzaSemper(filtry, zakres, opcje, faza) {
    const potwierdzenie = faza === "potwierdzone" ? filtry?.potwierdzone : filtry?.neutralne;
    if (potwierdzenie == null || (faza === "wszystkie" && potwierdzenie === filtry.potwierdzone)) {
      throw new Error(faza === "potwierdzone"
        ? "Nie rozpoznano opcji „Tak” filtra „Ostatnie miejsca” w formularzu SEMPER."
        : "Nie można potwierdzić neutralnej wartości filtra „Ostatnie miejsca” w formularzu SEMPER.");
    }
    const kategoria = opcje.kategoria;
    if (kategoria !== "" && !filtry.kategorie?.opcje.some((opcja) => opcja.wartość === kategoria)) {
      throw new Error("Wybranej kategorii nie ma w formularzu SEMPER.");
    }
    const ustawione = {
      ostatnie: potwierdzenie, od: formatujDatęKalendarza(zakres.odIso, filtry.formatDaty),
      do: formatujDatęKalendarza(zakres.doIso, filtry.formatDaty),
      tytuł: faza === "potwierdzone" ? opcje.tytuł : "",
      kategoria: kategoria === "" ? null : kategoria
    };
    const adres = new URL(ADRES_KALENDARZA_SEMPER);
    adres.searchParams.set("last", ustawione.ostatnie);
    adres.searchParams.set("df", ustawione.od);
    adres.searchParams.set("dt", ustawione.do);
    adres.searchParams.set("name", ustawione.tytuł);
    if (ustawione.kategoria !== null) { adres.searchParams.set(filtry.kategorie.nazwa, ustawione.kategoria); }
    return { adres, ustawione };
  }

  async function pobierzWszystkieTerminyKalendarzaSemper(zależności) {
    const adresStartowy = new URL(zależności.url || ADRES_KALENDARZA_SEMPER);
    const kolejka = [{ numer: 1, url: adresStartowy.href }];
    const odwiedzone = new Set([1]);
    const terminy = new Map();
    const ostrzeżenia = [];
    let liczbaSzkoleń = null;
    let liczbaStron = 0;
    let duplikaty = 0;
    let nierozpoznaneWiersze = 0;
    let błędyPaginacji = 0;

    while (kolejka.length) {
      const { numer, url } = kolejka.shift();
      const wynik = zależności.parsujHtml(await zależności.pobierzHtml(url), url);
      liczbaStron += 1;
      nierozpoznaneWiersze += wynik.niewczytaneWiersze || 0;
      błędyPaginacji += wynik.błędyPaginacji || 0;
      if (liczbaSzkoleń === null) { liczbaSzkoleń = wynik.liczbaSzkoleń; }
      if (wynik.liczbaSzkoleń !== null && wynik.liczbaSzkoleń !== liczbaSzkoleń) {
        ostrzeżenia.push("Licznik szkoleń zmienił się w czasie pobierania.");
      }
      if (wynik.niewczytaneWiersze || wynik.błędyPaginacji) {
        ostrzeżenia.push("Nie udało się odczytać wszystkich danych strony " + numer + ".");
      }
      if (zależności.ustawione) {
        const zastosowane = wynik.filtry?.zastosowane;
        const zgodne = zastosowane && Object.entries(zależności.ustawione).every(([klucz, wartość]) =>
          wartość === null || zastosowane[klucz] === wartość);
        if (!zgodne) { ostrzeżenia.push("Strona " + numer + " nie potwierdziła zastosowania filtrów SEMPER."); }
      }

      for (const termin of wynik.terminy) {
        const klucz = przestrzeń.kluczTerminuRefresh(termin);
        const poprzedni = terminy.get(klucz);
        if (poprzedni) { duplikaty += 1; }
        if (!poprzedni || poprzedni.potwierdzony == null) { terminy.set(klucz, termin); }
        else if (termin.potwierdzony != null && poprzedni.potwierdzony !== termin.potwierdzony) {
          ostrzeżenia.push("Sprzeczny status potwierdzenia terminu „" + termin.tytuł + "”.");
        }
      }
      for (const strona of wynik.strony) {
        if (odwiedzone.has(strona.numer)) { continue; }
        if (liczbaSzkoleń === null || strona.numer > Math.max(1, liczbaSzkoleń)) {
          ostrzeżenia.push("Paginacja kalendarza nie zgadza się z licznikiem szkoleń.");
          continue;
        }
        const adres = new URL(strona.url);
        for (const [parametr, wartość] of adresStartowy.searchParams) {
          adres.searchParams.set(parametr, wartość);
        }
        odwiedzone.add(strona.numer);
        kolejka.push({ numer: strona.numer, url: adres.href });
      }
    }

    if ([...odwiedzone].some((numer) => numer > odwiedzone.size)) {
      ostrzeżenia.push("Brakuje stron w paginacji kalendarza SEMPER.");
    }
    if (liczbaSzkoleń === null) {
      ostrzeżenia.push("Nie odczytano licznika szkoleń SEMPER.");
    } else if (liczbaSzkoleń !== terminy.size) {
      ostrzeżenia.push("SEMPER deklaruje " + liczbaSzkoleń + " szkoleń, a pobrano " + terminy.size + " terminów.");
    }
    const lista = [...terminy.values()];
    return {
      terminy: lista, liczbaSzkoleń, liczbaStron, ostrzeżenia, kompletne: ostrzeżenia.length === 0,
      statystyki: {
        liczbaStron, rekordyUnikalne: lista.length, zadeklarowanaLiczba: liczbaSzkoleń, duplikaty,
        nierozpoznaneWiersze, błędyPaginacji,
        potwierdzone: lista.filter((termin) => termin.potwierdzony === true).length,
        niepotwierdzone: lista.filter((termin) => termin.potwierdzony === false).length,
        statusNieznany: lista.filter((termin) => termin.potwierdzony == null).length,
        ostrzeżenia: ostrzeżenia.slice(0, 10)
      }
    };
  }

  Object.assign(przestrzeń, {
    ADRES_KALENDARZA_SEMPER, parsujStronęKalendarzaSemper, utwórzZapytanieKalendarzaSemper,
    pobierzWszystkieTerminyKalendarzaSemper
  });
  globalny.BurAsystent = przestrzeń;
})(globalThis);
