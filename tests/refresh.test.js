(function testujRefresh() {
  const p = BurAsystent;

  function wierszKalendarza(klasa, daty, tytuł, miejsce) {
    return "<tr class=\"" + klasa + "\"><td>" + daty + "</td><td><a href=\"/szkolenie/1\" title=\"" + tytuł + "\"><span>" + tytuł + "</span></a></td><td>" + miejsce + "</td><td>2 dni</td><td>1 500 zł</td><td>Zapisz</td><td>x</td></tr>";
  }

  function dokumentKalendarza(wiersze, strony, liczba) {
    const linki = (strony || []).map(function link(numer) { return "<a title=\"Strona: " + numer + "\" href=\"?option=com_trainings&start=" + ((numer - 1) * 50) + "\">" + numer + "</a>"; }).join("");
    return new DOMParser().parseFromString("<body><p>Liczba szkoleń: " + liczba + "</p>\n<table>" + wiersze.join("") + "</table>" + linki + "</body>", "text/html");
  }

  test("Refresh: parser kalendarza SEMPER czyta terminy i paginację", function sprawdźParser() {
    const dokument = dokumentKalendarza([
      wierszKalendarza("bg1", "2026-12-02 2026-12-03", "Excel dla księgowych", "Warszawa"),
      wierszKalendarza("bg2", "2026-12-10", "Szkolenie – online", "Online"),
      "<tr class=\"bg1\"><td>śmieć</td></tr>"
    ], [2, 3], 3);
    const wynik = p.parsujStronęKalendarzaSemper(dokument, "https://www.szkolenia-semper.pl/");

    sprawdzRownosc(wynik.terminy.length, 2, "Parser powinien pominąć wiersze bez danych.");
    sprawdzRownosc(wynik.terminy[0].dataOd, "2026-12-02");
    sprawdzRownosc(wynik.terminy[0].dataDo, "2026-12-03");
    sprawdzRownosc(wynik.terminy[0].tytuł, "Excel dla księgowych");
    sprawdzRownosc(wynik.terminy[1].online, true, "Termin online powinien zostać rozpoznany.");
    sprawdzRownosc(wynik.strony.length, 2);
    sprawdzRownosc(wynik.liczbaSzkoleń, 3);
    sprawdzWarunek(wynik.terminy[0].url.startsWith("https://www.szkolenia-semper.pl/"), "Adres szkolenia powinien być bezwzględny.");
  });

  test("Refresh: pobieranie wszystkich stron kalendarza deduplikuje i ostrzega", function sprawdźPaginację() {
    const strony = {
      "https://start/": dokumentKalendarza([wierszKalendarza("bg1", "2026-12-02", "A", "Warszawa")], [2], 2),
      "https://start/?option=com_trainings&start=50": dokumentKalendarza([
        wierszKalendarza("bg1", "2026-12-02", "A", "Warszawa"),
        wierszKalendarza("bg2", "2026-12-05", "B", "Kraków")
      ], [2], 2)
    };
    return p.pobierzWszystkieTerminyKalendarzaSemper({
      url: "https://start/",
      pobierzHtml: function pobierz(url) { return Promise.resolve(url); },
      parsujHtml: function parsuj(url, adres) { return p.parsujStronęKalendarzaSemper(strony[url], adres); }
    }).then(function sprawdź(wynik) {
      sprawdzRownosc(wynik.terminy.length, 2, "Duplikat terminu powinien zostać usunięty.");
      sprawdzRownosc(wynik.liczbaStron, 2);
      sprawdzRownosc(wynik.ostrzeżenia.length, 0, "Liczba terminów zgadza się z deklaracją strony.");
    });
  });

  test("Refresh: zakres w Warszawie od dnia rozpoczęcia do końca następnego miesiąca", function sprawdźZakres() {
    const zakres = p.obliczZakresDatRefresh(new Date("2026-11-30T23:15:00Z"));
    sprawdzRownosc(zakres.tekstPola, "01-12-2026 - 31-01-2027");
    sprawdzRownosc(zakres.odIso, "2026-12-01");
    sprawdzRownosc(zakres.doIso, "2027-01-31");
    sprawdzRownosc(p.obliczZakresDatRefresh(new Date("2026-12-31T12:00Z")).tekstPola, "31-12-2026 - 31-01-2027");
    sprawdzRownosc(p.obliczZakresDatRefresh(new Date("2027-01-01T10:00Z")).doIso, "2027-02-28");
    sprawdzRownosc(p.obliczZakresDatRefresh(new Date("2028-01-15T10:00Z")).doIso, "2028-02-29");
    let odrzucono = false;
    try { p.utwórzZakresDatRefresh("2027-02-29", "2027-03-01"); } catch (błąd) { odrzucono = true; }
    sprawdzWarunek(odrzucono, "Nieistniejąca data powinna zostać odrzucona.");
  });

  function termin(tytuł, dataOd, potwierdzony, ofertaId, miejsce = "Warszawa", online = false) {
    return { tytuł, dataOd, dataDo: dataOd, potwierdzony, ofertaId, miejsce, online };
  }

  function zaplanuj(potwierdzone, wszystkie, zakres) {
    return p.zbudujPlanRefresh(p.zakwalifikujTematyRefresh(potwierdzone, zakres), wszystkie, zakres);
  }

  test("Refresh: krytyczny scenariusz A–D obejmuje 2 tematy i 6 terminów", function sprawdźPlan() {
    const zakres = p.utwórzZakresDatRefresh("2026-12-01", "2027-01-31");
    const dane = [
      termin("A", "2026-12-08", true, "1"), termin("A", "2026-12-15", false, "2"),
      termin("A", "2027-01-12", false, "3"), termin("A", "2027-01-25", true, "4"),
      termin("A", "2027-02-04", true, "5"), termin("B", "2026-12-10", false, "6"),
      termin("B", "2027-01-18", false, "7"), termin("C", "2026-12-14", true, "8"),
      termin("C", "2027-01-19", false, "9"), termin("D", "2026-12-09", false, "10"),
      termin("D", "2026-11-30", true, "11")
    ];
    const plan = zaplanuj(dane, dane, zakres);
    sprawdzRownosc(plan.grupy.map((grupa) => grupa.tytuł).join(","), "A,C");
    sprawdzRownosc(plan.podsumowanie.terminy, 6);
    sprawdzRownosc(plan.podsumowanie.potwierdzone, 3);
    sprawdzRownosc(plan.podsumowanie.niepotwierdzone, 3);
    sprawdzWarunek(!plan.grupy[0].terminy.some((wpis) => wpis.dataOd === "2027-02-04"));
  });

  test("Refresh: grupowanie zachowuje granice, warianty, tytuły i odrębne oferty", function sprawdźGrupowanie() {
    const zakres = p.utwórzZakresDatRefresh("2026-12-01", "2027-01-31");
    const pierwszy = termin("AI w budownictwie", zakres.odIso, true, "1");
    const dane = [
      pierwszy, pierwszy,
      termin("AI w budownictwie", zakres.odIso, null, "2", "Kraków"),
      termin("AI w budownictwie – online", zakres.odIso, false, "3", "Online", true),
      termin("AI w budownictwie", zakres.odIso, false, "4"),
      termin("AI w budownictwie", zakres.doIso, false, "5"),
      termin("AI w księgowości", zakres.odIso, false, "6"),
      termin("AI w ochronie środowiska", zakres.doIso, null, "7"),
      termin("AI w budownictwie.", zakres.doIso, false, "8")
    ];
    const plan = zaplanuj(dane, dane, zakres);
    sprawdzRownosc(plan.grupy.length, 1);
    sprawdzRownosc(plan.podsumowanie.terminy, 5);
    sprawdzRownosc(plan.podsumowanie.online, 1);
    sprawdzRownosc(plan.podsumowanie.stacjonarne, 4);
    sprawdzRownosc(plan.podsumowanie.oferty, 5);
    sprawdzRownosc(plan.niejednoznaczne.length, 1);
    sprawdzRownosc(plan.grupy[0].terminy[1].potwierdzony, null);
    sprawdzRownosc(plan.grupy[0].terminy.at(-1).dataOd, zakres.doIso);
    sprawdzRownosc(zaplanuj(dane.slice(2), dane, zakres).grupy.length, 0);
    let odrzucono = false;
    try { zaplanuj([pierwszy], dane.slice(2), zakres); } catch (błąd) { odrzucono = true; }
    sprawdzWarunek(odrzucono, "Brak kwalifikującego terminu oznacza niekompletną fazę drugą.");
  });

  test("Refresh: domyślnego „Nie” nie używa jako neutralnego statusu", function sprawdźNeutralnyFiltr() {
    function dokument(etykieta) {
      return new DOMParser().parseFromString('<form><select name="last"><option value="1">Tak</option><option value="0">Nie</option>'
        + (etykieta ? '<option value="wszystko">' + etykieta + '</option>' : '')
        + '</select><input name="name"><input name="df" type="date"><input name="dt" type="date"></form>', "text/html");
    }
    const zakres = p.utwórzZakresDatRefresh("2026-12-01", "2027-01-31");
    const opcje = { kategoria: "", tytuł: "Excel" };
    const bezNeutralnej = p.parsujStronęKalendarzaSemper(dokument("")).filtry;
    let odrzucono = false;
    try { p.utwórzZapytanieKalendarzaSemper(bezNeutralnej, zakres, opcje, "wszystkie"); } catch (błąd) { odrzucono = true; }
    sprawdzWarunek(odrzucono);
    const filtry = p.parsujStronęKalendarzaSemper(dokument("Wszystkie terminy")).filtry;
    const potwierdzone = p.utwórzZapytanieKalendarzaSemper(filtry, zakres, opcje, "potwierdzone");
    const wszystkie = p.utwórzZapytanieKalendarzaSemper(filtry, zakres, opcje, "wszystkie");
    sprawdzRownosc(potwierdzone.adres.searchParams.get("last"), "1");
    sprawdzRownosc(potwierdzone.adres.searchParams.get("name"), "Excel");
    sprawdzRownosc(wszystkie.adres.searchParams.get("last"), "wszystko");
    sprawdzRownosc(wszystkie.adres.searchParams.get("name"), "");
    sprawdzRownosc(wszystkie.adres.searchParams.get("dt"), zakres.doIso);
  });

  test("Refresh: rozróżnia brak szkoleń od niekompletnych wyników i awarii pobierania", async function sprawdźKompletność() {
    const parsujHtml = (html, url) => p.parsujStronęKalendarzaSemper(html, url);
    const pobierz = (dokument) => p.pobierzWszystkieTerminyKalendarzaSemper({ pobierzHtml: async () => dokument, parsujHtml });
    const pusty = await pobierz(dokumentKalendarza([], [], 0));
    const brakujące = await pobierz(dokumentKalendarza([], [], 1));
    sprawdzWarunek(pusty.kompletne && pusty.terminy.length === 0);
    sprawdzWarunek(!brakujące.kompletne && brakujące.ostrzeżenia.length > 0);
    let odrzucono = false;
    try {
      await p.pobierzWszystkieTerminyKalendarzaSemper({ pobierzHtml: async () => { throw new Error("HTTP 503"); }, parsujHtml });
    } catch (błąd) { odrzucono = błąd.message === "HTTP 503"; }
    sprawdzWarunek(odrzucono);
  });

  test("Refresh: koordynator serializuje zapisy, zatrzymuje starą próbę i odtwarza zakres", async function sprawdźKoordynator() {
    const klucz = p.KLUCZE_STORAGE.SESJA_REFRESH_BUR;
    const dane = { aktywnaSeriaOgloszenBur: { id: "seria" }, wybranyTerminSemperIndex: 5 };
    const storage = {
      pobierzLocal: async () => structuredClone(dane),
      zapiszAgregatLocal: async (nazwa, wartość) => { dane[nazwa] = structuredClone(wartość); }
    };
    let koordynator = p.utwórzKoordynatorRefresh(storage);
    const rozpoczęta = (await koordynator.obsłuż({ akcja: "rozpocznij", filtry: {
      ręczny: true, od: "2026-12-01", do: "2027-01-31"
    } })).sesja;
    const pierwsza = { id: rozpoczęta.id, próba: rozpoczęta.próba };
    const szkolenia = [termin("A", "2026-12-08", true, "1"), termin("A", "2026-12-10", false, "2")];
    await koordynator.obsłuż({ ...pierwsza, akcja: "zakwalifikowano", terminy: szkolenia });
    await koordynator.obsłuż({ ...pierwsza, akcja: "wstrzymaj" });
    koordynator = p.utwórzKoordynatorRefresh(storage);
    const wznowiona = (await koordynator.obsłuż({ ...pierwsza, akcja: "wznów" })).sesja;
    sprawdzRownosc(wznowiona.zakres.tekstPola, rozpoczęta.zakres.tekstPola);
    sprawdzRownosc(wznowiona.postęp, "wszystkie");
    const druga = { id: wznowiona.id, próba: wznowiona.próba };
    const [spóźniona, aktualna] = await Promise.allSettled([
      koordynator.obsłuż({ ...pierwsza, akcja: "błąd" }),
      koordynator.obsłuż({ ...druga, akcja: "przygotuj" })
    ]);
    sprawdzRownosc(spóźniona.status, "rejected");
    sprawdzRownosc(aktualna.status, "fulfilled");
    const gotowa = (await koordynator.obsłuż({ ...druga, akcja: "zakończ", terminy: szkolenia })).sesja;
    const [a, b] = gotowa.plan.grupy[0].terminy;
    await Promise.all([a, b].map((wpis) => koordynator.obsłuż({
      ...druga, akcja: "wyklucz", klucz: wpis.klucz, wykluczony: true
    })));
    sprawdzRownosc(dane[klucz].wykluczenia.length, 2);
    sprawdzRownosc(dane.aktywnaSeriaOgloszenBur.id, "seria");
    sprawdzRownosc(dane.wybranyTerminSemperIndex, 5);
    const nowa = (await koordynator.obsłuż({ akcja: "rozpocznij", filtry: rozpoczęta.filtry.ręczny
      ? { ręczny: true, od: rozpoczęta.zakres.odIso, do: rozpoczęta.zakres.doIso } : {} })).sesja;
    sprawdzWarunek(nowa.id !== gotowa.id);
    sprawdzRownosc(nowa.wykluczenia.length, 2);
  });

  test("Refresh: podstawa wpisu (nieaktualna) → aktualna wersja o tej samej nazwie", function sprawdźPodstawę() {
    const opcje = ["Wybierz", "(nieaktualna) Standard Usług Szkoleniowych 2.0", "Standard Usług Szkoleniowych 2.0", "Inny wpis"];
    const wynik = p.oceńPodstawęWpisu(opcje, "(nieaktualna) Standard Usług Szkoleniowych 2.0");
    sprawdzRownosc(wynik.potrzebnaZmiana, true);
    sprawdzRownosc(wynik.docelowy, "Standard Usług Szkoleniowych 2.0");
    sprawdzRownosc(p.oceńPodstawęWpisu(opcje, "Inny wpis").potrzebnaZmiana, false, "Aktualna podstawa nie wymaga zmiany.");
    sprawdzRownosc(p.oceńPodstawęWpisu(["(nieaktualna) X"], "(nieaktualna) X").kodBłędu, "BRAK_AKTUALNEJ_WERSJI");
    sprawdzRownosc(p.oceńPodstawęWpisu(["X", "x", "(nieaktualna) X"], "(nieaktualna) X").kodBłędu, "NIEJEDNOZNACZNA_AKTUALNA_WERSJA");
  });

  test("Refresh: klasyfikacja błędów rozpoznaje zablokowaną podstawę wpisu", function sprawdźBłędy() {
    const tylkoPodstawa = p.sklasyfikujBłędyFormularza(["Nie udało się zapisać usługi.", "Podstawa uzyskania wpisu do BUR jest zablokowana."]);
    sprawdzRownosc(tylkoPodstawa.podstawaZablokowana, true);
    sprawdzRownosc(tylkoPodstawa.inne.length, 0);
    const mieszane = p.sklasyfikujBłędyFormularza(["Podstawa uzyskania wpisu do BUR jest zablokowana.", "Pole Cena jest wymagane."]);
    sprawdzRownosc(mieszane.inne.length, 1);
    sprawdzRownosc(p.sklasyfikujBłędyFormularza([]).wszystkie.length, 0);
  });

  test("Refresh: dopasowanie wierszy BUR do terminów SEMPER (Zakopane +1 dzień, online)", function sprawdźDopasowanie() {
    const terminy = [
      { dataOd: "2026-12-02", miejsce: "Zakopane", online: false },
      { dataOd: "2026-12-10", miejsce: "Online", online: true }
    ];
    sprawdzWarunek(p.dopasujWierszBurDoTerminuSemper({ dataOd: "03-12-2026", miejscowość: "Zakopane" }, terminy), "Zakopane ma w BUR datę +1 dzień.");
    sprawdzWarunek(!p.dopasujWierszBurDoTerminuSemper({ dataOd: "03-12-2026", miejscowość: "Kraków" }, terminy), "Inne miasto nie powinno pasować.");
    sprawdzWarunek(p.dopasujWierszBurDoTerminuSemper({ dataOd: "10-12-2026", miejscowość: "" }, terminy), "Online bez miejscowości powinno pasować.");
  });

  test("Refresh: wybór rekordów respektuje status, duplikaty i brak linku edycji", function sprawdźWybór() {
    const grupa = { terminy: [{ dataOd: "2026-12-02", miejsce: "Warszawa", online: false }] };
    const wiersze = [
      { numer: "1", status: "Opublikowana", dataOd: "02-12-2026", miejscowość: "Warszawa", edytujUrl: "https://uslugirozwojowe.parp.gov.pl/e/1" },
      { numer: "2", status: "Nieopublikowana", dataOd: "02-12-2026", miejscowość: "Warszawa", edytujUrl: "https://uslugirozwojowe.parp.gov.pl/e/2" },
      { numer: "3", status: "Opublikowana", dataOd: "02-12-2026", miejscowość: "Warszawa", edytujUrl: "" },
      { numer: "4", status: "Opublikowana", dataOd: "09-12-2026", miejscowość: "Gdańsk", edytujUrl: "https://uslugirozwojowe.parp.gov.pl/e/4" }
    ];
    const wszystkie = p.wybierzRekordyDoOdświeżenia(wiersze, grupa, {});
    sprawdzRownosc(wszystkie.rekordy.map(function numer(r) { return r.numer; }).join(","), "1,4");
    const zgodne = p.wybierzRekordyDoOdświeżenia(wiersze, grupa, { tylkoZgodneZSemper: true });
    sprawdzRownosc(zgodne.rekordy.map(function numer(r) { return r.numer; }).join(","), "1");
    const bezPowtórek = p.wybierzRekordyDoOdświeżenia(wiersze, grupa, { przetworzoneNumery: new Set(["1"]) });
    sprawdzRownosc(bezPowtórek.rekordy.map(function numer(r) { return r.numer; }).join(","), "4");
  });

  function utwórzMockOrkiestratora(scenariusz) {
    const dziennik = [];
    const stanFiltrów = { dataOd: "", dataDo: "", sortowanie: "", naStronie: "", fraza: "" };
    const kom = p.KOMUNIKATY;
    const zależności = {
      pobierzKartęListy: function pobierz() { return Promise.resolve({ id: 1 }); },
      wyślijDoKarty: function wyślij(tabId, wiadomość) {
        dziennik.push(wiadomość.typ + (wiadomość.pole ? ":" + wiadomość.pole : ""));
        if (wiadomość.typ === kom.REFRESH_BUR_ODCZYTAJ_LISTĘ) {
          return Promise.resolve({ ok: true, wynik: { filtry: Object.assign({}, stanFiltrów), brakująceFiltry: [], wiersze: scenariusz.wiersze } });
        }
        if (wiadomość.typ === kom.REFRESH_BUR_USTAW_FILTR) {
          if (wiadomość.pole === "daty") {
            const części = wiadomość.wartość.split(" - ");
            stanFiltrów.dataOd = części[0]; stanFiltrów.dataDo = części[1];
          } else { stanFiltrów[wiadomość.pole] = wiadomość.wartość; }
          return Promise.resolve({ ok: true });
        }
        if (wiadomość.typ === kom.REFRESH_BUR_ODŚWIEŻ_FORMULARZ) { return Promise.resolve(scenariusz.odświeżenie(wiadomość, tabId)); }
        if (wiadomość.typ === kom.REFRESH_BUR_ODCZYTAJ_WYNIK_FORMULARZA) { return Promise.resolve(scenariusz.wynikFormularza(tabId)); }
        return Promise.resolve({ ok: true, wynik: {} });
      },
      zapewnijContentScript: function zapewnij() { return Promise.resolve(); },
      czekajNaKartęGotową: function czekaj() { return Promise.resolve(); },
      poczekajNaPrzeładowanie: function poczekaj(tabId, akcja) {
        return Promise.resolve(akcja()).then(function wynik(odpowiedź) { return { przeładowano: true, odpowiedźAkcji: odpowiedź }; });
      },
      otwórzKartęEdycji: function otwórz(url) { dziennik.push("otwórz:" + url); return Promise.resolve(100 + dziennik.length); },
      zamknijKartę: function zamknij() { dziennik.push("zamknij"); return Promise.resolve(); },
      opóźnij: function opóźnij() { return Promise.resolve(); },
      zgłoś: function zgłoś() {},
      czyAnulowano: function anulowano() { return false; },
      zapiszRaport: function zapisz() { return Promise.resolve(); }
    };
    return { zależności: zależności, dziennik: dziennik, stanFiltrów: stanFiltrów };
  }

  const planTestowy = {
    zakres: p.obliczZakresDatRefresh(new Date(2026, 10, 20)),
    grupy: [{ klucz: "excel", fraza: "Excel", terminy: [{ dataOd: "2026-12-02", miejsce: "Warszawa", online: false }], liczbaTerminów: 1 }]
  };
  const wierszTestowy = { numer: "55", tytuł: "Excel", status: "Opublikowana", dataOd: "02-12-2026", dataDo: "03-12-2026", miejscowość: "Warszawa", edytujUrl: "https://uslugirozwojowe.parp.gov.pl/usluga/usluga/edytuj?id=55" };

  test("Refresh: orkiestrator ustawia filtry w kolejności i zapisuje rekord po udanej publikacji", function sprawdźPrzepływ() {
    const mock = utwórzMockOrkiestratora({
      wiersze: [wierszTestowy],
      odświeżenie: function odśwież() { return { ok: true, wynik: { etap: "kliknięto", podstawa: "Standard" } }; },
      wynikFormularza: function wynik() { return { ok: true, wynik: { błędy: [], komunikatSukcesu: "Usługa zapisana", czyFormularzEdycji: false } }; }
    });
    return p.utwórzOrkiestratorRefresh(mock.zależności).uruchom(planTestowy, { opóźnienieMs: 0 }).then(function sprawdź(raport) {
      const filtry = mock.dziennik.filter(function filtr(wpis) { return wpis.indexOf(p.KOMUNIKATY.REFRESH_BUR_USTAW_FILTR + ":") === 0; });
      sprawdzRownosc(filtry.map(function pole(wpis) { return wpis.split(":")[1]; }).join(","), "daty,sortowanie,naStronie,fraza", "Kolejność ustawiania filtrów.");
      sprawdzRownosc(raport.wyniki.length, 1);
      sprawdzRownosc(raport.wyniki[0].status, "zapisano");
      sprawdzRownosc(raport.błądKrytyczny, "");
      sprawdzWarunek(mock.dziennik.indexOf("zamknij") !== -1, "Karta edycji powinna zostać zamknięta po sukcesie.");
    });
  });

  test("Refresh: orkiestrator ponawia zapis po błędzie zablokowanej podstawy, a inne błędy zostawia", function sprawdźPonowienie() {
    let wywołania = 0;
    const ponowienie = utwórzMockOrkiestratora({
      wiersze: [wierszTestowy],
      odświeżenie: function odśwież() { return { ok: true, wynik: { etap: "kliknięto", podstawa: "Standard" } }; },
      wynikFormularza: function wynik() {
        wywołania += 1;
        return { ok: true, wynik: wywołania === 1
          ? { błędy: ["Podstawa uzyskania wpisu do BUR jest zablokowana."], czyFormularzEdycji: true }
          : { błędy: [], komunikatSukcesu: "OK", czyFormularzEdycji: false } };
      }
    });
    return p.utwórzOrkiestratorRefresh(ponowienie.zależności).uruchom(planTestowy, { opóźnienieMs: 0 }).then(function sprawdź(raport) {
      sprawdzRownosc(raport.wyniki[0].status, "zapisano");
      sprawdzRownosc(raport.wyniki[0].próby, 2, "Powinna być jedna ponowna próba.");
      const inne = utwórzMockOrkiestratora({
        wiersze: [wierszTestowy],
        odświeżenie: function odśwież() { return { ok: true, wynik: { etap: "kliknięto" } }; },
        wynikFormularza: function wynik() { return { ok: true, wynik: { błędy: ["Pole Cena jest wymagane."], czyFormularzEdycji: true } }; }
      });
      return p.utwórzOrkiestratorRefresh(inne.zależności).uruchom(planTestowy, { opóźnienieMs: 0 }).then(function sprawdźInne(raport2) {
        sprawdzRownosc(raport2.wyniki[0].status, "błąd");
        sprawdzRownosc(raport2.wyniki[0].próby, 1, "Innych błędów nie wolno ponawiać automatycznie.");
        sprawdzWarunek(inne.dziennik.indexOf("zamknij") === -1, "Karta z błędem musi zostać otwarta do ręcznej poprawki.");
      });
    });
  });

  test("Refresh: tryb próbny nie publikuje i respektuje limit rekordów", function sprawdźPróbny() {
    const wiersze = [wierszTestowy, Object.assign({}, wierszTestowy, { numer: "56", edytujUrl: "https://uslugirozwojowe.parp.gov.pl/usluga/usluga/edytuj?id=56" })];
    const mock = utwórzMockOrkiestratora({
      wiersze: wiersze,
      odświeżenie: function odśwież(wiadomość) { return { ok: true, wynik: { etap: wiadomość.tylkoPróbnie ? "próbny" : "kliknięto", opis: "próbnie" } }; },
      wynikFormularza: function wynik() { throw new Error("W trybie próbnym nie wolno czytać wyniku publikacji."); }
    });
    return p.utwórzOrkiestratorRefresh(mock.zależności).uruchom(planTestowy, { opóźnienieMs: 0, tylkoPróbnie: true, limitRekordów: 1 }).then(function sprawdź(raport) {
      sprawdzRownosc(raport.wyniki.length, 1, "Limit rekordów.");
      sprawdzRownosc(raport.wyniki[0].status, "próbny");
    });
  });

  test("Refresh: brak pola filtra kończy przebieg błędem krytycznym z diagnostyką", function sprawdźBrakPola() {
    const mock = utwórzMockOrkiestratora({ wiersze: [] });
    const oryginał = mock.zależności.wyślijDoKarty;
    mock.zależności.wyślijDoKarty = function wyślij(tabId, wiadomość) {
      if (wiadomość.typ === p.KOMUNIKATY.REFRESH_BUR_ODCZYTAJ_LISTĘ) {
        return Promise.resolve({ ok: true, wynik: { filtry: {}, brakująceFiltry: ["daty"], wiersze: [] } });
      }
      return oryginał(tabId, wiadomość);
    };
    return p.utwórzOrkiestratorRefresh(mock.zależności).uruchom(planTestowy, { opóźnienieMs: 0 }).then(function sprawdź(raport) {
      sprawdzWarunek(/Diagnostyka/.test(raport.błądKrytyczny), "Błąd powinien kierować do diagnostyki DOM.");
      sprawdzRownosc(raport.wyniki.length, 0);
    });
  });

  test("Refresh: adres listy usług BUR jest rozpoznawany wyłącznie w domenie BUR", function sprawdźAdres() {
    sprawdzWarunek(p.czyAdresListyUsługBur("https://uslugirozwojowe.parp.gov.pl/usluga/usluga/lista?page=2"));
    sprawdzWarunek(!p.czyAdresListyUsługBur("https://evil.example/uslugirozwojowe.parp.gov.pl/usluga/usluga/lista"));
    sprawdzWarunek(!p.czyAdresListyUsługBur("http://uslugirozwojowe.parp.gov.pl.evil.pl/usluga/usluga/lista"));
  });

  test("Refresh: adapter odczytuje listę usług z syntetycznej tabeli", function sprawdźAdapterListy() {
    const dokument = new DOMParser().parseFromString(
      "<body><form><input name=\"UslugaSearch[tytul]\" placeholder=\"Tytuł usługi\"><input name=\"UslugaSearch[data_rozpoczecia]\"></form>"
      + "<table><thead><tr><th>Numer usługi</th><th>Tytuł usługi</th><th>Miejscowość</th><th>Data rozpoczęcia usługi</th><th>Data zakończenia usługi</th><th>Status usługi</th><th></th></tr></thead>"
      + "<tbody><tr><td>2026/11/55</td><td>Excel</td><td>Warszawa</td><td>02-12-2026</td><td>03-12-2026</td><td>Opublikowana</td><td><a title=\"Edycja usługi\" href=\"/usluga/usluga/edytuj?id=55\">E</a></td></tr></tbody></table>"
      + "<div class=\"summary\">1-1 z 1 rekordów</div></body>", "text/html");
    const odpowiedź = p.adapterBurRefresh.odczytajStanListy(dokument);
    sprawdzRownosc(odpowiedź.ok, true, "Odczyt listy: " + (odpowiedź.błąd || ""));
    const stan = odpowiedź.wynik;
    sprawdzRownosc(stan.wiersze.length, 1, "Adapter powinien znaleźć wiersz listy.");
    sprawdzRownosc(stan.wiersze[0].numer, "2026/11/55");
    sprawdzRownosc(stan.wiersze[0].status, "Opublikowana");
    sprawdzWarunek(/edytuj\?id=55/.test(stan.wiersze[0].edytujUrl), "Adapter powinien znaleźć link „Edycja usługi”.");
    sprawdzRownosc(stan.liczbaWszystkich, 1);
  });
})();
