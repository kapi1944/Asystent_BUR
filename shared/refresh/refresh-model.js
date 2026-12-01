(function zarejestrujModelRefresh(globalny) {
  const przestrzeń = globalny.BurAsystent || {};

  const STATUSY_REKORDU = Object.freeze({
    ZAPISANO: "zapisano",
    NIEPEWNE: "niepewne",
    BŁĄD: "błąd",
    PRÓBNY: "próbny",
    POMINIĘTY: "pominięty"
  });

  const DOMYŚLNE_USTAWIENIA_LISTY_BUR = Object.freeze({
    sortowanie: "Data rozpoczęcia malejąco",
    naStronie: "100"
  });

  function uzupełnijZera(liczba) {
    return String(liczba).padStart(2, "0");
  }

  function formatujIso(data) {
    return data.getFullYear() + "-" + uzupełnijZera(data.getMonth() + 1) + "-" + uzupełnijZera(data.getDate());
  }

  function normalizujPorównanie(tekst) {
    return String(tekst || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/ł/gi, "l")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  const FORMAT_DATY_WARSZAWA = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit"
  });

  function czyDataIso(wartość) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(wartość)) { return false; }
    const data = new Date(wartość + "T00:00:00Z");
    return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === wartość;
  }

  function utwórzZakresDatRefresh(odIso, doIso) {
    if (!czyDataIso(odIso) || !czyDataIso(doIso) || odIso > doIso) {
      throw new Error("Wybierz prawidłowy zakres dat Refreshu.");
    }
    const odBur = odIso.split("-").reverse().join("-");
    const doBur = doIso.split("-").reverse().join("-");
    return { odIso, doIso, odBur, doBur, tekstPola: odBur + " - " + doBur };
  }

  function obliczZakresDatRefresh(dziś = new Date()) {
    const odIso = FORMAT_DATY_WARSZAWA.format(dziś);
    const [rok, miesiąc] = odIso.split("-").map(Number);
    const koniec = new Date(Date.UTC(rok, miesiąc + 1, 0)).toISOString().slice(0, 10);
    return utwórzZakresDatRefresh(odIso, koniec);
  }

  function utwórzFrazęWyszukiwaniaBur(tytuł) {
    const przedInterpunkcją = przestrzeń.tytułPrzedPierwsząInterpunkcją
      ? przestrzeń.tytułPrzedPierwsząInterpunkcją(tytuł)
      : String(tytuł || "").split(/[.,;:!?|…–—-]/)[0];
    const fraza = String(przedInterpunkcją || "").replace(/\s+/g, " ").trim();
    return fraza || String(tytuł || "").replace(/\s+/g, " ").trim();
  }

  function ujednolićTytułRefresh(tekst) {
    return String(tekst || "").normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("pl");
  }

  function kluczOfertyRefresh(termin) {
    return termin.ofertaId || termin.url || "";
  }

  function kluczTerminuRefresh(termin) {
    const url = String(termin.url || "");
    const oferta = (url.includes("?") ? url : kluczOfertyRefresh(termin)) || ujednolićTytułRefresh(termin.tytuł);
    return JSON.stringify([oferta, termin.dataOd, termin.dataDo || termin.dataOd,
      ujednolićTytułRefresh(termin.miejsce), termin.online ?? null, termin.godziny || ""]);
  }

  function tytułTematuRefresh(termin) {
    const tytuł = termin.tytuł.trim();
    const wariant = termin.online === true ? /\s+[–—-]\s+online$/i : /\s+[–—-]\s+(?:stacjonarnie|stacjonarne)$/i;
    return tytuł.replace(wariant, "").trim() || tytuł;
  }

  function czyTerminRefreshWZakresie(termin, zakres) {
    return Boolean(termin?.tytuł) && czyDataIso(termin.dataOd)
      && termin.dataOd >= zakres.odIso && termin.dataOd <= zakres.doIso;
  }

  function zakwalifikujTematyRefresh(terminy, zakres, tytuł) {
    const ograniczenie = ujednolićTytułRefresh(tytuł);
    const potwierdzone = terminy.filter((termin) => termin.potwierdzony === true
      && czyTerminRefreshWZakresie(termin, zakres)
      && (!ograniczenie || ujednolićTytułRefresh(termin.tytuł).includes(ograniczenie)));
    const tematy = new Map();
    for (const termin of potwierdzone) {
      const tytułTematu = tytułTematuRefresh(termin);
      const klucz = ujednolićTytułRefresh(tytułTematu);
      if (!tematy.has(klucz)) { tematy.set(klucz, { klucz, tytuł: tytułTematu, powód: termin }); }
    }
    return { terminy: potwierdzone, tematy: [...tematy.values()] };
  }

  function zbudujPlanRefresh(kwalifikacja, wszystkie, zakres) {
    const kluczePotwierdzonych = new Map(kwalifikacja.terminy.map((termin) =>
      [kluczTerminuRefresh(termin), ujednolićTytułRefresh(tytułTematuRefresh(termin))]));
    const grupy = new Map();
    const podobneTytuły = new Map();
    const dopasowaniaNiepewne = new Map();
    const oferty = new Set();
    const terminy = new Map();

    function kluczPodobieństwa(tytuł) {
      return normalizujPorównanie(tytuł).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    }

    for (const temat of kwalifikacja.tematy) {
      grupy.set(temat.klucz, { ...temat, terminy: [] });
      const podobieństwo = kluczPodobieństwa(temat.tytuł);
      if (!podobneTytuły.has(podobieństwo)) { podobneTytuły.set(podobieństwo, new Set()); }
      podobneTytuły.get(podobieństwo).add(temat.klucz);
    }

    const kluczeWszystkich = new Set();
    for (const termin of wszystkie) {
      if (!czyTerminRefreshWZakresie(termin, zakres)) { continue; }
      const kluczTerminu = kluczTerminuRefresh(termin);
      const tytuł = tytułTematuRefresh(termin);
      const kluczTematu = ujednolićTytułRefresh(tytuł);
      const grupa = grupy.get(kluczTematu);
      const podobne = podobneTytuły.get(kluczPodobieństwa(tytuł));
      if (!grupa || podobne?.size > 1) {
        if (podobne) { dopasowaniaNiepewne.set(kluczTerminu, { ...termin, tematy: [...podobne] }); }
        if (!grupa) { continue; }
      }

      if (kluczePotwierdzonych.get(kluczTerminu) === kluczTematu) { kluczeWszystkich.add(kluczTerminu); }
      if (terminy.has(kluczTerminu)) { continue; }
      const oferta = kluczOfertyRefresh(termin);
      const potwierdzony = kluczePotwierdzonych.has(kluczTerminu) ? true : termin.potwierdzony;
      const wpis = { ...termin, klucz: kluczTerminu, oferta, potwierdzony: potwierdzony ?? null };
      if (oferta) { oferty.add(oferta); }
      terminy.set(kluczTerminu, wpis);
      grupa.terminy.push(wpis);
    }

    if ([...kluczePotwierdzonych.keys()].some((klucz) => !kluczeWszystkich.has(klucz))) {
      throw new Error("Pełny kalendarz nie zawiera wszystkich terminów z etapu kwalifikacji.");
    }

    const lista = [...grupy.values()].sort((pierwsza, druga) => pierwsza.tytuł.localeCompare(druga.tytuł, "pl"));
    for (const grupa of lista) {
      grupa.terminy.sort((pierwszy, drugi) => pierwszy.dataOd.localeCompare(drugi.dataOd));
    }
    return {
      zakres, grupy: lista, niejednoznaczne: [...dopasowaniaNiepewne.values()],
      podsumowanie: {
        pozycjePotwierdzone: kluczePotwierdzonych.size, tematy: lista.length, oferty: oferty.size, terminy: terminy.size,
        potwierdzone: [...terminy.values()].filter((termin) => termin.potwierdzony === true).length,
        niepotwierdzone: [...terminy.values()].filter((termin) => termin.potwierdzony === false).length,
        online: [...terminy.values()].filter((termin) => termin.online === true).length,
        stacjonarne: [...terminy.values()].filter((termin) => termin.online === false).length
      }
    };
  }

  function parsujDatęBurNaIso(tekst) {
    const dopasowanie = String(tekst || "").match(/(\d{1,2})[-./](\d{1,2})[-./](\d{4})/);
    if (!dopasowanie) { return ""; }
    return dopasowanie[3] + "-" + uzupełnijZera(dopasowanie[2]) + "-" + uzupełnijZera(dopasowanie[1]);
  }

  function dodajDzieńIso(iso) {
    const części = String(iso || "").split("-").map(Number);
    if (części.length !== 3 || części.some(Number.isNaN)) { return ""; }
    return formatujIso(new Date(części[0], części[1] - 1, części[2] + 1, 12, 0, 0, 0));
  }

  function czyMiejsceZgodne(miejscowośćBur, termin) {
    const bur = normalizujPorównanie(miejscowośćBur);
    if (termin.online) { return bur === "" || /online|zdaln|internet/.test(bur); }
    const semper = normalizujPorównanie(termin.miejsce);
    return Boolean(bur) && (bur === semper || bur.includes(semper) || semper.includes(bur));
  }

  /**
   * Zwraca termin SEMPER odpowiadający wierszowi listy BUR (data rozpoczęcia + miejsce) albo null.
   * Zakopane ma w BUR datę startu przesuniętą o dzień (dojazd), więc dopuszczamy +1 dzień.
   */
  function dopasujWierszBurDoTerminuSemper(wiersz, terminy) {
    const startBur = parsujDatęBurNaIso(wiersz && wiersz.dataOd);
    if (!startBur) { return null; }
    return (terminy || []).find(function pasuje(termin) {
      const zakopane = /zakopane/i.test(termin.miejsce || "");
      const dataZgodna = startBur === termin.dataOd || (zakopane && startBur === dodajDzieńIso(termin.dataOd));
      return dataZgodna && czyMiejsceZgodne(wiersz.miejscowość, termin);
    }) || null;
  }

  function wybierzRekordyDoOdświeżenia(wiersze, grupa, opcje) {
    const ustawienia = opcje || {};
    const dozwoloneStatusy = (ustawienia.dozwoloneStatusy || ["opublikowana"]).map(normalizujPorównanie);
    const przetworzone = ustawienia.przetworzoneNumery || new Set();
    const rekordy = [];
    const pominięte = [];

    (wiersze || []).forEach(function oceń(wiersz) {
      const termin = dopasujWierszBurDoTerminuSemper(wiersz, grupa && grupa.terminy);
      const rekord = Object.assign({}, wiersz, { zgodnyZSemper: Boolean(termin) });
      const numer = normalizujPorównanie(wiersz.numer);

      if (numer && przetworzone.has(numer)) { pominięte.push({ wiersz: rekord, powód: "Rekord był już przetworzony przy wcześniejszej frazie." }); return; }
      if (!dozwoloneStatusy.includes(normalizujPorównanie(wiersz.status))) {
        pominięte.push({ wiersz: rekord, powód: "Status usługi: „" + (wiersz.status || "brak") + "” (odświeżane są tylko: " + dozwoloneStatusy.join(", ") + ")." });
        return;
      }
      if (!wiersz.edytujUrl) { pominięte.push({ wiersz: rekord, powód: "Brak odnośnika „Edycja usługi” w wierszu." }); return; }
      if (ustawienia.tylkoZgodneZSemper && !termin) {
        pominięte.push({ wiersz: rekord, powód: "Brak potwierdzonego terminu SEMPER o tej dacie i miejscu." });
        return;
      }
      rekordy.push(rekord);
    });

    return { rekordy: rekordy, pominięte: pominięte };
  }

  const WZORZEC_NIEAKTUALNEJ_PODSTAWY = /^\(\s*nieaktualn[aey]\s*\)\s*(.+)$/i;

  /**
   * Gdy wybrana podstawa wpisu zaczyna się od „(nieaktualna)”, szuka identycznej nazwy bez tego prefiksu.
   */
  function oceńPodstawęWpisu(opcjeTekstowe, obecnyTekst) {
    const obecny = String(obecnyTekst || "").replace(/\s+/g, " ").trim();
    const dopasowanie = obecny.match(WZORZEC_NIEAKTUALNEJ_PODSTAWY);
    if (!dopasowanie) { return { potrzebnaZmiana: false, obecny: obecny }; }

    const oczekiwana = normalizujPorównanie(dopasowanie[1]);
    const kandydaci = (opcjeTekstowe || []).filter(function pasuje(opcja) {
      const tekst = String(opcja || "").replace(/\s+/g, " ").trim();
      return !WZORZEC_NIEAKTUALNEJ_PODSTAWY.test(tekst) && normalizujPorównanie(tekst) === oczekiwana;
    });

    if (kandydaci.length === 0) {
      return { potrzebnaZmiana: true, obecny: obecny, kodBłędu: "BRAK_AKTUALNEJ_WERSJI", komunikat: "Na liście brak aktualnej wersji podstawy: " + dopasowanie[1].trim() + "." };
    }
    if (kandydaci.length > 1) {
      return { potrzebnaZmiana: true, obecny: obecny, kodBłędu: "NIEJEDNOZNACZNA_AKTUALNA_WERSJA", komunikat: "Na liście jest więcej niż jedna aktualna wersja podstawy: " + dopasowanie[1].trim() + "." };
    }
    return { potrzebnaZmiana: true, obecny: obecny, docelowy: String(kandydaci[0]).replace(/\s+/g, " ").trim() };
  }

  const KOMUNIKATY_OGÓLNE_BŁĘDÓW = [/nie udalo sie zapisac uslugi/, /formularz zawiera bledy/];

  function sklasyfikujBłędyFormularza(komunikaty) {
    const lista = (komunikaty || []).map(function oczyść(wpis) { return String(wpis || "").replace(/\s+/g, " ").trim(); }).filter(Boolean);
    const podstawaZablokowana = lista.some(function sprawdź(wpis) {
      return /podstawa uzyskania wpisu do bur.*zablokowana/.test(normalizujPorównanie(wpis));
    });
    const inne = lista.filter(function pozaOgólnymi(wpis) {
      const norm = normalizujPorównanie(wpis);
      if (/podstawa uzyskania wpisu do bur.*zablokowana/.test(norm)) { return false; }
      return !KOMUNIKATY_OGÓLNE_BŁĘDÓW.some(function ogólny(wzorzec) { return wzorzec.test(norm); });
    });
    return { podstawaZablokowana: podstawaZablokowana, inne: inne, wszystkie: lista };
  }

  function podsumujRaportRefresh(wyniki) {
    const podsumowanie = { razem: 0 };
    Object.keys(STATUSY_REKORDU).forEach(function zeruj(nazwa) { podsumowanie[STATUSY_REKORDU[nazwa]] = 0; });
    (wyniki || []).forEach(function licz(wynik) {
      podsumowanie.razem += 1;
      if (Object.prototype.hasOwnProperty.call(podsumowanie, wynik.status)) { podsumowanie[wynik.status] += 1; }
    });
    return podsumowanie;
  }

  function dopasujKolejkęRefreshDoBur(sesja, wiersze) {
    const wyniki = {};
    const wykluczenia = new Set(sesja.wykluczenia);
    const wedługNumeru = new Map();
    for (const grupa of sesja.plan.grupy) {
      if (wykluczenia.has(grupa.klucz)) { continue; }
      for (const termin of grupa.terminy) {
        if (wykluczenia.has(termin.klucz)) { continue; }
        const tytuły = [ujednolićTytułRefresh(termin.tytuł), grupa.klucz];
        const pasujące = wiersze.filter((wiersz) => wiersz.numer
          && tytuły.includes(ujednolićTytułRefresh(wiersz.tytuł))
          && parsujDatęBurNaIso(wiersz.dataDo) === termin.dataDo
          && dopasujWierszBurDoTerminuSemper(wiersz, [termin]));
        const miejscePasuje = (wiersz) => termin.online === true
          ? /online|zdaln|internet/.test(normalizujPorównanie(wiersz.miejscowość))
          : termin.online === false && ujednolićTytułRefresh(wiersz.miejscowość) === ujednolićTytułRefresh(termin.miejsce);
        wyniki[termin.klucz] = { numery: [...new Set(pasujące.map((wiersz) => wiersz.numer))], niejednoznaczny: pasujące.length > 1 || pasujące.some((wiersz) => !miejscePasuje(wiersz)) };
        for (const numer of wyniki[termin.klucz].numery) {
          if (!wedługNumeru.has(numer)) { wedługNumeru.set(numer, []); }
          wedługNumeru.get(numer).push(wyniki[termin.klucz]);
        }
      }
    }
    for (const wpisy of wedługNumeru.values()) {
      if (wpisy.length > 1) { wpisy.forEach((wpis) => { wpis.niejednoznaczny = true; }); }
    }
    return wyniki;
  }

  function czyAdresListyUsługBur(url) {
    return /^https:\/\/([a-z0-9-]+\.)?uslugirozwojowe\.parp\.gov\.pl\/usluga\/usluga\/lista(?:[/?#]|$)/i.test(String(url || ""));
  }

  przestrzeń.STATUSY_REKORDU_REFRESH = STATUSY_REKORDU;
  przestrzeń.DOMYŚLNE_USTAWIENIA_LISTY_BUR = DOMYŚLNE_USTAWIENIA_LISTY_BUR;
  przestrzeń.normalizujPorównanieRefresh = normalizujPorównanie;
  przestrzeń.obliczZakresDatRefresh = obliczZakresDatRefresh;
  przestrzeń.utwórzZakresDatRefresh = utwórzZakresDatRefresh;
  przestrzeń.ujednolićTytułRefresh = ujednolićTytułRefresh;
  przestrzeń.kluczTerminuRefresh = kluczTerminuRefresh;
  przestrzeń.zakwalifikujTematyRefresh = zakwalifikujTematyRefresh;
  przestrzeń.utwórzFrazęWyszukiwaniaBur = utwórzFrazęWyszukiwaniaBur;
  przestrzeń.zbudujPlanRefresh = zbudujPlanRefresh;
  przestrzeń.parsujDatęBurNaIso = parsujDatęBurNaIso;
  przestrzeń.dopasujWierszBurDoTerminuSemper = dopasujWierszBurDoTerminuSemper;
  przestrzeń.wybierzRekordyDoOdświeżenia = wybierzRekordyDoOdświeżenia;
  przestrzeń.oceńPodstawęWpisu = oceńPodstawęWpisu;
  przestrzeń.sklasyfikujBłędyFormularza = sklasyfikujBłędyFormularza;
  przestrzeń.podsumujRaportRefresh = podsumujRaportRefresh;
  przestrzeń.dopasujKolejkęRefreshDoBur = dopasujKolejkęRefreshDoBur;
  przestrzeń.czyAdresListyUsługBur = czyAdresListyUsługBur;
  globalny.BurAsystent = przestrzeń;
})(globalThis);
