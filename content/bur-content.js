(function uruchomBurContent(globalny) {
  const przestrzen = globalny.BurAsystent || {};
  const komunikaty = przestrzen.KOMUNIKATY;
  const storageApi = przestrzen.storageApi;
  const kluczeStorage = przestrzen.KLUCZE_STORAGE;
  let ostatnieWykryteKontoBur = null;
  let timerWykrywaniaKontaBur = null;
  let timerAutomatycznejWalidacjiBur = null;
  let automatycznaWalidacjaBurWToku = false;
  let ponówAutomatycznąWalidacjęBur = false;
  let timerAutomatycznejKorektyKompetencji = null;
  let timerKomunikatuKorektyKompetencji = null;
  const WERSJA_SKRYPTU_BUR = "naprawa-walidacji-przelacznikow-bur-2026-08-06-v3";
  const selektory = {
    edytorProgramu: "#programiharmonogramuslugisekcja-programuslugi-wysiwyg > div.ql-editor",
    tabelaHarmonogramu: "#harmonogram-grid > div > table",
    importHarmonogramu: "#import"
  };

  function czyWidoczny(element) {
    if (!element) {
      return false;
    }

    const styl = getComputedStyle(element);
    return styl.display !== "none" && styl.visibility !== "hidden" && element.offsetParent !== null;
  }

  function pobierzWidocznyTekst(element) {
    return element && czyWidoczny(element) ? String(element.innerText || element.textContent || "").trim() : "";
  }

  function odczytajNazweKontaBur() {
    const selektoryNagłówka = ["header [class*='organization']", "header [class*='company']", "header [class*='provider']", "header h1", "header h2", "[role='banner'] h1", "[role='banner'] h2"];
    const kandydaci = [];
    selektoryNagłówka.forEach(function dodajZSelektora(selektor) { document.querySelectorAll(selektor).forEach(function dodaj(element) { kandydaci.push(element); }); });
    if (!kandydaci.length) {
      const nagłówek = document.querySelector("header, [role='banner'], .header, .page-header") || document.body;
      Array.from(nagłówek.querySelectorAll("h1, h2, h3, [class*='title'], [class*='name']")).slice(0, 40).forEach(function dodaj(element) { kandydaci.push(element); });
    }
    for (let indeks = 0; indeks < kandydaci.length; indeks += 1) {
      const tekst = pobierzWidocznyTekst(kandydaci[indeks]);
      if (przestrzen.wykryjProfilPoNazwieKontaBur(tekst)) { return tekst; }
    }
    const tekstStrony = String(document.body && (document.body.innerText || document.body.textContent) || "");
    const znormalizowanyTekstStrony = przestrzen.normalizujNazweKontaBur(tekstStrony);
    const profilPoPełnejNazwie = ["iist", "semper"].map(function pobierzProfil(id) {
      return przestrzen.pobierzProfilDostawcy(id);
    }).find(function znajdźProfil(profil) {
      return profil && znormalizowanyTekstStrony.includes(przestrzen.normalizujNazweKontaBur(profil.pełnaNazwa));
    });
    if (profilPoPełnejNazwie) { return profilPoPełnejNazwie.pełnaNazwa; }
    const górnaCzęść = Array.from(document.body.querySelectorAll("body *")).slice(0, 300);
    for (let indeks = 0; indeks < górnaCzęść.length; indeks += 1) {
      const tekst = pobierzWidocznyTekst(górnaCzęść[indeks]);
      if (przestrzen.wykryjProfilPoNazwieKontaBur(tekst)) { return tekst; }
    }
    return "";
  }

  function wykryjKontoBur(opcje = {}) {
    const nazwaOrganizacji = odczytajNazweKontaBur();
    const profil = przestrzen.wykryjProfilPoNazwieKontaBur(nazwaOrganizacji);
    const wynik = { profilId: profil ? profil.id : null, nazwaOrganizacji: nazwaOrganizacji, nazwaProfilu: profil ? profil.nazwa : null };
    if (!opcje?.bezPowiadomienia && JSON.stringify(wynik) !== JSON.stringify(ostatnieWykryteKontoBur)) {
      ostatnieWykryteKontoBur = wynik;
      if (chrome.runtime && typeof chrome.runtime.sendMessage === "function") {
        chrome.runtime.sendMessage({ typ: komunikaty.ZMIENIONO_WYKRYTE_KONTO_BUR, wynik: wynik });
      }
    }
    return wynik;
  }

  function zaplanujWykrycieKontaBur() { clearTimeout(timerWykrywaniaKontaBur); timerWykrywaniaKontaBur = setTimeout(wykryjKontoBur, 250); }

  function obserwujZmianyKontaBur() {
    new MutationObserver(zaplanujWykrycieKontaBur).observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  function pobierzWartośćElementu(element) {
    if (!element) {
      return "";
    }

    if ("value" in element && element.value) {
      return element.value;
    }

    return element.textContent || "";
  }

  function wywołajZdarzenia(element) {
    if (!element) {
      return;
    }

    ["input", "change", "blur"].forEach(function wywołaj(typ) {
      element.dispatchEvent(new Event(typ, { bubbles: true }));
    });
  }

  function opóźnij(ms) {
    return new Promise(function poczekaj(resolve) {
      setTimeout(resolve, ms);
    });
  }

  function pobierzStanProgramuHarmonogramu() {
    return {
      znalezionoEdytorProgramu: Boolean(document.querySelector(selektory.edytorProgramu)),
      znalezionoTabelęHarmonogramu: Boolean(document.querySelector(selektory.tabelaHarmonogramu)),
      znalezionoPrzyciskImportu: Boolean(document.querySelector(selektory.importHarmonogramu))
    };
  }

  function uzupełnijProgramUsługi(program, programGotowy) {
    const edytor = document.querySelector(selektory.edytorProgramu);

    if (!edytor) {
      return {
        ok: false,
        błąd: "Nie znaleziono edytora programu usługi w BUR."
      };
    }

    const tekstProgramu = programGotowy ? String(program || "").trim() : przestrzen.przygotujTekstProgramu(program || "");
    const htmlProgramu = przestrzen.konwertujTekstProgramuNaHtml(tekstProgramu);

    edytor.innerHTML = htmlProgramu;
    wywołajZdarzenia(edytor);
    wywołajZdarzenia(edytor.closest("[contenteditable='true']") || edytor.parentElement);

    return {
      ok: true,
      komunikat: "Uzupełniono program usługi i dopisano informację organizacyjną."
    };
  }

  function normalizujTekstTabeli(tekst) {
    return String(tekst || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim().toLocaleLowerCase("pl-PL");
  }

  function pobierzKomórkiWiersza(wiersz) {
    return Array.from(wiersz.children || []).filter(function tylkoKomórki(element) {
      return element.tagName === "TD" || element.tagName === "TH";
    });
  }

  function znajdźIndeksyKolumnHarmonogramu(tabela) {
    const nagłówek = Array.from(tabela.querySelectorAll("thead tr, tr")).find(function znajdź(wiersz) {
      const tekst = normalizujTekstTabeli(wiersz.textContent);
      return /typ\s+aktywno|rodzaj\s+zaj|przedmiot|temat/.test(tekst)
        && /prowad|trener/.test(tekst)
        && /data|dzień|dzien/.test(tekst);
    });
    const indeksy = { numer: 0, typAktywności: 1, data: 2, od: 3, do: 4, przedmiot: 5, prowadzący: 6 };

    if (!nagłówek) {
      return indeksy;
    }

    pobierzKomórkiWiersza(nagłówek).forEach(function przypisz(komórka, indeks) {
      const tekst = normalizujTekstTabeli(komórka.textContent);
      if (/^lp\.?$|liczba|numer/.test(tekst)) { indeksy.numer = indeks; }
      else if (/typ\s+aktywno|rodzaj\s+zaj/.test(tekst)) { indeksy.typAktywności = indeks; }
      else if (/data|dzień|dzien|termin/.test(tekst)) { indeksy.data = indeks; }
      else if (/^od$|rozpoczę/.test(tekst)) { indeksy.od = indeks; }
      else if (/^do$|zakończe/.test(tekst)) { indeksy.do = indeks; }
      else if (/przedmiot|temat/.test(tekst)) { indeksy.przedmiot = indeks; }
      else if (/prowad|trener/.test(tekst)) { indeksy.prowadzący = indeks; }
    });
    return indeksy;
  }

  function pobierzWierszeTabeliHarmonogramu() {
    const tabela = document.querySelector(selektory.tabelaHarmonogramu);

    if (!tabela) {
      return [];
    }

    return Array.from(tabela.querySelectorAll("tbody tr, tr")).filter(function zostawPozycjęHarmonogramu(wiersz) {
      const komórki = pobierzKomórkiWiersza(wiersz);
      const numerPozycji = komórki.length
        ? String(komórki[0].textContent || "").replace(/\s+/g, " ").trim()
        : "";

      /*
       * Tabela BUR zawiera także pięć wierszy podsumowania godzin.
       * Pozycja harmonogramu ma numer w pierwszej kolumnie i komplet kolumn,
       * dlatego nie wolno traktować podsumowań jako istniejących pozycji.
       */
      return komórki.length >= 7 && /^\d+$/.test(numerPozycji) && wiersz.closest("thead") === null;
    });
  }

  function odczytajWierszeHarmonogramu() {
    const tabela = document.querySelector(selektory.tabelaHarmonogramu);
    const indeksy = tabela ? znajdźIndeksyKolumnHarmonogramu(tabela) : {};
    return pobierzWierszeTabeliHarmonogramu().map(function odczytaj(wiersz, indeks) {
      const komórki = pobierzKomórkiWiersza(wiersz);
      function wartość(nazwa) {
        const komórka = komórki[indeksy[nazwa]];
        return String(komórka ? komórka.textContent || "" : "").replace(/\s+/g, " ").trim();
      }
      return {
        numer: wartość("numer") || String(indeks + 1),
        typAktywności: wartość("typAktywności"),
        data: wartość("data"),
        od: wartość("od"),
        do: wartość("do"),
        przedmiot: wartość("przedmiot"),
        prowadzący: wartość("prowadzący"),
        tekst: String(wiersz.textContent || "").replace(/\s+/g, " ").trim(),
        element: wiersz
      };
    }).filter(function zostaw(wiersz) {
      return Boolean(wiersz.tekst);
    });
  }

  function pobierzLiczbęPozycjiWTabeli() {
    return odczytajWierszeHarmonogramu().length;
  }

  function odczytajPodsumowanieHarmonogramuBur() {
    const tabela = document.querySelector(selektory.tabelaHarmonogramu);
    const podsumowanie = {};
    if (!tabela) {
      return podsumowanie;
    }
    Array.from(tabela.querySelectorAll("tr")).forEach(function odczytajWiersz(wiersz) {
      const tekst = normalizujTekstTabeli(wiersz.textContent);
      const czas = tekst.match(/(\d{1,3}:\d{2})/);
      if (!czas) {
        return;
      }
      if (/suma godzin zegarowych usługi/.test(tekst)) { podsumowanie.zegarowe = czas[1]; }
      else if (/suma godzin zajęć/.test(tekst)) { podsumowanie.zajęcia = czas[1]; }
      else if (/suma godzin walidacji/.test(tekst)) { podsumowanie.walidacja = czas[1]; }
      else if (/suma przerw/.test(tekst)) { podsumowanie.przerwy = czas[1]; }
      else if (/suma godzin dydaktycznych bez przerw/.test(tekst)) { podsumowanie.dydaktyczneBezPrzerw = czas[1]; }
    });
    return podsumowanie;
  }

  function znajdźPowiązanyInputPlikuImportu(przyciskImportu) {
    if (!przyciskImportu) {
      return null;
    }

    const idInputa = przyciskImportu.getAttribute("for")
      || przyciskImportu.getAttribute("data-target")
      || przyciskImportu.getAttribute("aria-controls");

    if (idInputa) {
      const powiązanyInput = document.getElementById(idInputa.replace(/^#/, ""));

      if (powiązanyInput && powiązanyInput.matches("input[type='file']")) {
        return powiązanyInput;
      }
    }

    let kontener = przyciskImportu.parentElement;

    for (let poziom = 0; kontener && poziom < 8; poziom += 1, kontener = kontener.parentElement) {
      const kandydaci = Array.from(kontener.querySelectorAll("input[type='file']"));
      const dokładni = kandydaci.filter(function pasujeDoHarmonogramu(input) {
        const opis = [
          input.id,
          input.name,
          input.getAttribute("accept"),
          input.getAttribute("aria-label"),
          input.getAttribute("data-purpose")
        ].join(" ");

        return /harmonogram|xlsx|spreadsheetml|excel|import/i.test(opis);
      });

      if (dokładni.length === 1) {
        return dokładni[0];
      }

      if (kandydaci.length === 1
        && /import\s+harmonogramu/i.test(String(kontener.textContent || "").replace(/\s+/g, " "))) {
        return kandydaci[0];
      }
    }

    return null;
  }

  async function znajdźInputPlikuImportu() {
    const przyciskImportu = document.querySelector(selektory.importHarmonogramu);

    if (!przyciskImportu || przyciskImportu.id !== "import") {
      return null;
    }

    let inputPliku = znajdźPowiązanyInputPlikuImportu(przyciskImportu);

    if (inputPliku) {
      return inputPliku;
    }

    /*
     * BUR może tworzyć techniczny input dopiero po użyciu przycisku
     * „Wybierz plik”. Uruchamiamy wyłącznie #import — nigdy globalny
     * przycisk zaczynający się od słowa „Dodaj”.
     */
    przyciskImportu.click();

    for (let próba = 0; próba < 10; próba += 1) {
      await opóźnij(75);
      inputPliku = znajdźPowiązanyInputPlikuImportu(przyciskImportu);

      if (inputPliku) {
        return inputPliku;
      }
    }

    return null;
  }

  function znajdźPrzyciskWykonaniaImportu(inputPliku) {
    const kontener = inputPliku
      ? inputPliku.closest("form, section, fieldset, .form-group, .row, div")
      : null;

    if (!kontener) {
      return null;
    }

    return Array.from(kontener.querySelectorAll("button, input[type='button'], input[type='submit']"))
      .find(function znajdź(element) {
        const tekst = String(pobierzWartośćElementu(element) || element.getAttribute("aria-label") || "")
          .replace(/\s+/g, " ")
          .trim();

        return czyWidoczny(element)
          && !element.disabled
          && /^(importuj|wczytaj|zaimportuj)\b/i.test(tekst);
      }) || null;
  }

  async function poczekajNaWynikImportu(pozycje, liczbaPrzed, podsumowanie) {
    let ostatniRaport = sprawdzHarmonogramPoWypelnieniu(pozycje || [], podsumowanie);

    if (pobierzLiczbęPozycjiWTabeli() > liczbaPrzed && ostatniRaport.ok) {
      return {
        ok: true,
        raport: ostatniRaport
      };
    }

    for (let próba = 0; próba < 24; próba += 1) {
      await opóźnij(500);
      ostatniRaport = sprawdzHarmonogramPoWypelnieniu(pozycje || [], podsumowanie);

      if (pobierzLiczbęPozycjiWTabeli() > liczbaPrzed && ostatniRaport.ok) {
        return {
          ok: true,
          raport: ostatniRaport
        };
      }
    }

    return {
      ok: false,
      raport: ostatniRaport
    };
  }

  function pobierzMigawkęZasobówSieciowych() {
    if (typeof performance === "undefined" || typeof performance.getEntriesByType !== "function") {
      return [];
    }

    return performance.getEntriesByType("resource").map(function mapujZasób(wpis) {
      return {
        nazwa: wpis.name,
        typ: wpis.initiatorType || "",
        start: Math.round(wpis.startTime || 0),
        czas: Math.round(wpis.duration || 0)
      };
    });
  }

  function utwórzDiagnostykęImportuCsv(pozycje) {
    return {
      wersja: WERSJA_SKRYPTU_BUR,
      rozpoczęto: new Date().toISOString(),
      czasStartMs: Date.now(),
      oczekiwanePozycje: Array.isArray(pozycje) ? pozycje.length : 0,
      etapy: [],
      input: null,
      plik: null,
      eventy: [],
      tabela: {
        przed: pobierzLiczbęPozycjiWTabeli(),
        po: null,
        liczbaMutacji: 0
      },
      sieć: {
        przed: pobierzMigawkęZasobówSieciowych(),
        noweZasoby: []
      },
      wniosek: ""
    };
  }

  function dodajEtapDiagnostyki(diagnostyka, etap, szczegóły) {
    const wpis = {
      etap: etap,
      poMs: Date.now() - diagnostyka.czasStartMs
    };

    if (szczegóły !== undefined) {
      wpis.szczegóły = szczegóły;
    }

    diagnostyka.etapy.push(wpis);
    console.info("[BUR-DIAG]", etap, szczegóły === undefined ? "" : szczegóły);
  }

  async function importujHarmonogramPrzezCsv(pozycje, podsumowanie) {
    const diagnostyka = utwórzDiagnostykęImportuCsv(pozycje);
    const tabela = document.querySelector(selektory.tabelaHarmonogramu);
    let obserwatorTabeli = null;

    function zakończ(wynik) {
      if (obserwatorTabeli) {
        obserwatorTabeli.disconnect();
      }

      diagnostyka.tabela.po = pobierzLiczbęPozycjiWTabeli();
      diagnostyka.zakończono = new Date().toISOString();
      diagnostyka.czasCałkowityMs = Date.now() - diagnostyka.czasStartMs;

      const zasobyPo = pobierzMigawkęZasobówSieciowych();
      const kluczePrzed = new Set(diagnostyka.sieć.przed.map(function zbudujKlucz(wpis) {
        return wpis.nazwa + "|" + wpis.start;
      }));

      diagnostyka.sieć.noweZasoby = zasobyPo.filter(function tylkoNowe(wpis) {
        return !kluczePrzed.has(wpis.nazwa + "|" + wpis.start);
      }).slice(-30);

      if (wynik.ok) {
        diagnostyka.wniosek = "BUR dodał oczekiwane wiersze harmonogramu.";
      } else if (diagnostyka.tabela.liczbaMutacji === 0 && diagnostyka.sieć.noweZasoby.length === 0) {
        diagnostyka.wniosek = "Po syntetycznych zdarzeniach input/change nie wykryto zmiany tabeli ani nowego zasobu sieciowego. Najbardziej prawdopodobne: BUR ignoruje zdarzenia z isTrusted=false.";
      } else if (diagnostyka.sieć.noweZasoby.length > 0 && diagnostyka.tabela.po === diagnostyka.tabela.przed) {
        diagnostyka.wniosek = "Po imporcie wykryto aktywność sieciową, ale tabela pozostała bez zmian. Sprawdź kartę Network oraz odpowiedź serwera BUR.";
      } else if (diagnostyka.tabela.liczbaMutacji > 0 && diagnostyka.tabela.po === diagnostyka.tabela.przed) {
        diagnostyka.wniosek = "Tabela zmieniła DOM, ale liczba pozycji nadal wynosi 0. Możliwy komunikat walidacyjny BUR albo nieaktualny selektor wierszy.";
      } else {
        diagnostyka.wniosek = "Import nie został potwierdzony. Sprawdź etapy, eventy i nowe zasoby sieciowe.";
      }

      wynik.diagnostyka = diagnostyka;
      console.info("[BUR-DIAG] PODSUMOWANIE", diagnostyka);
      return wynik;
    }

    dodajEtapDiagnostyki(diagnostyka, "START_IMPORTU_CSV");

    if (tabela && typeof MutationObserver !== "undefined") {
      obserwatorTabeli = new MutationObserver(function zliczMutacje(mutacje) {
        diagnostyka.tabela.liczbaMutacji += mutacje.length;
      });
      obserwatorTabeli.observe(tabela, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true
      });
      dodajEtapDiagnostyki(diagnostyka, "OBSERWATOR_TABELI_URUCHOMIONY");
    } else {
      dodajEtapDiagnostyki(diagnostyka, "BRAK_TABELI_LUB_MUTATION_OBSERVER");
    }

    const inputPliku = await znajdźInputPlikuImportu();

    if (!inputPliku) {
      dodajEtapDiagnostyki(diagnostyka, "INPUT_PLIKU_NIEZNALEZIONY");
      return zakończ({
        ok: false,
        metoda: "CSV",
        błąd: "Nie znaleziono jednoznacznego inputa pliku powiązanego z przyciskiem #import."
      });
    }

    diagnostyka.input = {
      id: inputPliku.id || "",
      name: inputPliku.name || "",
      accept: inputPliku.accept || "",
      disabled: Boolean(inputPliku.disabled),
      className: String(inputPliku.className || ""),
      istniejącePliki: inputPliku.files ? inputPliku.files.length : 0
    };
    dodajEtapDiagnostyki(diagnostyka, "INPUT_PLIKU_ZNALEZIONY", diagnostyka.input);

    if (inputPliku.disabled) {
      dodajEtapDiagnostyki(diagnostyka, "INPUT_PLIKU_ZABLOKOWANY");
      return zakończ({
        ok: false,
        metoda: "CSV",
        błąd: "Pole importu harmonogramu BUR jest zablokowane."
      });
    }

    if (typeof przestrzen.wygenerujDaneCsvHarmonogramu !== "function") {
      dodajEtapDiagnostyki(diagnostyka, "BRAK_GENERATORA_CSV");
      return zakończ({
        ok: false,
        metoda: "CSV",
        błąd: "Generator CSV harmonogramu nie został załadowany."
      });
    }

    try {
      const liczbaPrzed = pobierzLiczbęPozycjiWTabeli();
      const daneCsv = przestrzen.wygenerujDaneCsvHarmonogramu(pozycje || []);
      const bajtyCsv = daneCsv instanceof Uint8Array ? daneCsv : new Uint8Array(daneCsv);

      dodajEtapDiagnostyki(diagnostyka, "CSV_WYGENEROWANY", {
        liczbaBajtów: bajtyCsv.length,
        bom: Array.from(bajtyCsv.slice(0, 3))
      });

      if (bajtyCsv.length < 4
        || bajtyCsv[0] !== 0xef
        || bajtyCsv[1] !== 0xbb
        || bajtyCsv[2] !== 0xbf) {
        throw new Error("Wygenerowany CSV nie ma wymaganego kodowania UTF-8 BOM.");
      }

      const tekstKontrolny = new TextDecoder("utf-8").decode(bajtyCsv);
      const oczekiwanyNagłówek = przestrzen.NAGŁÓWKI_CSV_HARMONOGRAMU
        .map(function cytuj(wartość) {
          return '"' + String(wartość).replace(/"/g, '""') + '"';
        })
        .join(";");

      if (!tekstKontrolny.startsWith(oczekiwanyNagłówek + "\r\n")) {
        throw new Error("Nagłówek CSV jest niezgodny ze wzorcem BUR.");
      }

      const plik = new File([bajtyCsv], "harmonogram-bur.csv", {
        type: "text/csv;charset=utf-8"
      });
      const transfer = new DataTransfer();

      diagnostyka.plik = {
        nazwa: plik.name,
        typ: plik.type,
        rozmiar: plik.size,
        nagłówek: tekstKontrolny.replace(/^\uFEFF/, "").split("\r\n")[0]
      };
      dodajEtapDiagnostyki(diagnostyka, "PLIK_CSV_UTWORZONY", diagnostyka.plik);

      if (!plik.size) {
        throw new Error("Wygenerowany plik harmonogram-bur.csv jest pusty.");
      }

      transfer.items.add(plik);
      inputPliku.files = transfer.files;

      if (!inputPliku.files
        || inputPliku.files.length !== 1
        || inputPliku.files[0].name !== "harmonogram-bur.csv"
        || inputPliku.files[0].size < 1) {
        throw new Error("Pole BUR nie przyjęło przygotowanego pliku CSV.");
      }

      dodajEtapDiagnostyki(diagnostyka, "PLIK_PRZYPISANY_DO_INPUT_FILES", {
        liczbaPlików: inputPliku.files.length,
        nazwa: inputPliku.files[0].name,
        rozmiar: inputPliku.files[0].size
      });

      function zapiszEvent(event) {
        diagnostyka.eventy.push({
          typ: event.type,
          isTrusted: event.isTrusted,
          bubbles: event.bubbles,
          composed: event.composed,
          liczbaPlików: event.target && event.target.files ? event.target.files.length : null,
          poMs: Date.now() - diagnostyka.czasStartMs
        });
      }

      inputPliku.addEventListener("input", zapiszEvent, {
        capture: true,
        once: true
      });
      inputPliku.addEventListener("change", zapiszEvent, {
        capture: true,
        once: true
      });

      const eventInput = new Event("input", {
        bubbles: true,
        composed: true
      });
      const eventChange = new Event("change", {
        bubbles: true,
        composed: true
      });
      const wynikInput = inputPliku.dispatchEvent(eventInput);

      dodajEtapDiagnostyki(diagnostyka, "EVENT_INPUT_WYSŁANY", {
        dispatchEvent: wynikInput,
        isTrusted: eventInput.isTrusted
      });

      const wynikChange = inputPliku.dispatchEvent(eventChange);

      dodajEtapDiagnostyki(diagnostyka, "EVENT_CHANGE_WYSŁANY", {
        dispatchEvent: wynikChange,
        isTrusted: eventChange.isTrusted
      });

      if (pobierzLiczbęPozycjiWTabeli() === liczbaPrzed) {
        await opóźnij(350);
      }

      if (pobierzLiczbęPozycjiWTabeli() === liczbaPrzed) {
        const przyciskWykonaniaImportu = znajdźPrzyciskWykonaniaImportu(inputPliku);

        if (przyciskWykonaniaImportu) {
          dodajEtapDiagnostyki(diagnostyka, "PRZYCISK_WYKONANIA_IMPORTU_ZNALEZIONY", {
            id: przyciskWykonaniaImportu.id || "",
            tekst: String(pobierzWartośćElementu(przyciskWykonaniaImportu) || "").replace(/\s+/g, " ").trim()
          });
          przyciskWykonaniaImportu.click();
          dodajEtapDiagnostyki(diagnostyka, "PRZYCISK_WYKONANIA_IMPORTU_KLIKNIĘTY");
        } else {
          dodajEtapDiagnostyki(diagnostyka, "BRAK_OSOBNEGO_PRZYCISKU_WYKONANIA_IMPORTU");
        }
      }

      dodajEtapDiagnostyki(diagnostyka, "OCZEKIWANIE_NA_WYNIK_IMPORTU");
      const wynikOczekiwania = await poczekajNaWynikImportu(pozycje || [], liczbaPrzed, podsumowanie);
      const raport = wynikOczekiwania.raport || sprawdzHarmonogramPoWypelnieniu(pozycje || [], podsumowanie);

      dodajEtapDiagnostyki(diagnostyka, "KONIEC_OCZEKIWANIA", {
        powodzenie: wynikOczekiwania.ok,
        pozycjeWTabeli: pobierzLiczbęPozycjiWTabeli(),
        błędyWalidacji: raport.błędy || []
      });

      if (!wynikOczekiwania.ok) {
        return zakończ({
          ok: false,
          metoda: "CSV",
          błąd: "Plik CSV został przypisany do pola BUR, ale import nie dodał poprawnych wierszy w ciągu 12 sekund. "
            + (raport.błędy || []).join(" "),
          liczbaOczekiwanychPozycji: Array.isArray(pozycje) ? pozycje.length : 0,
          liczbaPozycjiWTabeli: pobierzLiczbęPozycjiWTabeli(),
          raport: raport,
          błędy: raport.błędy || [],
          różnice: raport.różnice || [],
          nazwaPliku: plik.name,
          typPliku: plik.type,
          rozmiarPliku: plik.size
        });
      }

      return zakończ({
        ok: true,
        metoda: "CSV",
        komunikat: "Zaimportowano harmonogram CSV. Sprawdź dane przed zapisaniem usługi.",
        liczbaOczekiwanychPozycji: Array.isArray(pozycje) ? pozycje.length : 0,
        liczbaPozycjiWTabeli: pobierzLiczbęPozycjiWTabeli(),
        nazwaPliku: plik.name,
        typPliku: plik.type,
        rozmiarPliku: plik.size,
        raport: raport,
        ostrzeżenia: raport.ostrzeżenia || [],
        różnice: raport.różnice || []
      });
    } catch (błąd) {
      dodajEtapDiagnostyki(diagnostyka, "WYJĄTEK_IMPORTU_CSV", {
        komunikat: błąd && błąd.message ? błąd.message : String(błąd)
      });

      return zakończ({
        ok: false,
        metoda: "CSV",
        błąd: błąd && błąd.message
          ? błąd.message
          : "Nie udało się przekazać pliku CSV do importu."
      });
    }
  }

  function znajdźPrzyciskPoTekście(wzorce) {
    const elementy = Array.from(document.querySelectorAll("button, a, input[type='button'], input[type='submit']"));

    return elementy.find(function sprawdź(element) {
      const tekst = pobierzWartośćElementu(element) || element.getAttribute("value") || element.getAttribute("aria-label") || "";

      return czyWidoczny(element) && wzorce.some(function pasuje(wzorzec) {
        return wzorzec.test(tekst);
      });
    }) || null;
  }

  function znajdźPolePoEtykiecie(wzorce) {
    const etykiety = Array.from(document.querySelectorAll("label, span, div, p"));
    const etykieta = etykiety.find(function sprawdź(element) {
      const tekst = element.textContent || "";

      return czyWidoczny(element) && wzorce.some(function pasuje(wzorzec) {
        return wzorzec.test(tekst);
      });
    });

    if (!etykieta) {
      return null;
    }

    const idPola = etykieta.getAttribute("for");

    if (idPola) {
      const polePoId = document.getElementById(idPola);

      if (polePoId) {
        return polePoId;
      }
    }

    const kontener = etykieta.closest("tr, .form-group, .row, div") || etykieta.parentElement;

    return kontener ? kontener.querySelector("input, textarea, select, [contenteditable='true']") : null;
  }

  function ustawWartośćPola(pole, wartość) {
    if (!pole) {
      return false;
    }

    if (pole.tagName === "SELECT") {
      const opcje = Array.from(pole.options || []);
      const opcja = opcje.find(function znajdźOpcję(element) {
        return new RegExp("^" + String(wartość || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i").test(element.textContent || element.value || "");
      }) || opcje.find(function znajdźPoFragmencie(element) {
        return String(element.textContent || element.value || "").toLowerCase().includes(String(wartość || "").toLowerCase());
      });

      if (opcja) {
        pole.value = opcja.value;
      }
    } else if ("value" in pole) {
      pole.value = wartość || "";
    } else {
      pole.textContent = wartość || "";
    }

    wywołajZdarzenia(pole);
    return true;
  }

  function wypełnijPolaPozycji(pozycja) {
    const pola = [
      { wzorce: [/typ\s+aktywności/i, /rodzaj\s+zajęć/i], wartość: pozycja.typ_aktywnosci },
      { wzorce: [/przedmiot/i, /temat/i], wartość: pozycja.przedmiot },
      { wzorce: [/prowadząc/i, /trener/i], wartość: pozycja.prowadzacy },
      { wzorce: [/dzień\s+świadczenia/i, /data/i, /termin/i], wartość: pozycja.dzien_swiadczenia },
      { wzorce: [/czas\s+rozpoczęcia/i, /godzina\s+od/i, /\bod\b/i], wartość: pozycja.czas_rozpoczecia },
      { wzorce: [/czas\s+zakończenia/i, /godzina\s+do/i, /\bdo\b/i], wartość: pozycja.czas_zakonczenia }
    ];
    const brakujące = [];

    pola.forEach(function wypełnij(definicja) {
      const pole = znajdźPolePoEtykiecie(definicja.wzorce);

      if (!ustawWartośćPola(pole, definicja.wartość)) {
        brakujące.push(definicja.wzorce[0].source);
      }
    });

    return brakujące;
  }

  function znajdźPrzyciskDodajPozycjęHarmonogramu() {
    const tabela = document.querySelector(selektory.tabelaHarmonogramu);
    const przyciskImportu = document.querySelector(selektory.importHarmonogramu);
    const korzenie = [];
    let kontener = tabela ? tabela.closest("#harmonogram-grid") : null;

    if (kontener) {
      korzenie.push(kontener);
    }

    kontener = przyciskImportu ? przyciskImportu.parentElement : null;

    for (let poziom = 0; kontener && poziom < 8; poziom += 1, kontener = kontener.parentElement) {
      if (!korzenie.includes(kontener)) {
        korzenie.push(kontener);
      }

      if (tabela && kontener.contains(tabela)) {
        break;
      }
    }

    for (let indeks = 0; indeks < korzenie.length; indeks += 1) {
      const kandydaci = Array.from(korzenie[indeks].querySelectorAll(
        "button, a, input[type='button'], input[type='submit']"
      ));
      const znaleziony = kandydaci.find(function sprawdźPrzycisk(element) {
        const tekst = String(
          pobierzWartośćElementu(element)
          || element.getAttribute("value")
          || element.getAttribute("aria-label")
          || ""
        ).replace(/\s+/g, " ").trim();
        const identyfikator = [
          element.id,
          element.getAttribute("name"),
          element.getAttribute("data-action")
        ].join(" ");

        return czyWidoczny(element)
          && !element.disabled
          && (
            /^dodaj\s+pozycj(?:ę|e)$/i.test(tekst)
            || (/harmonogram/i.test(identyfikator) && /dodaj/i.test(identyfikator))
          );
      });

      if (znaleziony) {
        return znaleziony;
      }
    }

    return null;
  }

  async function wypelnijHarmonogramRecznie(pozycje) {
    const pozycjeHarmonogramu = Array.isArray(pozycje) ? pozycje : [];
    const błędy = [];

    for (let indeks = 0; indeks < pozycjeHarmonogramu.length; indeks += 1) {
      const przyciskDodaj = znajdźPrzyciskDodajPozycjęHarmonogramu();

      if (!przyciskDodaj) {
        return {
          ok: false,
          błąd: "Nie znaleziono przycisku dodawania pozycji harmonogramu w aktualnym UI BUR."
        };
      }

      przyciskDodaj.click();
      await opóźnij(300);

      const brakujące = wypełnijPolaPozycji(pozycjeHarmonogramu[indeks]);

      if (brakujące.length) {
        błędy.push("Pozycja " + (indeks + 1) + ": nie znaleziono pól " + brakujące.join(", ") + ".");
      }

      const przyciskZapisz = znajdźPrzyciskPoTekście([/^zapisz$/i, /^zatwierdź$/i]);

      if (przyciskZapisz) {
        przyciskZapisz.click();
        await opóźnij(450);
      }
    }

    const raport = sprawdzHarmonogramPoWypelnieniu(pozycjeHarmonogramu);

    if (błędy.length || !raport.ok) {
      return {
        ok: false,
        błąd: błędy.concat(raport.błędy).join(" ")
      };
    }

    return {
      ok: true,
      metoda: "fallback ręczny",
      komunikat: "Wypełniono harmonogram ręcznie. Sprawdź dane przed zapisaniem usługi.",
      liczbaOczekiwanychPozycji: pozycjeHarmonogramu.length,
      liczbaPozycjiWTabeli: pobierzLiczbęPozycjiWTabeli(),
      raport: raport
    };
  }

  function sprawdzHarmonogramPoWypelnieniu(oczekiwanePozycje, oczekiwanePodsumowanie) {
    const oczekiwane = Array.isArray(oczekiwanePozycje) ? oczekiwanePozycje : [];
    const wiersze = odczytajWierszeHarmonogramu();
    return przestrzen.porównajHarmonogramPoImporcie(
      oczekiwane,
      wiersze,
      oczekiwanePodsumowanie || przestrzen.obliczPodsumowanieHarmonogramu(oczekiwane),
      odczytajPodsumowanieHarmonogramuBur()
    );
  }

  async function importujCsvBezFallbacku(pozycje, podsumowanie) {
    const tabela = document.querySelector(selektory.tabelaHarmonogramu);
    const obecneWiersze = odczytajWierszeHarmonogramu();
    const istniejącePozycje = przestrzen.czyTabelaHarmonogramuMaPozycje(obecneWiersze);

    if (!tabela) {
      return {
        ok: false,
        metoda: "CSV",
        błąd: "Nie znaleziono tabeli harmonogramu BUR.",
        liczbaOczekiwanychPozycji: Array.isArray(pozycje) ? pozycje.length : 0
      };
    }

    if (istniejącePozycje) {
      const raportRóżnic = przestrzen.porównajHarmonogramPoImporcie(pozycje || [], obecneWiersze, podsumowanie || {}, odczytajPodsumowanieHarmonogramuBur());
      return {
        ok: false,
        metoda: "CSV",
        istniejącePozycje: true,
        obecneWiersze: obecneWiersze,
        oczekiwanePozycje: pozycje || [],
        liczbaOczekiwanychPozycji: Array.isArray(pozycje) ? pozycje.length : 0,
        liczbaPozycjiWTabeli: obecneWiersze.length,
        różnice: raportRóżnic.różnice,
        komunikat: "W BUR istnieje już harmonogram. Sprawdź różnice i potwierdź usunięcie obecnych pozycji przed ponownym wprowadzeniem."
      };
    }

    const wynikImportu = await importujHarmonogramPrzezCsv(pozycje, podsumowanie);

    if (wynikImportu.ok) {
      return wynikImportu;
    }

    return {
      ok: false,
      metoda: "CSV",
      błąd: wynikImportu.błąd || "BUR nie potwierdził importu harmonogramu CSV.",
      częściowyImport: pobierzLiczbęPozycjiWTabeli() > 0,
      fallbackDostępny: pobierzLiczbęPozycjiWTabeli() === 0,
      liczbaOczekiwanychPozycji: Array.isArray(pozycje) ? pozycje.length : 0,
      liczbaPozycjiWTabeli: pobierzLiczbęPozycjiWTabeli(),
      błędy: wynikImportu.raport && wynikImportu.raport.błędy || [],
      różnice: wynikImportu.raport && wynikImportu.raport.różnice || [],
      nazwaPliku: wynikImportu.nazwaPliku || "harmonogram-bur.csv",
      typPliku: wynikImportu.typPliku || "text/csv;charset=utf-8",
      rozmiarPliku: wynikImportu.rozmiarPliku || 0,
      diagnostyka: wynikImportu.diagnostyka || null
    };
  }

  function znajdźJednoznacznyPrzyciskUsuwania(wiersz) {
    const przyciski = Array.from(wiersz.querySelectorAll("button, input[type='button'], input[type='submit'], a"))
      .filter(function widoczny(element) { return czyWidoczny(element) && !element.disabled; })
      .filter(function usuń(element) {
        const tekst = [pobierzWartośćElementu(element), element.getAttribute("aria-label"), element.getAttribute("title")]
          .join(" ").replace(/\s+/g, " ").trim();
        return /\busuń\b|\bdelete\b|\bremove\b/i.test(tekst);
      });
    return przyciski.length === 1 ? przyciski[0] : null;
  }

  async function usuńIstniejącyHarmonogram() {
    if (!document.querySelector(selektory.tabelaHarmonogramu)) {
      return { ok: false, usunięto: 0, pozostało: 0, błąd: "Nie znaleziono tabeli harmonogramu BUR." };
    }
    let usunięto = 0;
    while (true) {
      const wiersze = odczytajWierszeHarmonogramu();
      if (!wiersze.length) {
        return { ok: true, usunięto: usunięto, pozostało: 0, komunikat: "Usunięto wszystkie rzeczywiste pozycje harmonogramu." };
      }
      const wiersz = wiersze[wiersze.length - 1];
      const przycisk = znajdźJednoznacznyPrzyciskUsuwania(wiersz.element);
      if (!przycisk) {
        return { ok: false, usunięto: usunięto, pozostało: wiersze.length, błąd: "Nie znaleziono jednoznacznego przycisku usuwania w pozycji " + wiersz.numer + ". Nowy CSV nie został zaimportowany." };
      }
      const liczbaPrzed = wiersze.length;
      przycisk.click();
      let zmniejszono = false;
      for (let próba = 0; próba < 20; próba += 1) {
        await opóźnij(100);
        if (pobierzLiczbęPozycjiWTabeli() < liczbaPrzed) { zmniejszono = true; break; }
      }
      if (!zmniejszono) {
        return { ok: false, usunięto: usunięto, pozostało: pobierzLiczbęPozycjiWTabeli(), błąd: "BUR nie usunął pozycji " + wiersz.numer + ". Nowy CSV nie został zaimportowany." };
      }
      usunięto += 1;
    }
  }

  async function zastąpHarmonogram(pozycje, podsumowanie) {
    const wynikUsuwania = await usuńIstniejącyHarmonogram();
    if (!wynikUsuwania.ok || pobierzLiczbęPozycjiWTabeli() !== 0) {
      return Object.assign({}, wynikUsuwania, { ok: false, nowyCsvZaimportowany: false, komunikat: wynikUsuwania.błąd || "Tabela harmonogramu nie jest pusta." });
    }
    const wynikImportu = await importujCsvBezFallbacku(pozycje, podsumowanie);
    return Object.assign({}, wynikImportu, { usunięto: wynikUsuwania.usunięto, nowyCsvZaimportowany: Boolean(wynikImportu.ok) });
  }

  async function wprowadźHarmonogramDoBur(pozycje, podsumowanie) {
    const pozycjeHarmonogramu = Array.isArray(pozycje) ? pozycje : [];

    if (!pozycjeHarmonogramu.length) {
      return {
        ok: false,
        błąd: "Brak przygotowanego harmonogramu CSV."
      };
    }

    return importujCsvBezFallbacku(pozycjeHarmonogramu, podsumowanie);
  }

  async function wypełnijPrzygotowanyHarmonogramRęcznie(pozycje) {
    const tabela = document.querySelector(selektory.tabelaHarmonogramu);
    const obecneWiersze = odczytajWierszeHarmonogramu();
    const istniejącePozycje = przestrzen.czyTabelaHarmonogramuMaPozycje(obecneWiersze);

    if (!tabela) {
      return {
        ok: false,
        błąd: "Nie znaleziono tabeli harmonogramu BUR."
      };
    }

    if (istniejącePozycje) {
      return {
        ok: false,
        istniejącePozycje: true,
        obecneWiersze: obecneWiersze,
        oczekiwanePozycje: pozycje || [],
        liczbaOczekiwanychPozycji: Array.isArray(pozycje) ? pozycje.length : 0,
        liczbaPozycjiWTabeli: obecneWiersze.length,
        komunikat: "W BUR istnieje już harmonogram. Sprawdź różnice i potwierdź usunięcie obecnych pozycji przed ponownym wprowadzeniem."
      };
    }

    return wypelnijHarmonogramRecznie(pozycje || []);
  }

  function znajdźPoEtykiecieTytułu() {
    const elementy = Array.from(document.querySelectorAll("label, span, div, p, dt, th"));
    const etykieta = elementy.find(function sprawdźEtykietę(element) {
      return czyWidoczny(element) && /tytuł\s+usługi/i.test(element.textContent || "");
    });

    if (!etykieta) {
      return "";
    }

    const kontener = etykieta.closest("tr, .form-group, .row, div") || etykieta.parentElement;
    const pole = kontener ? kontener.querySelector("textarea, input, [contenteditable='true']") : null;

    return pobierzWartośćElementu(pole);
  }

  function pobierzTytułZBur() {
    const kandydaci = [
      document.querySelector("#informacjepodstawowesekcja-tytuluslugi"),
      document.querySelector("textarea[name*='tytul' i], input[name*='tytul' i]"),
      document.querySelector("textarea[name*='tytuł' i], input[name*='tytuł' i]"),
      document.querySelector("textarea[id*='tytul' i], input[id*='tytul' i]"),
      document.querySelector("textarea[id*='tytuł' i], input[id*='tytuł' i]"),
      document.querySelector("h1, h2, h3, .active")
    ];

    let tytułOryginalny = "";

    for (let indeks = 0; indeks < kandydaci.length; indeks += 1) {
      const kandydat = kandydaci[indeks];
      const wartość = przestrzen.oczyśćLinię ? przestrzen.oczyśćLinię(pobierzWartośćElementu(kandydat)) : String(pobierzWartośćElementu(kandydat) || "").trim();

      if (wartość && czyWidoczny(kandydat)) {
        tytułOryginalny = wartość;
        break;
      }
    }

    if (!tytułOryginalny) {
      tytułOryginalny = przestrzen.oczyśćLinię ? przestrzen.oczyśćLinię(znajdźPoEtykiecieTytułu()) : znajdźPoEtykiecieTytułu();
    }

    if (!tytułOryginalny) {
      return {
        ok: false,
        błąd: "Nie znaleziono tytułu w BUR"
      };
    }

    const normalizujTytułBur = przestrzen.normalizujTytułBur || przestrzen.normalizujTytulBur || function bezZmian(wartość) { return wartość; };
    const tytułPoNormalizacji = normalizujTytułBur(tytułOryginalny);
    const frazaWyszukiwania = przestrzen.tytułPrzedPierwsząInterpunkcją
      ? przestrzen.tytułPrzedPierwsząInterpunkcją(tytułPoNormalizacji)
      : tytułPoNormalizacji;

    return {
      ok: true,
      tytułOryginalny: tytułOryginalny,
      frazaWyszukiwania: frazaWyszukiwania
    };
  }

  function pobierzWartośćTerminuBur(dokumentBur, selektory) {
    const element = przestrzen.znajdźPolePoSelektorach(dokumentBur, selektory);
    if (!element) {
      return "";
    }
    const kontrolka = element.matches("input, select, textarea, [id^='select2-'][id$='-container']")
      ? element
      : element.querySelector("input, select, textarea, [id^='select2-'][id$='-container']");
    return przestrzen.pobierzWartośćPola(kontrolka || element);
  }

  function pobierzTytułAktualnejUsługiBur(dokumentBur) {
    const selektoryTytułu = [
      "#informacjepodstawowesekcja-tytuluslugi",
      "input[name*='tytuluslugi' i]",
      "textarea[name*='tytuluslugi' i]"
    ];
    const poleTytułu = selektoryTytułu.map(function znajdź(selektor) {
      return dokumentBur.querySelector(selektor);
    }).find(Boolean);

    if (poleTytułu) {
      return String(przestrzen.pobierzWartośćPola(poleTytułu) || "").replace(/\s+/g, " ").trim();
    }

    const wynikPola = przestrzen.znajdźCelFormularzaBur(dokumentBur, "tytul");
    const wartość = wynikPola.ok ? przestrzen.pobierzWartośćPola(wynikPola.element) : "";
    return String(wartość || "").replace(/\s+/g, " ").trim();
  }

  function pobierzMiejscowośćAktualnejUsługiBur(dokumentBur, tryb) {
    if (tryb === "online") {
      return "";
    }

    let pole = przestrzen.znajdźPolePoSelektorach(dokumentBur, [
      "#select2-lokalizacjauslugisekcja-miasto-container",
      "#lokalizacjauslugisekcja-miasto",
      "#select2-lokalizacjauslugisekcja-miejscowosc-container",
      "#lokalizacjauslugisekcja-miejscowosc",
      "[name*='lokalizacjauslugisekcja'][name*='miasto' i]",
      "[name*='lokalizacjauslugisekcja'][name*='miejscowosc' i]"
    ]);

    if (!pole) {
      const polaPoEtykiecie = Array.from(dokumentBur.querySelectorAll("label")).filter(function znajdźEtykietę(etykieta) {
        return /^miejscowość\s*\*?$/i.test(String(etykieta.textContent || "").trim());
      }).map(function pobierzPowiązanePole(etykieta) {
        return etykieta.htmlFor
          ? dokumentBur.getElementById(etykieta.htmlFor)
          : etykieta.querySelector("input, select, textarea");
      }).filter(Boolean);

      pole = polaPoEtykiecie.length === 1 ? polaPoEtykiecie[0] : null;
    }

    if (!pole) {
      pole = przestrzen.znajdźPoleBur(dokumentBur, {
        sekcja: "Lokalizacja usługi",
        etykieta: "Miejscowość"
      });
    }

    return pole ? przestrzen.pobierzWartośćPola(pole) : "";
  }

  function odczytajAktualnyTerminBur(dokumentBur) {
    const bieżącyDokument = dokumentBur || document;
    const tytuł = pobierzTytułAktualnejUsługiBur(bieżącyDokument);
    const dataRozpoczęcia = pobierzWartośćTerminuBur(bieżącyDokument, [
      "#informacjepodstawowesekcja-datarozpoczeciauslugi"
    ]);
    const dataZakończenia = pobierzWartośćTerminuBur(bieżącyDokument, [
      "#informacjepodstawowesekcja-datazakonczeniauslugi"
    ]);
    const trybTekst = pobierzWartośćTerminuBur(bieżącyDokument, [
      "#select2-formularzwstepnysekcja-formaswiadczenia-container",
      "#formularzwstepnysekcja-formaswiadczenia"
    ]);
    const tryb = /online/i.test(trybTekst) ? "online" : (/stacjon/i.test(trybTekst) ? "stacjonarna" : "");
    const lokalizacja = pobierzMiejscowośćAktualnejUsługiBur(bieżącyDokument, tryb);

    return {
      tytuł: tytuł,
      dataRozpoczęcia: przestrzen.normalizujDatęTerminu(dataRozpoczęcia),
      dataZakończenia: przestrzen.normalizujDatęTerminu(dataZakończenia),
      tryb: tryb,
      lokalizacja: lokalizacja,
      url: bieżącyDokument === document ? location.href : ""
    };
  }

  let zegarPowiadomieniaOTerminieBur = null;

  function czyZmienionoPoleTerminuBur(element) {
    if (!element || !element.matches) {
      return false;
    }

    const czyPoleTerminu = element.matches([
      "#informacjepodstawowesekcja-tytuluslugi",
      "input[name*='tytuluslugi' i]",
      "textarea[name*='tytuluslugi' i]",
      "#informacjepodstawowesekcja-datarozpoczeciauslugi",
      "#informacjepodstawowesekcja-datarozpoczeciauslugi input",
      "#informacjepodstawowesekcja-datazakonczeniauslugi",
      "#informacjepodstawowesekcja-datazakonczeniauslugi input",
      "#formularzwstepnysekcja-formaswiadczenia",
      "#select2-formularzwstepnysekcja-formaswiadczenia-container",
      "#lokalizacjauslugisekcja-miasto",
      "#select2-lokalizacjauslugisekcja-miasto-container",
      "#lokalizacjauslugisekcja-miejscowosc",
      "#select2-lokalizacjauslugisekcja-miejscowosc-container",
      "[name*='lokalizacjauslugisekcja'][name*='miasto' i]",
      "[name*='lokalizacjauslugisekcja'][name*='miejscowosc' i]"
    ].join(","));
    if (czyPoleTerminu) {
      return true;
    }

    const etykiety = element.labels ? Array.from(element.labels) : [];
    const czyPoleMiejscowości = etykiety.some(function sprawdźEtykietę(etykieta) {
      return /miejscowość/i.test(etykieta.textContent || "");
    });
    const sekcja = element.closest("section, fieldset, .card, .panel");

    return czyPoleMiejscowości && (!sekcja || /lokalizacja usługi/i.test(sekcja.textContent || ""));
  }

  function zaplanujPowiadomienieOTerminieBur(zdarzenie) {
    if (!czyZmienionoPoleTerminuBur(zdarzenie && zdarzenie.target)) {
      return;
    }

    if (zegarPowiadomieniaOTerminieBur) {
      globalny.clearTimeout(zegarPowiadomieniaOTerminieBur);
    }

    zegarPowiadomieniaOTerminieBur = globalny.setTimeout(function powiadomPanel() {
      zegarPowiadomieniaOTerminieBur = null;
      if (chrome.runtime && typeof chrome.runtime.sendMessage === "function") {
        chrome.runtime.sendMessage({
          typ: komunikaty.ZMIENIONO_AKTUALNY_TERMIN_BUR,
          wynik: odczytajAktualnyTerminBur()
        }, function zakończPowiadomienie() {
          void chrome.runtime.lastError;
        });
      }
    }, 40);
  }

  function sprawdźTerminHarmonogramuPrzedWprowadzeniem(wiadomosc) {
    const kontekstTerminu = wiadomosc && (wiadomosc.kontekstTerminu || wiadomosc.terminHarmonogramu);
    if (!kontekstTerminu) {
      return { ok: false, błąd: "Brak danych terminu, dla którego przygotowano harmonogram." };
    }

    const terminBur = odczytajAktualnyTerminBur();
    const zgodność = typeof przestrzen.sprawdźZgodnośćTerminuHarmonogramuZBur === "function"
      ? przestrzen.sprawdźZgodnośćTerminuHarmonogramuZBur(kontekstTerminu, terminBur)
      : przestrzen.sprawdźZgodnośćPrzygotowanegoHarmonogramu(kontekstTerminu, terminBur);

    if (zgodność.ok) {
      return { ok: true };
    }

    const zakresHarmonogramu = przestrzen.formatujZakresDatPrezentacyjny(
      zgodność.datyHarmonogramu && zgodność.datyHarmonogramu.dataRozpoczęcia,
      zgodność.datyHarmonogramu && zgodność.datyHarmonogramu.dataZakończenia
    ) || "brak danych";
    const zakresBur = przestrzen.formatujZakresDatPrezentacyjny(
      zgodność.datyBur && zgodność.datyBur.dataRozpoczęcia,
      zgodność.datyBur && zgodność.datyBur.dataZakończenia
    ) || "brak danych";
    const przygotowanySzczegóły = [
      zakresHarmonogramu,
      kontekstTerminu.tryb === "online" ? "Online" : kontekstTerminu.lokalizacja,
      kontekstTerminu.tryb && kontekstTerminu.tryb !== "online" ? "stacjonarna" : ""
    ].filter(Boolean).join(" · ");
    const edytowanySzczegóły = [
      zakresBur,
      terminBur && terminBur.lokalizacja,
      terminBur && terminBur.tryb
    ].filter(Boolean).join(" · ");

    return {
      ok: false,
      niezgodnyTermin: true,
      zgodność: zgodność,
      błąd: "NIE WPROWADZONO HARMONOGRAMU\n\nPrzygotowany:\n"
        + przygotowanySzczegóły
        + "\n\nEdytowany BUR:\n"
        + edytowanySzczegóły
        + "\n\nOtwórz właściwy termin BUR albo wybierz inny harmonogram."
    };
  }

  function odczytajStorageWalidacjiBur() {
    return storageApi.pobierzLocal([
      kluczeStorage.OSTATNIE_SZKOLENIE_SEMPER,
      kluczeStorage.WYBRANY_TERMIN_SEMPER_INDEX
    ]);
  }

  function wybierzTerminSemper(szkolenieSemper, wybranyTerminSemperIndex) {
    const terminy = Array.isArray(szkolenieSemper.terminy) ? szkolenieSemper.terminy : [];
    const czyWybranoIndeks = wybranyTerminSemperIndex !== null && wybranyTerminSemperIndex !== undefined && wybranyTerminSemperIndex !== "";
    const indeks = czyWybranoIndeks ? Number(wybranyTerminSemperIndex) : NaN;

    if (terminy.length === 1) {
      return {
        ok: true,
        termin: terminy[0],
        indeks: 0
      };
    }

    if (terminy.length > 1 && (!czyWybranoIndeks || !Number.isInteger(indeks) || indeks < 0 || indeks >= terminy.length)) {
      return {
        ok: false,
        typ: komunikaty.BRAK_WYBRANEGO_TERMINU_SEMPER,
        komunikat: "Wybierz termin SEMPER do walidacji BUR."
      };
    }

    return {
      ok: true,
      termin: terminy[indeks] || {},
      indeks: Number.isInteger(indeks) ? indeks : 0
    };
  }

  function wyczyśćWynikDlaPanelu(wynik) {
    return {
      statusOgólny: wynik.statusOgólny,
      pozycje: (wynik.pozycje || []).map(function usuńElement(pozycja) {
        return {
          sekcja: pozycja.sekcja,
          pole: pozycja.pole,
          celFormularza: pozycja.celFormularza,
          status: pozycja.status,
          komunikat: pozycja.komunikat,
          oczekiwanaWartość: pozycja.oczekiwanaWartość,
          aktualnaWartość: pozycja.aktualnaWartość,
          opisPola: pozycja.opisPola,
          selektorPomocniczy: pozycja.selektorPomocniczy,
          diagnostyka: pozycja.diagnostyka || null
        };
      })
    };
  }

  function znajdźElementDoPodświetlenia(element) {
    if (!element) {
      return null;
    }

    if (element.matches && element.matches(".toggle-switch, [role='switch'], input[type='checkbox'], input[type='radio']")) {
      let kontenerPrzełącznika = element.parentElement;
      while (kontenerPrzełącznika && kontenerPrzełącznika !== document.body) {
        const tekst = kontenerPrzełącznika.textContent || "";
        const prostokąt = kontenerPrzełącznika.getBoundingClientRect();
        if ((/pytanie\s+[123]/i.test(tekst) || /cel edukacyjny/i.test(tekst)) && prostokąt.height <= 120) {
          return kontenerPrzełącznika;
        }
        kontenerPrzełącznika = kontenerPrzełącznika.parentElement;
      }
      return element.closest(".toggle-switch") || element;
    }

    if (/(?:pytanie\s+[123]\.|cel edukacyjny|usługa zamknięta)/i.test(element.textContent || "") && element.querySelector && element.querySelector(
      ".toggle-switch, [role='switch'], input[type='checkbox'], input[type='radio'], [aria-checked]"
    )) {
      return element;
    }

    if (element.matches && element.matches(".ql-editor")) {
      return element.closest(".ql-container") || element;
    }

    if (element.matches && element.matches("[id^='select2-'][id$='-container'], .select2-selection, .select2-selection__rendered")) {
      return element.closest(".select2-container") || element;
    }

    if (element.matches && element.matches("input, textarea, select")) {
      return przestrzen.znajdźKontenerPola ? przestrzen.znajdźKontenerPola(element) : element;
    }

    return przestrzen.znajdźKontenerPola ? przestrzen.znajdźKontenerPola(element) : element;
  }

  function wyczyśćPodświetleniaBur(dokument) {
    dokument.querySelectorAll(".bur-asystent-pole-poprawne, .bur-asystent-pole-ostrzeżenie, .bur-asystent-pole-błąd").forEach(function usuńKlasy(element) {
      element.classList.remove("bur-asystent-pole-poprawne", "bur-asystent-pole-ostrzeżenie", "bur-asystent-pole-błąd");
    });
  }

  function podświetlPole(element, status) {
    const cel = znajdźElementDoPodświetlenia(element);

    if (!cel) {
      return;
    }

    cel.classList.remove("bur-asystent-pole-poprawne", "bur-asystent-pole-ostrzeżenie", "bur-asystent-pole-błąd");

    if (status === "poprawne") {
      cel.classList.add("bur-asystent-pole-poprawne");
    } else if (status === "ostrzeżenie") {
      cel.classList.add("bur-asystent-pole-ostrzeżenie");
    } else if (status === "błąd") {
      cel.classList.add("bur-asystent-pole-błąd");
    }
  }

  function zastosujWynikWalidacjiNaStronie(dokument, wynik) {
    wyczyśćPodświetleniaBur(dokument);

    (wynik.pozycje || []).forEach(function podświetlPozycję(pozycja) {
      podświetlPole(pozycja.element, pozycja.status);
    });
  }

  function znajdźElementDoNawigacji(element, typKontrolki) {
    if (!element) {
      return null;
    }
    if (typKontrolki === "select2") {
      return element.closest(".select2-container") || element.querySelector && element.querySelector(".select2-container") || element;
    }
    if (typKontrolki === "edytorTekstowy") {
      return element.closest(".ql-container") || element;
    }
    return element;
  }

  function podświetlCelNawigacji(element) {
    element.classList.remove("bur-asystent-cel-nawigacji");
    void element.offsetWidth;
    element.classList.add("bur-asystent-cel-nawigacji");
    setTimeout(function usuńPodświetlenie() {
      element.classList.remove("bur-asystent-cel-nawigacji");
    }, 5000);
  }

  function przejdźDoPolaBur(cel) {
    const znalezione = przestrzen.znajdźCelFormularzaBur(document, cel);
    if (!znalezione.ok) {
      return znalezione;
    }
    const element = znajdźElementDoNawigacji(znalezione.element, znalezione.cel.typKontrolki);
    element.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    if (typeof element.focus === "function" && !element.matches("table, div")) {
      element.focus({ preventScroll: true });
    }
    podświetlCelNawigacji(element);
    return { ok: true, cel: cel };
  }

  function obsłużWalidacjęFormularzaBur(odpowiedz) {
    odczytajStorageWalidacjiBur()
      .then(function uruchomWalidację(dane) {
        const szkolenieSemper = dane.ostatnieSzkolenieSemper;

        if (!szkolenieSemper) {
          odpowiedz({
            typ: komunikaty.BRAK_DANYCH_SEMPER,
            komunikat: "Najpierw pobierz dane szkolenia ze strony aktywnego dostawcy albo użyj funkcji »Uzupełnij z linku«."
          });
          return;
        }

        const wybórTerminu = wybierzTerminSemper(szkolenieSemper, dane.wybranyTerminSemperIndex);

        if (!wybórTerminu.ok) {
          odpowiedz({
            typ: wybórTerminu.typ,
            komunikat: wybórTerminu.komunikat
          });
          return;
        }

        const wynik = przestrzen.walidujFormularzBur(document, {
          szkolenieSemper: szkolenieSemper,
          wybranyTermin: wybórTerminu.termin,
          profilId: szkolenieSemper.profilId || "semper",
          wykryteKontoBur: wykryjKontoBur()
        });

        zastosujWynikWalidacjiNaStronie(document, wynik);

        odpowiedz({
          typ: komunikaty.ODPOWIEDŹ_WALIDACJA_BUR,
          wynik: wyczyśćWynikDlaPanelu(wynik),
          wybranyTerminSemperIndex: wybórTerminu.indeks
        });
      })
      .catch(function zwróćBłąd(błąd) {
        odpowiedz({
          typ: komunikaty.ODPOWIEDŹ_WALIDACJA_BUR,
          wynik: {
            statusOgólny: "błędy",
            pozycje: [{
              sekcja: "Walidacja BUR",
              pole: "Storage",
              status: "błąd",
              komunikat: błąd && błąd.message ? błąd.message : "Nie udało się uruchomić walidacji.",
              oczekiwanaWartość: "",
              aktualnaWartość: "",
              opisPola: "Storage",
              selektorPomocniczy: ""
            }]
          }
        });
      });
  }

  function czyListaUsługBur(adres) {
    try {
      return new URL(String(adres || ""), location.origin).pathname.startsWith("/usluga/usluga/lista");
    } catch (błąd) {
      return false;
    }
  }

  function wykonajAutomatycznąWalidacjęBur() {
    if (czyListaUsługBur(location.href)) { return; }
    if (automatycznaWalidacjaBurWToku) {
      ponówAutomatycznąWalidacjęBur = true;
      return;
    }

    automatycznaWalidacjaBurWToku = true;
    odczytajStorageWalidacjiBur()
      .then(function walidujJeśliGotowe(dane) {
        const szkolenie = dane.ostatnieSzkolenieSemper;
        if (!szkolenie) { return; }
        const wybórTerminu = wybierzTerminSemper(szkolenie, dane.wybranyTerminSemperIndex);
        if (!wybórTerminu.ok) { return; }
        const wynik = przestrzen.walidujFormularzBur(document, {
          szkolenieSemper: szkolenie,
          wybranyTermin: wybórTerminu.termin,
          profilId: szkolenie.profilId || "semper",
          wykryteKontoBur: wykryjKontoBur()
        });
        zastosujWynikWalidacjiNaStronie(document, wynik);
      })
      .catch(function pomińBrakGotowegoKontekstu() {})
      .finally(function zakończAutomatycznąWalidację() {
        automatycznaWalidacjaBurWToku = false;
        if (ponówAutomatycznąWalidacjęBur) {
          ponówAutomatycznąWalidacjęBur = false;
          zaplanujAutomatycznąWalidacjęBur();
        }
      });
  }

  function zaplanujAutomatycznąWalidacjęBur() {
    if (czyListaUsługBur(location.href)) { return; }
    if (timerAutomatycznejWalidacjiBur) { globalny.clearTimeout(timerAutomatycznejWalidacjiBur); }
    timerAutomatycznejWalidacjiBur = globalny.setTimeout(function uruchom() {
      timerAutomatycznejWalidacjiBur = null;
      wykonajAutomatycznąWalidacjęBur();
    }, 60);
  }

  function zaplanujWalidacjęPoKliknięciu(zdarzenie) {
    const element = zdarzenie && zdarzenie.target && zdarzenie.target.closest
      ? zdarzenie.target.closest("button, [role='button'], input[type='radio'], input[type='checkbox'], .select2-selection")
      : null;
    if (element) { zaplanujAutomatycznąWalidacjęBur(); }
  }

  function znajdźPrzełącznikiKompetencjiDoKorekty(dokument) {
    const kontenerKompetencji = dokument.querySelector(
      "#qualificationsZrk .field-glownyceluslugisekcja-czyuslugaprowadzidonabyciakompetencji"
    );
    const przełącznikKompetencji = kontenerKompetencji
      ? kontenerKompetencji.querySelector("input[type='checkbox'], [role='switch'], [aria-checked]") || kontenerKompetencji
      : dokument.querySelector(
        "#qualificationsZrk input[type='checkbox'][name*='czyUslugaProwadziDoNabyciaKompetencji' i], "
        + "#qualificationsZrk input[type='checkbox'][id*='czyuslugaprowadzidonabyciakompetencji' i]"
      );
    const przełączniki = [{ nazwa: "nabycie kompetencji", element: przełącznikKompetencji }];

    [1, 2, 3].forEach(function dodajPytanie(numerPytania) {
      const wynik = przestrzen.znajdźPrzełącznikPytaniaKompetencji
        ? przestrzen.znajdźPrzełącznikPytaniaKompetencji(dokument, numerPytania)
        : null;
      przełączniki.push({
        nazwa: "warunek uznania kompetencji — pytanie " + numerPytania,
        element: wynik && (wynik.checkbox || wynik.element)
      });
    });

    return przełączniki;
  }

  function pokażKomunikatKorektyKompetencji(nazwyPól, liczbaUsuniętychKlauzul, liczbaPrzełącznikówTak) {
    let komunikat = document.getElementById("bur-asystent-komunikat-korekty-kompetencji");
    if (!komunikat) {
      komunikat = document.createElement("div");
      komunikat.id = "bur-asystent-komunikat-korekty-kompetencji";
      komunikat.className = "bur-asystent-komunikat-korekty-kompetencji";
      komunikat.setAttribute("role", "status");
      komunikat.setAttribute("aria-live", "polite");
      document.body.appendChild(komunikat);
    }
    komunikat.textContent = liczbaUsuniętychKlauzul
      ? "BUR Asystent automatycznie usunął " + liczbaUsuniętychKlauzul + " "
        + (liczbaUsuniętychKlauzul === 1 ? "informację" : "informacje")
        + " o indywidualnej karcie rabatowej. Suwaki kompetencji ustawione na TAK: "
        + liczbaPrzełącznikówTak + "/4."
      : "BUR Asystent automatycznie ustawił na TAK: " + nazwyPól.join(", ") + ".";
    komunikat.classList.add("bur-asystent-komunikat-widoczny");
    globalny.clearTimeout(timerKomunikatuKorektyKompetencji);
    timerKomunikatuKorektyKompetencji = globalny.setTimeout(function ukryjKomunikat() {
      komunikat.classList.remove("bur-asystent-komunikat-widoczny");
    }, 6000);
  }

  function skorygujPrzełącznikiKompetencji(dokument, czyPokazaćKomunikat) {
    if (czyListaUsługBur(location.href)) { return []; }
    const skorygowanePola = [];
    znajdźPrzełącznikiKompetencjiDoKorekty(dokument).forEach(function skoryguj(pole) {
      if (!pole.element || przestrzen.pobierzStanPrzełącznika(pole.element) !== "NIE") { return; }
      if (przestrzen.ustawPrzełącznikTakNie(pole.element, "TAK")) {
        skorygowanePola.push(pole.nazwa);
      }
    });
    if (czyPokazaćKomunikat !== false && skorygowanePola.length) {
      pokażKomunikatKorektyKompetencji(skorygowanePola);
    }
    return skorygowanePola;
  }

  function normalizujTreśćKlauzuliRabatowej(tekst) {
    return String(tekst || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s*%\s*/g, "%")
      .replace(/\s+/g, " ")
      .trim();
  }

  function czyKlauzulaKartyRabatowej(tekst) {
    const treść = normalizujTreśćKlauzuliRabatowej(tekst);
    return /kart\S* rabatow\S*/.test(treść)
      && /10%znizk\S*/.test(treść)
      && /kolejn\S* szkoleni\S*/.test(treść);
  }

  function usuńKlauzuleZTekstu(tekst) {
    let liczbaUsuniętych = 0;
    const części = String(tekst || "").split(/(\r?\n+)/);
    const oczyszczone = części.map(function oczyśćCzęść(część) {
      if (/^\r?\n+$/.test(część)) { return część; }
      const zdania = część.split(/(?<=[.!?])\s+/).filter(function zachowajZdanie(zdanie) {
        if (!czyKlauzulaKartyRabatowej(zdanie)) { return true; }
        liczbaUsuniętych += 1;
        return false;
      });
      return zdania.join(" ");
    }).join("").replace(/^[\t ]+|[\t ]+$/gm, "").replace(/\n{3,}/g, "\n\n");

    return { tekst: oczyszczone.trim(), liczbaUsuniętych: liczbaUsuniętych };
  }

  function powiadomOZmianieTreści(element) {
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function usuńKlauzuleKartRabatowych(dokument) {
    let liczbaUsuniętych = 0;
    const pola = Array.from(dokument.querySelectorAll(".ql-editor, textarea, [contenteditable='true']"));

    pola.forEach(function oczyśćPole(pole) {
      if (pole.matches("textarea")) {
        const wynikPola = usuńKlauzuleZTekstu(pole.value);
        if (!wynikPola.liczbaUsuniętych) { return; }
        pole.value = wynikPola.tekst;
        liczbaUsuniętych += wynikPola.liczbaUsuniętych;
        powiadomOZmianieTreści(pole);
        return;
      }

      const bloki = Array.from(pole.querySelectorAll("p, li")).filter(function wybierzNajmniejszyBlok(blok) {
        return !blok.querySelector("p, li") && blok.closest(".ql-editor, [contenteditable='true']") === pole;
      });
      const elementyDoOczyszczenia = bloki.length ? bloki : [pole];
      let czyZmienionoPole = false;

      elementyDoOczyszczenia.forEach(function oczyśćBlok(blok) {
        const wynikBloku = usuńKlauzuleZTekstu(blok.textContent || "");
        if (!wynikBloku.liczbaUsuniętych) { return; }
        liczbaUsuniętych += wynikBloku.liczbaUsuniętych;
        czyZmienionoPole = true;
        if (wynikBloku.tekst) {
          blok.textContent = wynikBloku.tekst;
        } else if (blok !== pole) {
          blok.remove();
        } else {
          blok.textContent = "";
        }
      });

      if (czyZmienionoPole) {
        if (pole.classList.contains("ql-editor") && !pole.childNodes.length) {
          const akapit = dokument.createElement("p");
          akapit.appendChild(dokument.createElement("br"));
          pole.appendChild(akapit);
        }
        powiadomOZmianieTreści(pole);
      }
    });

    return liczbaUsuniętych;
  }

  function zaplanujAutomatycznąKorektęKompetencji() {
    if (czyListaUsługBur(location.href)) { return; }
    globalny.clearTimeout(timerAutomatycznejKorektyKompetencji);
    timerAutomatycznejKorektyKompetencji = globalny.setTimeout(function wykonajKorektę() {
      timerAutomatycznejKorektyKompetencji = null;
      const liczbaUsuniętychKlauzul = usuńKlauzuleKartRabatowych(document);
      const skorygowanePola = skorygujPrzełącznikiKompetencji(document, false);
      if (liczbaUsuniętychKlauzul) {
        const liczbaPrzełącznikówTak = znajdźPrzełącznikiKompetencjiDoKorekty(document).filter(function ustawionyNaTak(pole) {
          return pole.element && przestrzen.pobierzStanPrzełącznika(pole.element) === "TAK";
        }).length;
        pokażKomunikatKorektyKompetencji(skorygowanePola, liczbaUsuniętychKlauzul, liczbaPrzełącznikówTak);
      } else if (skorygowanePola.length) {
        pokażKomunikatKorektyKompetencji(skorygowanePola, 0, 0);
      }
    }, 40);
  }

  function obserwujPrzełącznikiKompetencji() {
    new MutationObserver(zaplanujAutomatycznąKorektęKompetencji).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["checked", "aria-checked"]
    });
  }

  function obsłużZmianęKontekstuWalidacjiBur(zmiany, obszar) {
    if (obszar !== "local") { return; }
    if (zmiany.ostatnieSzkolenieSemper || zmiany.wybranyTerminSemperIndex) {
      zaplanujAutomatycznąWalidacjęBur();
    }
  }

  async function obsłużWypełnianieFormularzaBur(wiadomosc, odpowiedz) {
    try {
      const profilId = wiadomosc.profilId || wiadomosc.szkolenieSemper && wiadomosc.szkolenieSemper.profilId || "semper";
      if (profilId === "iist") {
        const inicjalizacja = await przestrzen.inicjalizujFormularzWstępnyIist(document, {
          profilId: profilId, wybranyTermin: wiadomosc.wybranyTermin || {}, wykryteKontoBur: wykryjKontoBur(), pobierzKontoBur: wykryjKontoBur
        });
        if (!inicjalizacja.ok) { throw new Error(inicjalizacja.komunikat || "Nie udało się zainicjalizować formularza wstępnego BUR."); }
      }
      const wynik = przestrzen.wypełnijFormularzBur(document, {
        szkolenieSemper: wiadomosc.szkolenieSemper || {},
        wybranyTermin: wiadomosc.wybranyTermin || {},
        profilId: profilId
      });

      odpowiedz({
        typ: komunikaty.ODPOWIEDŹ_WYPEŁNIJ_FORMULARZ_BUR,
        wynik: wynik
      });
    } catch (błąd) {
      odpowiedz({
        typ: komunikaty.BŁĄD_WYPEŁNIANIA_FORMULARZA_BUR,
        wynik: {
          ok: false,
          uzupełnione: [],
          pominięte: [],
          ostrzeżenia: [],
          błędy: [{
            sekcja: "Wypełnianie formularza",
            pole: "Formularz BUR",
            komunikat: błąd && błąd.message ? błąd.message : "Nie udało się wypełnić formularza BUR."
          }]
        }
      });
    }
  }

  if (globalny.__BUR_ASYSTENT_CONTENT_LISTENER_LOADED__) {
    return;
  }

  globalny.__BUR_ASYSTENT_CONTENT_LISTENER_LOADED__ = true;

  przestrzen.pobierzWierszeHarmonogramu = odczytajWierszeHarmonogramu;
  przestrzen.znajdźElementDoPodświetlenia = znajdźElementDoPodświetlenia;
  przestrzen.podświetlPole = podświetlPole;
  przestrzen.zastosujWynikWalidacjiNaStronie = zastosujWynikWalidacjiNaStronie;
  przestrzen.odczytajPodsumowanieHarmonogramuBur = odczytajPodsumowanieHarmonogramuBur;
  przestrzen.sprawdzHarmonogramPoWypelnieniu = sprawdzHarmonogramPoWypelnieniu;
  przestrzen.wprowadźHarmonogramDoBur = wprowadźHarmonogramDoBur;
  przestrzen.zastąpHarmonogram = zastąpHarmonogram;
  przestrzen.pobierzStanProgramuHarmonogramu = pobierzStanProgramuHarmonogramu;
  przestrzen.usuńIstniejącyHarmonogram = usuńIstniejącyHarmonogram;
  przestrzen.odczytajAktualnyTerminBur = odczytajAktualnyTerminBur;
  przestrzen.odczytajNazweKontaBur = odczytajNazweKontaBur;
  przestrzen.wykryjKontoBur = wykryjKontoBur;
  przestrzen.skorygujPrzełącznikiKompetencji = skorygujPrzełącznikiKompetencji;
  przestrzen.usuńKlauzuleKartRabatowych = usuńKlauzuleKartRabatowych;

  document.addEventListener("input", zaplanujPowiadomienieOTerminieBur, true);
  document.addEventListener("change", zaplanujPowiadomienieOTerminieBur, true);
  document.addEventListener("input", zaplanujAutomatycznąWalidacjęBur, true);
  document.addEventListener("change", zaplanujAutomatycznąWalidacjęBur, true);
  document.addEventListener("click", zaplanujWalidacjęPoKliknięciu, true);
  document.addEventListener("input", zaplanujAutomatycznąKorektęKompetencji, true);
  document.addEventListener("change", zaplanujAutomatycznąKorektęKompetencji, true);
  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(obsłużZmianęKontekstuWalidacjiBur);
  }

  async function obsłużUstawienieTerminuBur(wiadomosc, odpowiedz) {
    const termin = wiadomosc.termin || {};
    const zapis = await przestrzen.ustawTerminBurZWeryfikacją(document, termin);
    const terminPoZapisie = odczytajAktualnyTerminBur();
    const zgodneDaty = przestrzen.czyDatyTerminówZgodne(termin, terminPoZapisie);
    odpowiedz({
      typ: komunikaty.ODPOWIEDŹ_USTAW_TERMIN_BUR,
      wynik: {
        ok: zgodneDaty && zapis.ok,
        zgodneDaty: zgodneDaty,
        wyniki: zapis.wyniki,
        terminBur: terminPoZapisie,
        dataZakończeniaRekrutacji: zapis.dataZakończeniaRekrutacji
      }
    });
  }
  wykryjKontoBur();
  obserwujZmianyKontaBur();
  obserwujPrzełącznikiKompetencji();
  zaplanujAutomatycznąKorektęKompetencji();
  zaplanujAutomatycznąWalidacjęBur();

  function kluczDziennegoLicznikaKolejkiBur() {
    const data = new Date();
    return "bur_daily_counter_" + data.getFullYear() + "-" + (data.getMonth() + 1) + "-" + data.getDate();
  }

  function pobierzStanKolejkiBur() {
    return {
      suroweTerminy: localStorage.getItem("bur_terms_raw") || "",
      indeks: Number(localStorage.getItem("bur_term_index") || 0),
      trybKolejności: localStorage.getItem("bur_terms_order_mode") || "standard",
      dzisiajDodane: Number(localStorage.getItem(kluczDziennegoLicznikaKolejkiBur()) || 0),
      łącznieDodane: Number(localStorage.getItem("bur_total_counter") || 0)
    };
  }

  function zapiszKolejkęBur(suroweTerminy, trybKolejności) {
    localStorage.setItem("bur_terms_raw", String(suroweTerminy || "").trim());
    localStorage.setItem("bur_term_index", "0");
    localStorage.setItem("bur_terms_order_mode", trybKolejności || "standard");
    return pobierzStanKolejkiBur();
  }

  function skorygujDziennyLicznikBur(wartość) {
    const nowaWartość = Number(wartość);
    if (!Number.isFinite(nowaWartość) || nowaWartość < 0) {
      throw new Error("Dzienny licznik musi być liczbą nieujemną.");
    }
    const stan = pobierzStanKolejkiBur();
    localStorage.setItem(kluczDziennegoLicznikaKolejkiBur(), String(nowaWartość));
    localStorage.setItem("bur_total_counter", String(Math.max(0, stan.łącznieDodane + nowaWartość - stan.dzisiajDodane)));
    return pobierzStanKolejkiBur();
  }

  if (!chrome.runtime || !chrome.runtime.onMessage) {
    return;
  }

  function odczytajOsobyProwadząceDoKontroli() {
    const tabela = document.querySelector("#osobyprowadzace-grid, #prowadzacy-grid, [id*='osobyprowadzace'][role='grid']");
    return tabela ? String(tabela.textContent || "").replace(/\s+/g, " ").trim() : "";
  }

  function sprawdźKontekstHarmonogramuPrzedWprowadzeniem(wiadomosc) {
    const kontrolaTerminu = sprawdźTerminHarmonogramuPrzedWprowadzeniem(wiadomosc);
    if (!kontrolaTerminu.ok) {
      return kontrolaTerminu;
    }
    const metryka = wiadomosc && wiadomosc.metryka;
    if (!metryka || metryka.profilId !== "iist") {
      return kontrolaTerminu;
    }
    return przestrzen.walidujKontekstImportuHarmonogramu({
      metryka: metryka,
      aktywnyProfilId: wiadomosc.aktywnyProfilId,
      wykryteKontoBur: wykryjKontoBur(),
      aktualnyTerminBur: odczytajAktualnyTerminBur(),
      pozycje: wiadomosc.pozycje || [],
      osobyProwadząceTekst: odczytajOsobyProwadząceDoKontroli()
    });
  }

  function rozpoznajTypFormularzaSeriiBur(dokument) {
    const tekstNagłówków = Array.from(dokument.querySelectorAll("h1, h2, h3, [class*='title']"))
      .slice(0, 30).map(function tekst(element) { return element.textContent || ""; }).join(" ");
    const url = String(dokument.location && dokument.location.href || location.href || "");
    const maPolaFormularza = Boolean(dokument.querySelector("#formularzwstepnysekcja-podstawauzyskaniawpisuid, #informacjepodstawowesekcja-tytuluslugi"));
    if (maPolaFormularza && (/dodani[ea].*usług/i.test(tekstNagłówków) || /(?:dodaj|create|new)/i.test(url))) { return "dodawanie_uslugi"; }
    if (maPolaFormularza && (/edycj|formularz.*usług/i.test(tekstNagłówków) || /(?:edytuj|edit|uslug[ai]\/\d+)/i.test(url))) { return "edycja_uslugi"; }
    if (maPolaFormularza) { return "formularz_uslugi_nierozpoznany"; }
    return "nierozpoznany";
  }

  function czyPustyFormularzSeriiBur(dokument) {
    const selektoryPól = [
      "#informacjepodstawowesekcja-tytuluslugi", "[id*='dat rozpoczec' i]", "[id*='datarozpoczec' i]",
      "[id*='datazakonczen' i]", "[id*='grupadocel' i]", "[id*='programuslugi' i] textarea",
      "#programiharmonogramuslugisekcja-programuslugi-wysiwyg .ql-editor"
    ];
    const wartości = selektoryPól.reduce(function zbierz(lista, selektor) {
      return lista.concat(Array.from(dokument.querySelectorAll(selektor)));
    }, []).map(function pobierz(element) { return String("value" in element ? element.value : element.textContent || "").replace(/<br\s*\/?>/gi, "").trim(); });
    const maOsoby = Array.from(dokument.querySelectorAll("#osobyprowadzace-grid tbody tr, #prowadzacy-grid tbody tr"))
      .some(function maDane(wiersz) { return !/brak danych|nie znaleziono/i.test(wiersz.textContent || "") && String(wiersz.textContent || "").trim(); });
    const maHarmonogram = Array.from(dokument.querySelectorAll("#harmonogram-grid tbody tr"))
      .some(function maDane(wiersz) { return !/brak danych|nie znaleziono|00:00/i.test(wiersz.textContent || "") && String(wiersz.textContent || "").trim(); });
    return !wartości.some(Boolean) && !maOsoby && !maHarmonogram;
  }

  function pobierzOdciskInstancjiFormularza(dokument) {
    const kandydaci = Array.from(dokument.querySelectorAll("[data-form-instance], [data-draft-id], input[type='hidden']"));
    for (let indeks = 0; indeks < kandydaci.length; indeks += 1) {
      const element = kandydaci[indeks];
      const nazwa = [element.id, element.name, element.getAttribute("data-form-instance"), element.getAttribute("data-draft-id")].filter(Boolean).join("|");
      const wartość = String(element.getAttribute("data-form-instance") || element.getAttribute("data-draft-id") || element.value || "").trim();
      if (/(?:draft|robocz|instanc|formularz.*id|uslug[ai].*id|service.*id)/i.test(nazwa) && !/(?:csrf|token)/i.test(nazwa) && wartość) {
        return nazwa + ":" + wartość;
      }
    }
    const formularz = dokument.querySelector("form[action]");
    const akcja = formularz && String(formularz.action || "");
    return /[?&/](?:draft|robocz|formularz|usluga|service)(?:Id|id)?[=/]\w+/i.test(akcja) ? "action:" + akcja : "";
  }

  function sprawdźKartęSeriiBur(dokument) {
    return {
      url: String(dokument.location && dokument.location.href || location.href || ""),
      kontoBur: wykryjKontoBur(),
      typFormularza: rozpoznajTypFormularzaSeriiBur(dokument),
      czyPustyFormularz: czyPustyFormularzSeriiBur(dokument),
      odciskInstancjiFormularza: pobierzOdciskInstancjiFormularza(dokument),
      wzorzecKopiowania: przestrzen.rozpoznajWzorzecKopiowaniaBur(dokument)
    };
  }

  przestrzen.rozpoznajTypFormularzaSeriiBur = rozpoznajTypFormularzaSeriiBur;
  przestrzen.czyPustyFormularzSeriiBur = czyPustyFormularzSeriiBur;
  przestrzen.pobierzOdciskInstancjiFormularza = pobierzOdciskInstancjiFormularza;

  chrome.runtime.onMessage.addListener(function obsluzKomunikat(wiadomosc, nadawca, odpowiedz) {
    if (!wiadomosc || !wiadomosc.typ) {
      return false;
    }

    if (przestrzen.czyWiadomośćTypu(wiadomosc, [komunikaty.PING_SKRYPTU_STRONY, przestrzen.TYPY_WIADOMOŚCI.PING_BUR])) {
      odpowiedz(przestrzen.utwórzOdpowiedźPing(wiadomosc, {
        typStrony: "BUR",
        url: location.href,
        gotowyDom: document.readyState !== "loading",
        wersjaSkryptu: WERSJA_SKRYPTU_BUR
      }));

      return true;
    }

    if (wiadomosc.typ === komunikaty.POBIERZ_TYTUŁ_Z_BUR) {
      odpowiedz({
        typ: komunikaty.ODPOWIEDŹ_TYTUŁ_Z_BUR,
        wynik: pobierzTytułZBur()
      });

      return true;
    }

    if (wiadomosc.typ === komunikaty.POBIERZ_AKTUALNY_TERMIN_BUR) {
      odpowiedz({
        typ: komunikaty.ODPOWIEDŹ_AKTUALNY_TERMIN_BUR,
        wynik: odczytajAktualnyTerminBur()
      });
      return true;
    }

    if (wiadomosc.typ === komunikaty.SPRAWDZ_KARTE_SERII_BUR) {
      odpowiedz({ typ: komunikaty.ODPOWIEDZ_SERIA_OGLOSZEN_BUR, wynik: sprawdźKartęSeriiBur(document) });
      return true;
    }

    if (wiadomosc.typ === komunikaty.POBIERZ_WYKRYTE_KONTO_BUR) {
      odpowiedz({ typ: komunikaty.ODPOWIEDŹ_WYKRYTE_KONTO_BUR, wynik: wykryjKontoBur() });
      return true;
    }

    if (wiadomosc.typ === komunikaty.POBIERZ_STAN_KOLEJKI_BUR) {
      odpowiedz({ typ: komunikaty.ODPOWIEDŹ_STAN_KOLEJKI_BUR, wynik: pobierzStanKolejkiBur() });
      return true;
    }

    if (wiadomosc.typ === komunikaty.ZAPISZ_KOLEJKĘ_BUR) {
      odpowiedz({ typ: komunikaty.ODPOWIEDŹ_STAN_KOLEJKI_BUR, wynik: zapiszKolejkęBur(wiadomosc.suroweTerminy, "standard") });
      return true;
    }

    if (wiadomosc.typ === komunikaty.USTAW_TRYB_NOWEGO_SZKOLENIA_BUR) {
      odpowiedz({ typ: komunikaty.ODPOWIEDŹ_STAN_KOLEJKI_BUR, wynik: zapiszKolejkęBur(wiadomosc.suroweTerminy, wiadomosc.czyMaStacjonarne ? "new_training_stationary" : "standard") });
      return true;
    }

    if (wiadomosc.typ === komunikaty.RESETUJ_KOLEJKĘ_BUR) {
      localStorage.setItem("bur_term_index", "0");
      odpowiedz({ typ: komunikaty.ODPOWIEDŹ_STAN_KOLEJKI_BUR, wynik: pobierzStanKolejkiBur() });
      return true;
    }

    if (wiadomosc.typ === komunikaty.SKORYGUJ_DZIENNY_LICZNIK_BUR) {
      try {
        odpowiedz({ typ: komunikaty.ODPOWIEDŹ_STAN_KOLEJKI_BUR, wynik: skorygujDziennyLicznikBur(wiadomosc.wartość) });
      } catch (błąd) {
        odpowiedz({ typ: komunikaty.ODPOWIEDŹ_STAN_KOLEJKI_BUR, wynik: { błąd: błąd.message } });
      }
      return true;
    }

    if (wiadomosc.typ === komunikaty.RESETUJ_LICZNIKI_BUR) {
      localStorage.setItem("bur_total_counter", "0");
      localStorage.setItem(kluczDziennegoLicznikaKolejkiBur(), "0");
      odpowiedz({ typ: komunikaty.ODPOWIEDŹ_STAN_KOLEJKI_BUR, wynik: pobierzStanKolejkiBur() });
      return true;
    }

    if (wiadomosc.typ === komunikaty.WALIDUJ_FORMULARZ_BUR) {
      obsłużWalidacjęFormularzaBur(odpowiedz);

      return true;
    }

    if (wiadomosc.typ === komunikaty.PRZEJDŹ_DO_POLA_BUR) {
      odpowiedz({
        typ: komunikaty.ODPOWIEDŹ_PRZEJDŹ_DO_POLA_BUR,
        wynik: przejdźDoPolaBur(wiadomosc.cel)
      });
      return true;
    }

    if (wiadomosc.typ === komunikaty.WYPEŁNIJ_FORMULARZ_BUR) {
      obsłużWypełnianieFormularzaBur(wiadomosc, odpowiedz);

      return true;
    }

    if (wiadomosc.typ === komunikaty.PRZYGOTUJ_WYPEŁNIENIE_BUR) {
      const konto = wykryjKontoBur();
      const profilId = wiadomosc.profilId || wiadomosc.szkolenieSemper && wiadomosc.szkolenieSemper.profilId || "semper";
      const inicjalizacja = profilId === "iist"
        ? przestrzen.inicjalizujFormularzWstępnyIist(document, { profilId: profilId, wybranyTermin: wiadomosc.wybranyTermin || {}, wykryteKontoBur: konto, pobierzKontoBur: wykryjKontoBur })
        : Promise.resolve({ ok: true });
      inicjalizacja.then(function przygotuj(wynikInicjalizacji) {
        if (!wynikInicjalizacji.ok) {
          odpowiedz({ typ: komunikaty.PRZYGOTUJ_WYPEŁNIENIE_BUR, wynik: { ok: false, status: "wymaga_decyzji", błąd: wynikInicjalizacji.komunikat, propozycje: [], kontoBur: konto } });
          return;
        }
        odpowiedz({ typ: komunikaty.PRZYGOTUJ_WYPEŁNIENIE_BUR, wynik: { ok: true, propozycje: przestrzen.przygotujPropozycjeWypełnieniaBur(document, wiadomosc.szkolenieSemper || {}, wiadomosc.wybranyTermin || {}, { profilId: profilId }), kontoBur: konto } });
      });
      return true;
    }

    if (wiadomosc.typ === komunikaty.USTAW_TERMIN_BUR) {
      obsłużUstawienieTerminuBur(wiadomosc, odpowiedz).catch(function odpowiedzBłędem(błąd) {
        odpowiedz({ typ: komunikaty.ODPOWIEDŹ_USTAW_TERMIN_BUR, wynik: { ok: false, zgodneDaty: false, wyniki: [], błąd: błąd && błąd.message ? błąd.message : "Nie udało się ustawić terminu BUR." } });
      });
      return true;
    }

    if (wiadomosc.typ === komunikaty.ZASTOSUJ_ZATWIERDZONE_ZMIANY_BUR) {
      const kontekst = wiadomosc.kontekstOperacji || {};
      const konto = wykryjKontoBur();
      if (!kontekst.profilId || !przestrzen.czyProfilZgodnyZKontemBur(kontekst.profilId, konto)) {
        odpowiedz({ typ: komunikaty.ZASTOSUJ_ZATWIERDZONE_ZMIANY_BUR, wynik: { ok: false, wyniki: [{ ok: false, status: "konflikt_konta", sekcja: "Kontekst operacji", pole: "Konto BUR", kodBłędu: "KONFLIKT_KONTA_BUR", komunikat: "Konto BUR zmieniło się albo nie odpowiada profilowi podglądu." }] } });
        return true;
      }
      Promise.all((wiadomosc.propozycje || []).filter(function wybrane(propozycja) { return propozycja.zaznaczona; }).map(function ustaw(propozycja) {
        if (propozycja.typPola === "osoby_prowadzace") {
          return przestrzen.zastąpOsobyProwadzące(document, propozycja.wartośćProponowana);
        }
        const znalezione = przestrzen.znajdźPoleBurZSzczegółami(document, propozycja.definicjaPola);
        const aktualna = znalezione.element ? przestrzen.pobierzWartośćPola(znalezione.element) : "";
        if (aktualna !== propozycja.wartośćAktualna) {
          return Promise.resolve({ ok: false, status: "konflikt_po_przygotowaniu", sekcja: propozycja.sekcja, pole: propozycja.pole, wartośćPrzed: aktualna, wartośćOczekiwana: propozycja.wartośćProponowana, wartośćPo: aktualna, kodBłędu: "KONFLIKT_PO_PRZYGOTOWANIU", komunikat: "Wartość BUR zmieniła się po przygotowaniu podglądu." });
        }
        return przestrzen.ustawPoleBurZWeryfikacją(document, { sekcja: propozycja.sekcja, pole: propozycja.pole, typPola: propozycja.typPola, wartość: propozycja.wartośćProponowana, definicjaPola: propozycja.definicjaPola, zezwólNaNadpisanie: propozycja.status === "konflikt", dokładnySelect2: propozycja.dokładnySelect2 });
      })).then(function odpowiedzWynikiem(wyniki) { odpowiedz({ typ: komunikaty.ZASTOSUJ_ZATWIERDZONE_ZMIANY_BUR, wynik: { wyniki: wyniki, ok: wyniki.every(function poprawne(wynik) { return wynik.ok; }) } }); });
      return true;
    }

    if (wiadomosc.typ === komunikaty.WYCZYŚĆ_PODŚWIETLENIA_BUR) {
      wyczyśćPodświetleniaBur(document);
      odpowiedz({
        typ: komunikaty.ODPOWIEDŹ_WYCZYSZCZONO_PODŚWIETLENIA_BUR,
        wynik: {
          ok: true,
          komunikat: "Wyczyszczono podświetlenia BUR."
        }
      });

      return true;
    }

    if (wiadomosc.typ === komunikaty.SPRAWDŹ_PROGRAM_I_HARMONOGRAM_BUR) {
      odpowiedz({
        typ: komunikaty.ODPOWIEDŹ_PROGRAM_I_HARMONOGRAM_BUR,
        wynik: pobierzStanProgramuHarmonogramu()
      });

      return true;
    }

    if (wiadomosc.typ === komunikaty.UZUPEŁNIJ_PROGRAM_BUR) {
      odpowiedz({
        typ: komunikaty.ODPOWIEDŹ_PROGRAM_I_HARMONOGRAM_BUR,
        wynik: uzupełnijProgramUsługi(wiadomosc.program, wiadomosc.programGotowy)
      });

      return true;
    }

    if (wiadomosc.typ === komunikaty.GENERUJ_HARMONOGRAM_BUR) {
      odpowiedz({
        typ: komunikaty.ODPOWIEDŹ_PROGRAM_I_HARMONOGRAM_BUR,
        wynik: {
          ok: true,
          komunikat: "Wygenerowano " + (wiadomosc.pozycje || []).length + " pozycji harmonogramu."
        }
      });

      return true;
    }

    if (wiadomosc.typ === komunikaty.ZASTĄP_HARMONOGRAM_BUR) {
      const kontrolaTerminu = sprawdźKontekstHarmonogramuPrzedWprowadzeniem(wiadomosc);
      if (!kontrolaTerminu.ok) {
        odpowiedz({ typ: komunikaty.ODPOWIEDŹ_PROGRAM_I_HARMONOGRAM_BUR, wynik: kontrolaTerminu });
        return true;
      }
      zastąpHarmonogram(wiadomosc.pozycje || [], wiadomosc.podsumowanie)
        .then(function zwróćWynik(wynik) {
          odpowiedz({ typ: komunikaty.ODPOWIEDŹ_PROGRAM_I_HARMONOGRAM_BUR, wynik: wynik });
        })
        .catch(function zwróćBłąd(błąd) {
          odpowiedz({ typ: komunikaty.ODPOWIEDŹ_PROGRAM_I_HARMONOGRAM_BUR, wynik: { ok: false, nowyCsvZaimportowany: false, błąd: błąd && błąd.message ? błąd.message : "Nie udało się zastąpić harmonogramu." } });
        });
      return true;
    }

    if (wiadomosc.typ === komunikaty.WPROWADŹ_HARMONOGRAM_DO_BUR || wiadomosc.typ === komunikaty.IMPORTUJ_HARMONOGRAM_XLSX_BUR) {
      const kontrolaTerminu = sprawdźKontekstHarmonogramuPrzedWprowadzeniem(wiadomosc);
      if (!kontrolaTerminu.ok) {
        odpowiedz({ typ: komunikaty.ODPOWIEDŹ_PROGRAM_I_HARMONOGRAM_BUR, wynik: kontrolaTerminu });
        return true;
      }
      wprowadźHarmonogramDoBur(wiadomosc.pozycje || [], wiadomosc.podsumowanie)
        .then(function zwróćWynik(wynik) {
          odpowiedz({
            typ: komunikaty.ODPOWIEDŹ_PROGRAM_I_HARMONOGRAM_BUR,
            wynik: wynik
          });
        })
        .catch(function zwróćBłąd(błąd) {
          odpowiedz({
            typ: komunikaty.ODPOWIEDŹ_PROGRAM_I_HARMONOGRAM_BUR,
            wynik: {
              ok: false,
              błąd: błąd && błąd.message ? błąd.message : "Nie udało się importować harmonogramu CSV."
            }
          });
        });

      return true;
    }

    if (wiadomosc.typ === komunikaty.WYPEŁNIJ_HARMONOGRAM_RĘCZNIE_BUR) {
      const kontrolaTerminu = sprawdźKontekstHarmonogramuPrzedWprowadzeniem(wiadomosc);
      if (!kontrolaTerminu.ok) {
        odpowiedz({ typ: komunikaty.ODPOWIEDŹ_PROGRAM_I_HARMONOGRAM_BUR, wynik: kontrolaTerminu });
        return true;
      }
      wypełnijPrzygotowanyHarmonogramRęcznie(wiadomosc.pozycje || [])
        .then(function zwróćWynik(wynik) {
          odpowiedz({
            typ: komunikaty.ODPOWIEDŹ_PROGRAM_I_HARMONOGRAM_BUR,
            wynik: wynik
          });
        })
        .catch(function zwróćBłąd(błąd) {
          odpowiedz({
            typ: komunikaty.ODPOWIEDŹ_PROGRAM_I_HARMONOGRAM_BUR,
            wynik: {
              ok: false,
              błąd: błąd && błąd.message ? błąd.message : "Nie udało się wypełnić harmonogramu ręcznie."
            }
          });
        });

      return true;
    }

    if (wiadomosc.typ !== komunikaty.POBIERZ_DANE_ZE_STRONY) {
      return false;
    }

    odpowiedz({
      typ: komunikaty.ODPOWIEDZ_STATUS_STRONY,
      wynik: {
        typ: "BUR",
        url: location.href
      }
    });

    return true;
  });
})(globalThis);
