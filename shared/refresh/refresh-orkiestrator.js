(function zarejestrujOrkiestratorRefresh(globalny) {
  const przestrzeń = globalny.BurAsystent || {};

  const MAKS_RUND_FILTRÓW = 10;
  const MAKS_PRÓB_REKORDU = 3;
  const LIMIT_REKORDÓW_NA_STRONĘ_LISTY = 100;

  function utwórzBłąd(kod, komunikat) {
    const błąd = new Error(komunikat);
    błąd.kod = kod;
    return błąd;
  }

  /**
   * Orkiestrator „Refresh potwierdzonych”. Działa w panelu (nie jest zabijany jak service worker),
   * a wszystkie efekty uboczne przechodzą przez wstrzykiwane zależności, dzięki czemu da się go testować bez Chrome.
   *
   * Wymagane zależności:
   *   pobierzKartęListy() -> { id }
   *   wyślijDoKarty(tabId, wiadomość, opcje) -> odpowiedź { ok, wynik | błąd }
   *   zapewnijContentScript(tabId)
   *   czekajNaKartęGotową(tabId, timeoutMs)
   *   poczekajNaPrzeładowanie(tabId, akcja, timeoutMs) -> { przeładowano, odpowiedźAkcji }
   *   otwórzKartęEdycji(url) -> tabId
   *   zamknijKartę(tabId)
   *   opóźnij(ms), zgłoś(zdarzenie), czyAnulowano(), zapiszRaport(raport)
   */
  function utwórzOrkiestratorRefresh(zależności) {
    const z = zależności;
    const komunikaty = przestrzeń.KOMUNIKATY;
    const normalizuj = przestrzeń.normalizujPorównanieRefresh;
    const STATUSY = przestrzeń.STATUSY_REKORDU_REFRESH;

    async function polecenie(tabId, typ, dane, opcje) {
      const odpowiedź = await z.wyślijDoKarty(tabId, Object.assign({}, dane || {}, { typ: typ }), opcje);
      if (!odpowiedź || odpowiedź.ok === false) {
        throw utwórzBłąd(odpowiedź && odpowiedź.kod || "POLECENIE_KARTY", odpowiedź && odpowiedź.błąd || "Karta BUR nie zwróciła poprawnej odpowiedzi.");
      }
      return odpowiedź.wynik;
    }

    async function ustabilizujKartę(tabId) {
      await z.opóźnij(600);
      await z.czekajNaKartęGotową(tabId, 30000);
      await z.zapewnijContentScript(tabId);
    }

    function znajdźRozbieżnośćFiltrów(stan, oczekiwane) {
      const filtry = stan.filtry || {};
      const brakujące = stan.brakująceFiltry || [];
      const kolejność = [
        { pole: "daty", zgodne: filtry.dataOd === oczekiwane.zakres.odBur && filtry.dataDo === oczekiwane.zakres.doBur, wartość: oczekiwane.zakres.tekstPola },
        { pole: "sortowanie", zgodne: normalizuj(filtry.sortowanie) === normalizuj(oczekiwane.sortowanie), wartość: oczekiwane.sortowanie },
        { pole: "naStronie", zgodne: String(filtry.naStronie || "").trim() === String(oczekiwane.naStronie), wartość: String(oczekiwane.naStronie) },
        { pole: "fraza", zgodne: normalizuj(filtry.fraza) === normalizuj(oczekiwane.fraza), wartość: oczekiwane.fraza }
      ];

      for (let indeks = 0; indeks < kolejność.length; indeks += 1) {
        const element = kolejność[indeks];
        if (element.zgodne) { continue; }
        if (brakujące.includes(element.pole)) {
          throw utwórzBłąd("POLE_FILTRA_NIEZNALEZIONE", "Nie znaleziono na liście BUR pola filtra: " + element.pole + ". Użyj „Diagnostyka DOM listy BUR”.");
        }
        return element;
      }
      return null;
    }

    async function zapewnijFiltryListy(tabId, oczekiwane) {
      const próbyPola = {};
      for (let runda = 0; runda < MAKS_RUND_FILTRÓW; runda += 1) {
        if (z.czyAnulowano()) { throw utwórzBłąd("ANULOWANO", "Refresh anulowany."); }
        const stan = await polecenie(tabId, komunikaty.REFRESH_BUR_ODCZYTAJ_LISTĘ, {});
        const rozbieżność = znajdźRozbieżnośćFiltrów(stan, oczekiwane);
        if (!rozbieżność) { return stan; }

        próbyPola[rozbieżność.pole] = (próbyPola[rozbieżność.pole] || 0) + 1;
        if (próbyPola[rozbieżność.pole] > 2) {
          throw utwórzBłąd("FILTR_NIE_UTRZYMAŁ_SIĘ", "Filtr „" + rozbieżność.pole + "” nie utrzymał wartości po ustawieniu (oczekiwano: " + rozbieżność.wartość + ").");
        }

        z.zgłoś({ typ: "filtr", pole: rozbieżność.pole, wartość: rozbieżność.wartość });
        const akcja = await z.poczekajNaPrzeładowanie(tabId, function ustaw() {
          return z.wyślijDoKarty(tabId, { typ: komunikaty.REFRESH_BUR_USTAW_FILTR, pole: rozbieżność.pole, wartość: rozbieżność.wartość });
        }, 8000);
        if (akcja.odpowiedźAkcji && akcja.odpowiedźAkcji.ok === false) {
          throw utwórzBłąd(akcja.odpowiedźAkcji.kod || "USTAW_FILTR", akcja.odpowiedźAkcji.błąd || "Nie udało się ustawić filtra: " + rozbieżność.pole + ".");
        }
        await ustabilizujKartę(tabId);
        if (!akcja.przeładowano) { await z.opóźnij(1200); }
      }
      throw utwórzBłąd("FILTR_NIE_UTRZYMAŁ_SIĘ", "Nie udało się ustawić filtrów listy BUR w limicie prób.");
    }

    async function odświeżRekord(rekord, ustawienia) {
      const wynik = {
        numer: rekord.numer, tytuł: rekord.tytuł, miejscowość: rekord.miejscowość,
        dataOd: rekord.dataOd, dataDo: rekord.dataDo, zgodnyZSemper: rekord.zgodnyZSemper,
        status: STATUSY.BŁĄD, komunikat: "", próby: 0, podstawa: null
      };
      let tabId = null;

      try {
        tabId = await z.otwórzKartęEdycji(rekord.edytujUrl);
        await z.czekajNaKartęGotową(tabId, 30000);
        await z.zapewnijContentScript(tabId);

        for (let próba = 1; próba <= MAKS_PRÓB_REKORDU; próba += 1) {
          wynik.próby = próba;
          const akcja = await z.poczekajNaPrzeładowanie(tabId, function odśwież() {
            return z.wyślijDoKarty(tabId, {
              typ: komunikaty.REFRESH_BUR_ODŚWIEŻ_FORMULARZ,
              tylkoPróbnie: Boolean(ustawienia.tylkoPróbnie),
              autoKorekta: ustawienia.autoKorekta !== false
            }, { timeoutMs: 30000 });
          }, 30000);
          const odpowiedź = akcja.odpowiedźAkcji;

          if (!odpowiedź || odpowiedź.ok === false) {
            wynik.komunikat = odpowiedź && odpowiedź.błąd || "Karta edycji nie odpowiedziała.";
            break;
          }
          const dane = odpowiedź.wynik || {};
          wynik.podstawa = dane.podstawa || null;

          if (dane.etap === "próbny") {
            wynik.status = STATUSY.PRÓBNY;
            wynik.komunikat = dane.opis || "Tryb próbny: bez zmian i bez publikacji.";
            break;
          }
          if (dane.etap !== "kliknięto") {
            wynik.komunikat = dane.opis || "Nie kliknięto przycisku Opublikuj.";
            break;
          }

          await ustabilizujKartę(tabId);
          const odczyt = await polecenie(tabId, komunikaty.REFRESH_BUR_ODCZYTAJ_WYNIK_FORMULARZA, {});
          const klasyfikacja = przestrzeń.sklasyfikujBłędyFormularza(odczyt.błędy);

          if (!klasyfikacja.wszystkie.length) {
            const potwierdzone = Boolean(odczyt.komunikatSukcesu) || !odczyt.czyFormularzEdycji;
            wynik.status = potwierdzone ? STATUSY.ZAPISANO : STATUSY.NIEPEWNE;
            wynik.komunikat = potwierdzone
              ? (odczyt.komunikatSukcesu || "Zapisano (formularz zamknięty bez błędów).")
              : "Brak błędów formularza, ale strona nie potwierdziła publikacji. Sprawdź kartę.";
            break;
          }

          wynik.komunikat = klasyfikacja.wszystkie.join(" | ");
          const mogęPoprawić = ustawienia.autoKorekta !== false && klasyfikacja.podstawaZablokowana && klasyfikacja.inne.length === 0;
          if (!mogęPoprawić || próba === MAKS_PRÓB_REKORDU) { break; }
          z.zgłoś({ typ: "korekta", numer: rekord.numer, komunikat: "Ponawiam po korekcie podstawy wpisu (próba " + (próba + 1) + ")." });
        }
      } catch (błąd) {
        wynik.status = STATUSY.BŁĄD;
        wynik.komunikat = błąd && błąd.message || "Nieznany błąd karty edycji.";
      }

      const sukces = wynik.status === STATUSY.ZAPISANO || wynik.status === STATUSY.PRÓBNY;
      if (!sukces && wynik.status !== STATUSY.NIEPEWNE) { wynik.status = STATUSY.BŁĄD; }
      if (tabId && sukces && ustawienia.zamykajKartyPoSukcesie !== false) {
        try { await z.zamknijKartę(tabId); } catch (błądZamknięcia) { /* karta mogła zostać zamknięta ręcznie */ }
      }
      return wynik;
    }

    async function uruchom(plan, ustawienia) {
      const opcje = Object.assign({ limitRekordów: 0, opóźnienieMs: 800, dozwoloneStatusy: ["opublikowana"] }, ustawienia || {});
      const kartaListy = await z.pobierzKartęListy();
      const raport = {
        początek: new Date().toISOString(), koniec: null, zakres: plan.zakres,
        ustawienia: { tylkoPróbnie: Boolean(opcje.tylkoPróbnie), tylkoZgodneZSemper: Boolean(opcje.tylkoZgodneZSemper), limitRekordów: opcje.limitRekordów },
        grupy: [], wyniki: [], pominięte: [], przerwano: false, błądKrytyczny: ""
      };
      const przetworzone = new Set();
      let liczbaRekordów = 0;

      try {
        for (let indeks = 0; indeks < plan.grupy.length; indeks += 1) {
          const grupa = plan.grupy[indeks];
          if (z.czyAnulowano()) { raport.przerwano = true; break; }
          if (opcje.limitRekordów > 0 && liczbaRekordów >= opcje.limitRekordów) { break; }
          z.zgłoś({ typ: "grupa", indeks: indeks + 1, razem: plan.grupy.length, fraza: grupa.fraza });

          let stanListy;
          try {
            stanListy = await zapewnijFiltryListy(kartaListy.id, {
              zakres: plan.zakres, sortowanie: przestrzeń.DOMYŚLNE_USTAWIENIA_LISTY_BUR.sortowanie,
              naStronie: przestrzeń.DOMYŚLNE_USTAWIENIA_LISTY_BUR.naStronie, fraza: grupa.fraza
            });
          } catch (błąd) {
            if (błąd.kod === "ANULOWANO") { raport.przerwano = true; break; }
            if (błąd.kod === "POLE_FILTRA_NIEZNALEZIONE") { throw błąd; }
            raport.grupy.push({ fraza: grupa.fraza, liczbaWierszy: 0, błąd: błąd.message });
            z.zgłoś({ typ: "błąd_grupy", fraza: grupa.fraza, komunikat: błąd.message });
            continue;
          }

          const wybór = przestrzeń.wybierzRekordyDoOdświeżenia(stanListy.wiersze, grupa, {
            dozwoloneStatusy: opcje.dozwoloneStatusy, przetworzoneNumery: przetworzone, tylkoZgodneZSemper: opcje.tylkoZgodneZSemper
          });
          const ostrzeżenia = [];
          if (stanListy.liczbaWszystkich && stanListy.liczbaWszystkich > stanListy.wiersze.length) {
            ostrzeżenia.push("Lista ma " + stanListy.liczbaWszystkich + " rekordów, a widocznych jest " + stanListy.wiersze.length + " (limit " + LIMIT_REKORDÓW_NA_STRONĘ_LISTY + " na stronę) — pozostałe pominięto.");
          }
          raport.grupy.push({ fraza: grupa.fraza, liczbaWierszy: stanListy.wiersze.length, doOdświeżenia: wybór.rekordy.length, ostrzeżenia: ostrzeżenia });
          wybór.pominięte.forEach(function zapamiętaj(wpis) { raport.pominięte.push({ fraza: grupa.fraza, numer: wpis.wiersz.numer, tytuł: wpis.wiersz.tytuł, powód: wpis.powód }); });

          for (let r = 0; r < wybór.rekordy.length; r += 1) {
            if (z.czyAnulowano()) { raport.przerwano = true; break; }
            if (opcje.limitRekordów > 0 && liczbaRekordów >= opcje.limitRekordów) { break; }
            const rekord = wybór.rekordy[r];
            z.zgłoś({ typ: "rekord_start", numer: rekord.numer, tytuł: rekord.tytuł, fraza: grupa.fraza });
            const wynik = await odświeżRekord(rekord, opcje);
            wynik.fraza = grupa.fraza;
            przetworzone.add(normalizuj(rekord.numer));
            raport.wyniki.push(wynik);
            liczbaRekordów += 1;
            z.zgłoś({ typ: "rekord", wynik: wynik });
            await z.zapiszRaport(raport);
            if (opcje.opóźnienieMs) { await z.opóźnij(opcje.opóźnienieMs); }
          }
          if (raport.przerwano) { break; }
        }
      } catch (błąd) {
        raport.błądKrytyczny = błąd && błąd.message || "Nieznany błąd.";
      }

      raport.koniec = new Date().toISOString();
      raport.podsumowanie = przestrzeń.podsumujRaportRefresh(raport.wyniki);
      await z.zapiszRaport(raport);
      z.zgłoś({ typ: "koniec", raport: raport });
      return raport;
    }

    return Object.freeze({ uruchom: uruchom, odświeżRekord: odświeżRekord, zapewnijFiltryListy: zapewnijFiltryListy });
  }

  async function przeanalizujKalendarzRefresh(sesja, zależności) {
    const { zmieńSesję, pobierzHtml, parsujHtml } = zależności;
    let kwalifikacja = sesja.kwalifikacja;
    const pobierz = async (faza, filtry) => {
      const zapytanie = przestrzeń.utwórzZapytanieKalendarzaSemper(filtry, sesja.zakres, sesja.filtry, faza);
      const wynik = await przestrzeń.pobierzWszystkieTerminyKalendarzaSemper({
        pobierzHtml, parsujHtml, url: zapytanie.adres.href, ustawione: zapytanie.ustawione
      });
      if (!wynik.kompletne) {
        const błąd = new Error(wynik.ostrzeżenia.join(" "));
        błąd.diagnostyka = { faza, statystyki: wynik.statystyki };
        throw błąd;
      }
      return wynik;
    };

    let wszystkie = [];
    let statystykiWszystkich = null;
    if (!kwalifikacja || kwalifikacja.tematy.length) {
      const adres = przestrzeń.ADRES_KALENDARZA_SEMPER;
      const filtry = parsujHtml(await pobierzHtml(adres), adres).filtry;
      if (!kwalifikacja) {
        const { terminy, statystyki } = await pobierz("potwierdzone", filtry);
        kwalifikacja = (await zmieńSesję("zakwalifikowano", {
          statystyki,
          terminy: terminy.filter((termin) => termin.potwierdzony !== false)
            .map((termin) => ({ ...termin, potwierdzony: true }))
        })).kwalifikacja;
      }

      if (kwalifikacja.tematy.length) {
        if (!sesja.kwalifikacja) { await zmieńSesję("pobieranie"); }
        const pobrane = await pobierz("wszystkie", filtry);
        wszystkie = pobrane.terminy;
        statystykiWszystkich = pobrane.statystyki;
        if (!sesja.filtry.tytuł) {
          const klucze = new Set(kwalifikacja.terminy.map(przestrzeń.kluczTerminuRefresh));
          wszystkie = wszystkie.map((termin) => termin.potwierdzony == null && termin.ofertaId
            ? { ...termin, potwierdzony: klucze.has(przestrzeń.kluczTerminuRefresh(termin)) } : termin);
        }
      }
    }

    await zmieńSesję("przygotuj");
    return zmieńSesję("zakończ", { terminy: wszystkie, statystyki: statystykiWszystkich });
  }

  przestrzeń.przeanalizujKalendarzRefresh = przeanalizujKalendarzRefresh;
  przestrzeń.utwórzOrkiestratorRefresh = utwórzOrkiestratorRefresh;
  globalny.BurAsystent = przestrzeń;
})(globalThis);
