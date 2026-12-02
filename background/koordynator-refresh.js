(function zarejestrujKoordynatorRefresh(globalny) {
  const przestrzeń = globalny.BurAsystent || {};

  function utwórzKoordynatorRefresh(storage = przestrzeń.storageApi) {
    const klucz = przestrzeń.KLUCZE_STORAGE.SESJA_REFRESH_BUR;
    let ostatniaOperacja = Promise.resolve();

    // Do storage trafia wyłącznie płaski zestaw liczników i krótkich komunikatów, bez treści stron.
    function ograniczStatystyki(statystyki) {
      if (!statystyki || typeof statystyki !== "object") { return null; }
      const liczba = (wartość) => Number.isFinite(wartość) ? wartość : null;
      return {
        liczbaStron: liczba(statystyki.liczbaStron), rekordyUnikalne: liczba(statystyki.rekordyUnikalne),
        zadeklarowanaLiczba: liczba(statystyki.zadeklarowanaLiczba), duplikaty: liczba(statystyki.duplikaty),
        nierozpoznaneWiersze: liczba(statystyki.nierozpoznaneWiersze), błędyPaginacji: liczba(statystyki.błędyPaginacji),
        potwierdzone: liczba(statystyki.potwierdzone), niepotwierdzone: liczba(statystyki.niepotwierdzone),
        statusNieznany: liczba(statystyki.statusNieznany),
        ostrzeżenia: (Array.isArray(statystyki.ostrzeżenia) ? statystyki.ostrzeżenia : []).slice(0, 10)
          .map((tekst) => String(tekst).slice(0, 300))
      };
    }

    function rozpocznij(wiadomość, poprzednia) {
      const opcje = wiadomość.filtry || {};
      const zakres = opcje.ręczny
        ? przestrzeń.utwórzZakresDatRefresh(opcje.od, opcje.do)
        : przestrzeń.obliczZakresDatRefresh();
      const filtry = {
        ręczny: opcje.ręczny === true,
        kategoria: String(opcje.kategoria || "").trim().slice(0, 200),
        etykietaKategorii: String(opcje.etykietaKategorii || "").trim().slice(0, 200),
        tytuł: String(opcje.tytuł || "").trim().slice(0, 250)
      };
      return {
        id: globalny.crypto.randomUUID(), próba: 1, zakres, filtry, status: "skanowanie", diagnostyka: {},
        postęp: "potwierdzone", plan: null, kwalifikacja: null, błędy: [], wynikiBur: {},
        wykluczenia: poprzednia?.filtry.kategoria === filtry.kategoria ? poprzednia.wykluczenia : [],
        rozpoczęto: new Date().toISOString()
      };
    }

    function zastosuj(sesja, wiadomość) {
      if (wiadomość.akcja === "rozpocznij") { return rozpocznij(wiadomość, sesja); }
      if (!sesja || sesja.id !== wiadomość.id) {
        throw new Error("Sesja Refreshu się zmieniła. Przejrzyj aktualny stan.");
      }

      if (wiadomość.akcja === "wznów") {
        if (sesja.status === "gotowa") { throw new Error("Analiza jest zakończona."); }
        return { ...sesja, próba: sesja.próba + 1, status: "skanowanie",
          postęp: sesja.kwalifikacja?.tematy.length ? "wszystkie" : sesja.kwalifikacja ? "tematy" : "potwierdzone" };
      }
      if (wiadomość.akcja === "wstrzymaj") {
        return sesja.status === "skanowanie" && wiadomość.próba === sesja.próba
          ? { ...sesja, status: "wstrzymana" } : sesja;
      }
      if (wiadomość.akcja === "wyklucz") {
        if (sesja.status !== "gotowa" || !sesja.plan.grupy.some((grupa) =>
          grupa.klucz === wiadomość.klucz || grupa.terminy.some((termin) => termin.klucz === wiadomość.klucz))) {
          throw new Error("Brak tego wpisu w aktualnej kolejce Refresh.");
        }
        const wykluczenia = new Set(sesja.wykluczenia);
        if (wiadomość.wykluczony === true) { wykluczenia.add(wiadomość.klucz); }
        else { wykluczenia.delete(wiadomość.klucz); }
        return { ...sesja, wykluczenia: [...wykluczenia] };
      }
      if (wiadomość.akcja === "zapiszWynikBur") {
        if (sesja.status !== "gotowa" || !Array.isArray(wiadomość.wiersze)) {
          throw new Error("Najpierw zakończ analizę SEMPER.");
        }
        return { ...sesja, wynikiBur: przestrzeń.dopasujKolejkęRefreshDoBur(sesja, wiadomość.wiersze) };
      }

      if (sesja.status !== "skanowanie" || sesja.próba !== wiadomość.próba) {
        throw new Error("Ta próba analizy Refresh już się zakończyła.");
      }
      if (wiadomość.akcja === "błąd") {
        return { ...sesja, status: "błąd",
          błędy: [...sesja.błędy, { faza: sesja.postęp, opis: String(wiadomość.błąd || "Błąd analizy SEMPER.") }],
          diagnostyka: wiadomość.diagnostyka?.faza
            ? { ...sesja.diagnostyka, [wiadomość.diagnostyka.faza === "potwierdzone" ? "potwierdzone" : "wszystkie"]:
              ograniczStatystyki(wiadomość.diagnostyka.statystyki) } : sesja.diagnostyka };
      }
      if (wiadomość.akcja === "zakwalifikowano" && sesja.postęp === "potwierdzone") {
        const kwalifikacja = przestrzeń.zakwalifikujTematyRefresh(wiadomość.terminy, sesja.zakres, sesja.filtry.tytuł);
        return { ...sesja, kwalifikacja, postęp: "tematy",
          diagnostyka: { ...sesja.diagnostyka, potwierdzone: ograniczStatystyki(wiadomość.statystyki) } };
      }
      if (wiadomość.akcja === "pobieranie" && sesja.postęp === "tematy") {
        return { ...sesja, postęp: "wszystkie" };
      }
      if (wiadomość.akcja === "przygotuj" && (sesja.postęp === "wszystkie" || sesja.postęp === "tematy")) {
        return { ...sesja, postęp: "przygotowanie" };
      }
      if (wiadomość.akcja === "zakończ" && sesja.postęp === "przygotowanie") {
        const plan = przestrzeń.zbudujPlanRefresh(sesja.kwalifikacja, wiadomość.terminy, sesja.zakres);
        const klucze = new Set(plan.grupy.flatMap((grupa) => [grupa.klucz, ...grupa.terminy.map((termin) => termin.klucz)]));
        return { ...sesja, plan, kwalifikacja: null, status: "gotowa", postęp: "zakończono",
          diagnostyka: { ...sesja.diagnostyka, wszystkie: ograniczStatystyki(wiadomość.statystyki) },
          wykluczenia: sesja.wykluczenia.filter((wpis) => klucze.has(wpis)) };
      }
      throw new Error("Operacja Refresh nie pasuje do aktualnego etapu.");
    }

    function obsłuż(wiadomość) {
      const operacja = ostatniaOperacja.then(async () => {
        const dane = await storage.pobierzLocal([klucz]);
        const poprzednia = dane[klucz] || null;
        const sesja = zastosuj(poprzednia, wiadomość);
        if (sesja !== poprzednia) {
          sesja.wersja = (poprzednia?.wersja || 0) + 1;
          await storage.zapiszAgregatLocal(klucz, sesja);
        }
        return { ok: true, sesja };
      });
      ostatniaOperacja = operacja.catch(() => {});
      return operacja;
    }

    return Object.freeze({ obsłuż });
  }

  przestrzeń.utwórzKoordynatorRefresh = utwórzKoordynatorRefresh;
})(globalThis);
