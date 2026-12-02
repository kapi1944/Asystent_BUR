(function testujRefreshProdukcja() {
  const p = BurAsystent;
  const BAZA = "https://www.szkolenia-semper.pl/";
  let fixture = null;

  async function pobierzFixture() {
    if (!fixture) {
      // Fragmenty prawdziwego HTML kalendarza SEMPER pobrane 2026-12-02 (formularz, wiersze, paginacja).
      fixture = await fetch("fixtures/semper-kalendarz-produkcyjny.html").then((odpowiedź) => odpowiedź.text());
    }
    return new DOMParser().parseFromString(fixture, "text/html");
  }

  test("Refresh produkcja: parser czyta fragmenty prawdziwego HTML kalendarza SEMPER", async function sprawdźProdukcyjnyHtml() {
    const wynik = p.parsujStronęKalendarzaSemper(await pobierzFixture(), BAZA);
    const filtry = wynik.filtry;
    sprawdzRownosc(filtry.potwierdzone, "1", "„Tak” ma wartość 1.");
    sprawdzRownosc(filtry.neutralne, "", "Neutralna opcja „Dowolne” ma pustą wartość.");
    sprawdzRownosc(filtry.kategorie.nazwa, "category[]", "Pole kategorii nazywa się category[] i jest wielokrotne.");
    sprawdzWarunek(filtry.kategorie.opcje.length > 30 && filtry.kategorie.opcje.some((opcja) => opcja.wartość === "6"));
    sprawdzRownosc(wynik.liczbaSzkoleń, 143);
    sprawdzRownosc(wynik.strony.map((strona) => strona.numer).join(","), "1,2,3", "Paginacja: numery stron z atrybutu title.");
    sprawdzRownosc(wynik.niewczytaneWiersze, 0);
    sprawdzRownosc(wynik.terminy.length, 3);
    const [online, stacjonarny] = wynik.terminy;
    sprawdzRownosc(wynik.terminy.filter((termin) => termin.ofertaId === "333").length, 2);
    sprawdzWarunek(wynik.terminy.every((termin) => termin.potwierdzony === true), "Znacznik div.gw oznacza ostatnie wolne miejsca.");
    sprawdzWarunek(online.url.includes("/component/trainings/details/") && online.dataOd && online.dataDo);
    const [pierwszy, drugi] = wynik.terminy.filter((termin) => termin.ofertaId === "333");
    sprawdzWarunek(pierwszy.online !== drugi.online || pierwszy.miejsce !== drugi.miejsce, "Warianty tej samej oferty różnią się trybem lub miejscem.");
    sprawdzWarunek(p.kluczTerminuRefresh(pierwszy) !== p.kluczTerminuRefresh(drugi), "Warianty tej samej oferty mają różne klucze.");
    sprawdzWarunek(stacjonarny, "Brak drugiego wiersza.");
  });

  test("Refresh produkcja: zapytania SEMPER używają rzeczywistych nazw pól i neutralnej wartości pustej", async function sprawdźZapytania() {
    const filtry = p.parsujStronęKalendarzaSemper(await pobierzFixture(), BAZA).filtry;
    const zakres = p.utwórzZakresDatRefresh("2026-12-02", "2027-01-31");
    const a = p.utwórzZapytanieKalendarzaSemper(filtry, zakres, { kategoria: "6", tytuł: "Excel" }, "potwierdzone").adres.searchParams;
    const b = p.utwórzZapytanieKalendarzaSemper(filtry, zakres, { kategoria: "6", tytuł: "Excel" }, "wszystkie").adres.searchParams;
    sprawdzRownosc(a.get("last"), "1");
    sprawdzRownosc(b.get("last"), "", "Faza B używa opcji „Dowolne” o pustej wartości.");
    for (const parametry of [a, b]) {
      sprawdzRownosc(parametry.get("df"), "2026-12-02", "Format daty jQuery yy-mm-dd to ISO.");
      sprawdzRownosc(parametry.get("dt"), "2027-01-31");
      sprawdzRownosc(parametry.get("category[]"), "6");
    }
    sprawdzRownosc(a.get("name"), "Excel");
    sprawdzRownosc(b.get("name"), "", "Tytuł ogranicza tylko fazę kwalifikacji.");
  });

  // Symulacja serwera SEMPER w formacie zgodnym z produkcją (2 wiersze na stronę).
  const WIERSZE = [
    ["Excel dla księgowych", "2026-12-10", "Warszawa", true, "10"],
    ["Excel dla księgowych", "2027-01-15", "Kraków", false, "10"],
    ["Excel dla księgowych – online", "2026-12-10", "Szkolenie online", false, "10"],
    ["Excel dla księgowych", "2026-11-30", "Warszawa", true, "10"],
    ["Word dla księgowych", "2026-12-12", "Warszawa", false, "20"],
    ["Excel dla księgowych zaawansowany", "2026-12-20", "Poznań", true, "30"],
    ["Prawo pracy", "2026-12-31", "Warszawa", true, "40"],
    ["Prawo pracy", "2026-12-31", "Gdańsk", false, "40"],
    ["Prawo pracy", "2027-01-31", "Poznań", false, "40"],
    ["Prawo pracy", "2027-02-01", "Poznań", false, "40"]
  ].map(([tytuł, data, miejsce, ostatnie, id]) => ({ tytuł, data, miejsce, ostatnie, id }));

  function serwerSemper(opcje = {}) {
    const żądania = [];
    const filtrujPoZakresie = (wiersz, od, doDaty) => wiersz.data >= od && wiersz.data <= doDaty;
    function html(adres) {
      const url = new URL(adres);
      żądania.push(url);
      const parametry = url.searchParams;
      const wiersze = WIERSZE.filter((wiersz) => (parametry.get("last") !== "1" || wiersz.ostatnie)
        && (opcje.wyciekDaty && parametry.get("last") !== "1" ? true : filtrujPoZakresie(wiersz, parametry.get("df"), parametry.get("dt")))
        && (!parametry.get("name") || wiersz.tytuł.includes(parametry.get("name"))));
      const strona = Number(parametry.get("start") || 1);
      const naStronie = wiersze.slice((strona - 1) * 2, strona * 2);
      const liczbaStron = Math.max(1, Math.ceil(wiersze.length / 2));
      const strony = Array.from({ length: opcje.bezPaginacji ? 1 : liczbaStron }, (_, indeks) => '<a href="https://www.szkolenia-semper.pl/index.php?name=&last=1&option=com_trainings'
        + (indeks ? "&start=" + (indeks + 1) : "") + '" title="Strona: ' + (indeks + 1) + '">' + (indeks + 1) + "</a>").join("");
      return '<html><body><form method="get" action="https://www.szkolenia-semper.pl/index.php" class="wyszukaj">'
        + '<input name="option" type="hidden" value="com_trainings"><input id="nazwa" name="name" value="' + (parametry.get("name") || "") + '">'
        + '<label for="category">Kategoria:</label><select name="category[]" id="category" multiple><option value="6">administracja</option><option value="7">HR</option></select>'
        + '<select name="last" id="last"><option value="">Dowolne&nbsp;</option><option value="1"' + (parametry.get("last") === "1" ? " selected" : "") + '>Tak&nbsp;</option></select>'
        + '<input id="czas11" name="df" placeholder="Dowolna" value="' + parametry.get("df") + '"><input id="czas22" name="dt" placeholder="Dowolna" value="' + parametry.get("dt") + '"></form>'
        + '<div>Liczba szkoleń: <strong>' + (wiersze.length + (opcje.błędnyLicznik || 0)) + '</strong></div><table>'
        + naStronie.map((wiersz, indeks) => '<tr class="bg' + (indeks % 2 + 1) + '"><td class="no_warp center">od: ' + wiersz.data + "<br />do: " + wiersz.data
          + (wiersz.ostatnie ? '<br /><div class="gw">OSTATNIE<br />WOLNE MIEJSCA</div>' : "") + '</td><td><a href="https://www.szkolenia-semper.pl/component/trainings/details/szkolenie,'
          + wiersz.id + '.html" title="' + wiersz.tytuł + '">' + wiersz.tytuł + "</a></td><td>" + wiersz.miejsce + "</td><td>2 dni<br />(12 h)</td><td>1490 zł/netto</td><td>PDF</td><td>Formularz</td></tr>").join("")
        + '</table><table class="nums"><tr><td>' + strony + "</td></tr></table></body></html>";
    }
    return { html: async (adres) => html(adres), żądania };
  }

  async function uruchomAnalizę(serwer, filtry = { kategoria: "", tytuł: "" }) {
    const klucz = p.KLUCZE_STORAGE.SESJA_REFRESH_BUR;
    const dane = {};
    const koordynator = p.utwórzKoordynatorRefresh({
      pobierzLocal: async () => structuredClone(dane),
      zapiszAgregatLocal: async (nazwa, wartość) => { dane[nazwa] = structuredClone(wartość); }
    });
    const sesja = (await koordynator.obsłuż({ akcja: "rozpocznij", filtry: { ręczny: true, od: "2026-12-01", do: "2027-01-31", ...filtry } })).sesja;
    const identyfikator = { id: sesja.id, próba: sesja.próba };
    const zmieńSesję = async (akcja, dodatkowe) => (await koordynator.obsłuż({ ...identyfikator, akcja, ...dodatkowe })).sesja;
    const parsujHtml = (tekst, url) => p.parsujStronęKalendarzaSemper(new DOMParser().parseFromString(tekst, "text/html"), url);
    let błąd = null;
    try { await p.przeanalizujKalendarzRefresh(sesja, { pobierzHtml: serwer.html, parsujHtml, zmieńSesję }); }
    catch (wyjątek) {
      błąd = wyjątek;
      await zmieńSesję("błąd", { błąd: wyjątek.message, diagnostyka: wyjątek.diagnostyka });
    }
    return { sesja: dane[klucz], błąd, serwer };
  }

  test("Refresh produkcja: dwie fazy z paginacją, wariantami, miejscowościami i granicami zakresu", async function sprawdźDwieFazy() {
    const serwer = serwerSemper({ wyciekDaty: true });
    const { sesja, błąd } = await uruchomAnalizę(serwer);
    sprawdzRownosc(błąd, null, błąd && błąd.message);
    sprawdzRownosc(sesja.status, "gotowa");
    const tytuły = sesja.plan.grupy.map((grupa) => grupa.tytuł).sort();
    sprawdzRownosc(tytuły.join("|"), "Excel dla księgowych|Excel dla księgowych zaawansowany|Prawo pracy",
      "Temat z samymi niepotwierdzonymi terminami (Word) i temat poza zakresem nie wchodzą do planu; podobny tytuł jest osobnym tematem.");
    const podsumowanie = sesja.plan.podsumowanie;
    sprawdzRownosc(podsumowanie.potwierdzone, 3, "Potwierdzone terminy tematów zakwalifikowanych.");
    sprawdzRownosc(podsumowanie.niepotwierdzone, 4, "Niepotwierdzone terminy zakwalifikowanych tematów są zachowane (także 2027-01-31).");
    sprawdzRownosc(podsumowanie.terminy, 7);
    const prawo = sesja.plan.grupy.find((grupa) => grupa.tytuł === "Prawo pracy");
    sprawdzRownosc(prawo.terminy.filter((termin) => termin.dataOd === "2026-12-31").length, 2, "Ta sama data w dwóch miejscowościach to dwa terminy.");
    sprawdzWarunek(!prawo.terminy.some((termin) => termin.dataOd === "2027-02-01"), "Termin spoza zakresu jest wykluczony.");
    const excel = sesja.plan.grupy.find((grupa) => grupa.tytuł === "Excel dla księgowych");
    sprawdzWarunek(!excel.terminy.some((termin) => termin.dataOd === "2026-11-30"), "Termin sprzed zakresu jest wykluczony nawet gdy serwer go zwróci.");
    sprawdzRownosc(excel.terminy.length, 3, "Wariant online jest terminem tego samego tematu.");

    const fazaA = serwer.żądania.filter((url) => url.searchParams.get("last") === "1");
    const fazaB = serwer.żądania.filter((url) => url.searchParams.get("last") === "");
    sprawdzWarunek(fazaA.length >= 2 && fazaB.length >= 3, "Obie fazy pobierają wszystkie strony.");
    sprawdzWarunek(serwer.żądania.every((url) => url.searchParams.get("df") === "2026-12-01" && url.searchParams.get("dt") === "2027-01-31" || !url.searchParams.get("df")),
      "Obie fazy zachowują identyczny zakres.");
    sprawdzRownosc(sesja.diagnostyka.potwierdzone.rekordyUnikalne, 3, "Statystyki fazy A zapisane w sesji.");
    sprawdzRownosc(sesja.diagnostyka.wszystkie.duplikaty, 0);
    sprawdzWarunek(sesja.diagnostyka.wszystkie.liczbaStron >= 3);
  });

  test("Refresh produkcja: niezgodny licznik i niekompletna paginacja nie dają kompletnego wyniku", async function sprawdźNiekompletne() {
    for (const opcje of [{ błędnyLicznik: 1 }, { bezPaginacji: true }]) {
      const { sesja, błąd } = await uruchomAnalizę(serwerSemper(opcje));
      sprawdzWarunek(błąd, "Analiza powinna zostać przerwana.");
      sprawdzRownosc(sesja.status, "błąd");
      sprawdzRownosc(sesja.plan, null, "Częściowe dane nie tworzą planu.");
      sprawdzRownosc(sesja.diagnostyka.potwierdzone.zadeklarowanaLiczba !== undefined, true, "Statystyki błędnej fazy są zapisane do raportu.");
    }
  });

  test("Refresh produkcja: brak neutralnej opcji formularza przerywa fazę B bez planu", async function sprawdźBrakNeutralnej() {
    const serwer = serwerSemper();
    const html = serwer.html;
    serwer.html = async (adres) => (await html(adres)).replace('<option value="">Dowolne&nbsp;</option>', "");
    const { sesja, błąd } = await uruchomAnalizę(serwer);
    sprawdzWarunek(błąd && /neutraln/i.test(błąd.message), błąd && błąd.message);
    sprawdzRownosc(sesja.plan, null);
  });

  test("Refresh produkcja: raport diagnostyczny anonimizuje HTML i raportuje rozbieżności", async function sprawdźRaport() {
    const html = '<form><input type="text" name="poczta" value="jan.kowalski@example.com"><a href="/x?token=ABC123&amp;a=1" data-url="c2VjcmV0">tel 600 700 800 pesel 90010112345</a><script>var klucz="x"</script></form>';
    const czysty = p.zanonimizujHtmlDiagnostyczny(html);
    for (const zakazane of ["jan.kowalski", "ABC123", "c2VjcmV0", "600 700 800", "90010112345", "var klucz"]) {
      sprawdzWarunek(!czysty.includes(zakazane), "Raport nie powinien zawierać: " + zakazane);
    }

    const dokument = await pobierzFixture();
    const próba = p.zbierzPróbkęKalendarzaSemper(dokument, p.parsujStronęKalendarzaSemper(dokument, BAZA), BAZA);
    sprawdzRownosc(próba.najwyższaStronaPaginacji, 3);
    sprawdzWarunek(próba.fragmenty.formularz && próba.fragmenty.pierwszyWiersz && próba.fragmenty.paginacja, "Raport zawiera fragmenty HTML.");
    const sesja = { status: "gotowa", postęp: "zakończono", próba: 1, zakres: { tekstPola: "x", odIso: "2026-12-01", doIso: "2027-01-31" },
      filtry: { kategoria: "6", etykietaKategorii: "administracja", tytuł: "" }, błędy: [],
      plan: { podsumowanie: { tematy: 2, terminy: 5, potwierdzone: 2, niepotwierdzone: 3 } },
      diagnostyka: { potwierdzone: { liczbaStron: 1, rekordyUnikalne: 2, zadeklarowanaLiczba: 2, duplikaty: 1, nierozpoznaneWiersze: 1, błędyPaginacji: 0 },
        wszystkie: { liczbaStron: 3, rekordyUnikalne: 5, zadeklarowanaLiczba: 6, duplikaty: 0, nierozpoznaneWiersze: 0, błędyPaginacji: 0, potwierdzone: 3 } } };
    const { raport, tekst } = p.zbudujRaportDiagnostycznyRefresh({ wersja: "0.1.0", sesja, próbySemper: { potwierdzone: próba },
      adresKarty: "https://uslugirozwojowe.parp.gov.pl/usluga/usluga/lista?token=SEKRET", profil: { profilId: "semper" } });
    sprawdzRownosc(raport.wersjaRozszerzenia, "0.1.0");
    sprawdzRownosc(raport.aktywnaKarta.typStrony, "BUR: lista „Moje usługi”");
    sprawdzRownosc(raport.liczby.duplikaty.potwierdzone, 1);
    sprawdzRownosc(raport.liczby.zakwalifikowaneTematy, 2);
    sprawdzWarunek(raport.rozbieżnościLicznikow.some((wpis) => /licznik SEMPER 6/.test(wpis)), "Rozbieżność licznika 6 ≠ 5.");
    sprawdzWarunek(raport.rozbieżnościLicznikow.some((wpis) => /Faza B ma 3/.test(wpis)), "Rozbieżność fazy A i B.");
    sprawdzWarunek(raport.nierozpoznaneElementy.some((wpis) => /wiersze bez dat/.test(wpis)));
    sprawdzWarunek(!tekst.includes("SEKRET"), "Raport nie zawiera parametrów adresu karty.");
  });
})();
