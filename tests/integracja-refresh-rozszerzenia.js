const { resolve } = require("node:path");

const OFERTY = [
  ["A", "2026-12-08", true, "Warszawa"],
  ["A", "2026-12-15", false, "Online"],
  ["A", "2027-01-12", false, "Kraków"],
  ["A", "2027-01-25", true, "Warszawa"],
  ["A", "2027-02-04", true, "Warszawa"],
  ["B", "2026-12-10", false, "Warszawa"],
  ["B", "2027-01-18", false, "Warszawa"],
  ["C", "2026-12-14", true, "Warszawa"],
  ["C", "2027-01-19", false, "Warszawa"],
  ["D", "2026-12-09", false, "Warszawa"],
  ["D", "2026-11-30", true, "Warszawa"]
];

function koduj(tekst) {
  return String(tekst).replace(/[&"<>]/g, (znak) => ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[znak]);
}

function kalendarz(url) {
  const opcje = url.searchParams;
  const od = opcje.get("df") || "";
  const doDaty = opcje.get("dt") || "";
  const tytuł = opcje.get("name") || "";
  const status = opcje.get("last");
  const kategoria = opcje.get("category") || "";
  const wszystkie = OFERTY.map((oferta, indeks) => [...oferta, indeks + 1])
    .filter(([nazwa, data, potwierdzony]) => (status === "a" || potwierdzony)
      && (!tytuł || nazwa.toLowerCase().includes(tytuł.toLowerCase())));
  const odStrony = Number(opcje.get("start") || 0);
  const rozmiarStrony = 4;
  const zaznacz = (wartość, aktualna) => wartość === aktualna ? " selected" : "";
  const wiersze = wszystkie.slice(odStrony, odStrony + rozmiarStrony).map(([nazwa, data, potwierdzony, miejsce, id]) =>
    '<tr class="bg1"><td>' + data + '</td><td><a href="/component/trainings/details/szkolenie,' + id
    + '.html" title="' + nazwa + '">' + nazwa + '</a></td><td>' + miejsce + '</td><td>1 dzień</td><td>500 zł</td><td>'
    + (potwierdzony ? "Potwierdzony" : "Niepotwierdzony") + '</td></tr>');
  const strony = Array.from({ length: Math.ceil(wszystkie.length / rozmiarStrony) }, (_, indeks) =>
    '<a title="Strona: ' + (indeks + 1) + '" href="?option=com_trainings&amp;start='
      + indeks * rozmiarStrony + '">' + (indeks + 1) + '</a>');
  return '<!doctype html><meta charset="utf-8"><form><label>Ostatnie miejsca <select name="last">'
    + '<option value="1"' + zaznacz("1", status) + '>Tak</option><option value="0">Nie</option>'
    + '<option value="a"' + zaznacz("a", status) + '>Wszystkie</option></select></label>'
    + '<label>Kategoria <select name="category"><option value="">Wszystkie kategorie</option>'
    + '<option value="biuro"' + zaznacz("biuro", kategoria) + '>Biuro</option></select></label>'
    + '<input name="name" value="' + koduj(tytuł) + '"><input type="date" name="df" value="' + koduj(od) + '">'
    + '<input type="date" name="dt" value="' + koduj(doDaty) + '"></form><p>Liczba szkoleń: ' + wszystkie.length
    + '</p><table>' + wiersze.join("") + '</table>' + strony.join("");
}

function listaBur(profil) {
  const nazwa = profil === "semper" ? "SEMPER" : "MIĘDZYNARODOWY INSTYTUT SZKOLEŃ SPECJALISTYCZNYCH IIST PARAG KESARIA";
  return '<!doctype html><meta charset="utf-8"><title>Fixture listy BUR</title><header><h1>' + nazwa
    + '</h1></header><table><tr><th>Numer usługi</th><th>Tytuł usługi</th><th>Miejscowość</th>'
    + '<th>Data rozpoczęcia</th><th>Data zakończenia</th><th>Status usługi</th></tr>'
    + '<tr><td>BUR/123</td><td>A</td><td>Warszawa</td><td>08-12-2026</td><td>08-12-2026</td><td>Opublikowana</td></tr></table>';
}

async function odpowiedz(karta, requestId, html, responseCode = 200) {
  return karta.wyślij("Fetch.fulfillRequest", {
    requestId, responseCode, responseHeaders: [
      { name: "Content-Type", value: "text/html; charset=utf-8" },
      { name: "Access-Control-Allow-Origin", value: "*" }
    ],
    body: Buffer.from(html).toString("base64")
  });
}

function sprawdź(warunek, komunikat) {
  if (!warunek) { throw new Error(komunikat); }
}

async function sprawdźRozszerzenie(devTools, poczekaj) {
  const { id } = await devTools.polecenie("Extensions.loadUnpacked", { path: resolve(__dirname, "..") });
  const adresPanelu = "chrome-extension://" + id + "/panel/panel.html";
  const stan = "chrome.storage.local.get('sesjaRefreshBur').then(d => d.sesjaRefreshBur)";
  const tekstStatusu = "document.querySelector('[data-refresh=status]')?.textContent";
  let tryb = "błąd";
  let wstrzymanoŻądanie = false;
  const zapytania = [];

  async function otwórzPanel() {
    const karta = await devTools.karta();
    await karta.wyślij("Fetch.enable", { patterns: [{ urlPattern: "https://www.szkolenia-semper.pl/*" }] });
    karta.nasłuchuj("Fetch.requestPaused", async ({ requestId, request }) => {
      const url = new URL(request.url);
      const faza = !url.searchParams.get("df") ? "formularz" : url.searchParams.get("last") === "1" ? "potwierdzone" : "wszystkie";
      zapytania.push({ faza, url });
      if (tryb === "błąd" && faza === "potwierdzone") { await odpowiedz(karta, requestId, "", 503); return; }
      if (tryb === "czekaj" && faza === "wszystkie") { wstrzymanoŻądanie = true; return; }
      await odpowiedz(karta, requestId, kalendarz(url));
    });
    await karta.przejdź(adresPanelu);
    await poczekaj(() => karta.odczytaj("document.querySelector('[data-refresh=analizuj]')?.disabled === false"),
      async () => "Panel Refresh nie jest gotowy. " + await karta.odczytaj(tekstStatusu));
    await karta.odczytaj("document.querySelector('[data-feature-przycisk=refresh]').click()");
    return karta;
  }

  async function kliknij(karta, nazwa) {
    const wyrażenie = "document.querySelector('[data-refresh=" + nazwa + "]')";
    await poczekaj(() => karta.odczytaj(wyrażenie + "?.hidden === false && !" + wyrażenie + ".disabled"),
      async () => "Przycisk " + nazwa + " niedostępny. " + await karta.odczytaj(tekstStatusu));
    return karta.odczytaj(wyrażenie + ".click()");
  }

  async function czekajNaStan(karta, oczekiwany) {
    return poczekaj(async () => {
      const sesja = await karta.odczytaj(stan);
      return sesja?.status === oczekiwany ? sesja : null;
    }, async () => "Oczekiwano stanu " + oczekiwany + ". " + await karta.odczytaj(tekstStatusu));
  }

  let panel = await otwórzPanel();
  await panel.odczytaj(`(() => {
    const terminy = Array.from({ length: 7 }, (_, indeks) => BurAsystent.utworzTerminSzkolenia({
      dataOdTekst: '0' + (indeks + 1) + '.12.2026', dataStartBur: '0' + (indeks + 1) + '-12-2026',
      dataKoniecBur: '0' + (indeks + 1) + '-12-2026', miejsce: 'Warszawa', forma: 'stacjonarna'
    }));
    const ustawienia = { wybranyTerminSemperIndex: 6, aktywnaSeriaOgloszenBur: { id: 'fixture', zadania: [] } };
    for (const profilId of ['semper', 'iist']) {
      const szkolenie = BurAsystent.utworzSzkolenie({ profilId, tytułOryginalny: 'Zwykły workflow', terminy });
      ustawienia[BurAsystent.kluczDanychProfilu(profilId)] = { szkolenieŹródłowe: szkolenie, wybranyTerminŹródłowyIndex: 6 };
    }
    return chrome.storage.local.set(ustawienia);
  })()`);
  await kliknij(panel, "kategorie");
  await poczekaj(() => panel.odczytaj("document.querySelector('[data-refresh=kategoria] option[value=biuro]')?.textContent"),
    () => "Panel nie wczytał kategorii SEMPER.");
  await panel.odczytaj(`(() => {
    const pole = nazwa => document.querySelector('[data-refresh=' + nazwa + ']');
    pole('tryb').value = 'ręczny';
    pole('tryb').dispatchEvent(new Event('change'));
    pole('od').value = '2026-12-01';
    pole('do').value = '2027-01-31';
    pole('kategoria').value = 'biuro';
    pole('analizuj').click();
  })()`);

  const błąd = await czekajNaStan(panel, "błąd");
  sprawdź(błąd.błędy[0].opis.includes("503"), "Nie zachowano błędu pobierania.");
  tryb = "czekaj";
  await kliknij(panel, "wznów");
  await poczekaj(() => wstrzymanoŻądanie, async () => "Nie rozpoczęto drugiej fazy przy ponowieniu. " + await panel.odczytaj(tekstStatusu) + " · " + zapytania.map((wpis) => wpis.faza + " " + wpis.url.search).join(" | "));
  await kliknij(panel, "zatrzymaj");
  const wstrzymana = await czekajNaStan(panel, "wstrzymana");
  sprawdź(wstrzymana.kwalifikacja.terminy.length === 3 && wstrzymana.kwalifikacja.tematy.length === 2, "Zatrzymanie straciło wynik kwalifikacji.");

  wstrzymanoŻądanie = false;
  await kliknij(panel, "wznów");
  await poczekaj(() => wstrzymanoŻądanie, () => "Nie wznowiono przerwanej fazy.");
  await panel.zamknij();

  const adresWorkera = "chrome-extension://" + id + "/background/service-worker.js";
  const cele = async () => (await devTools.polecenie("Target.getTargets")).targetInfos;
  const worker = (await cele()).find((cel) => cel.url === adresWorkera);
  sprawdź(worker, "Rozszerzenie nie uruchomiło service workera.");
  await devTools.polecenie("Target.closeTarget", { targetId: worker.targetId });
  await poczekaj(async () => !(await cele()).some((cel) => cel.targetId === worker.targetId),
    () => "Service worker nie został zatrzymany.");

  tryb = "normalny";
  const liczbaŻądańPrzed = zapytania.length;
  panel = await otwórzPanel();
  const poRestarcie = await panel.odczytaj(stan);
  sprawdź(poRestarcie.id === wstrzymana.id && poRestarcie.zakres.tekstPola === wstrzymana.zakres.tekstPola,
    "Panel po restarcie nie odtworzył sesji i zakresu.");
  sprawdź(zapytania.length === liczbaŻądańPrzed, "Panel po otwarciu samoczynnie wysłał żądanie.");
  await kliknij(panel, "wznów");
  const gotowa = await czekajNaStan(panel, "gotowa");
  sprawdź((await cele()).some((cel) => cel.url === adresWorkera && cel.targetId !== worker.targetId), "Nie uruchomiono nowej instancji workera.");
  sprawdź(gotowa.plan.grupy.map((grupa) => grupa.tytuł).join(",") === "A,C", "Zakwalifikowano złe tematy.");
  const liczby = gotowa.plan.podsumowanie;
  sprawdź(liczby.terminy === 6 && liczby.potwierdzone === 3 && liczby.niepotwierdzone === 3, "Krytyczny scenariusz A–D ma złe liczby.");
  sprawdź(zapytania.slice(liczbaŻądańPrzed).every(({ faza, url }) => faza === "formularz"
    || faza === "wszystkie" && url.searchParams.get("last") === "a" && url.searchParams.get("category") === "biuro"),
    "Wznowienie powtórzyło etap kwalifikacji albo zgubiło filtr kategorii na następnej stronie.");

  const drugiPanel = await otwórzPanel();
  const [a, b] = gotowa.plan.grupy[0].terminy;
  const wyklucz = (karta, wpis) => karta.odczytaj(
    "chrome.runtime.sendMessage(" + JSON.stringify({ typ: "REFRESH_SESJA", akcja: "wyklucz",
      id: gotowa.id, klucz: wpis.klucz, wykluczony: true }) + ")");
  const odpowiedzi = await Promise.all([wyklucz(panel, a), wyklucz(drugiPanel, b)]);
  sprawdź(odpowiedzi.every((wynik) => wynik.ok), "Konkurencyjne zapisy nie powiodły się.");
  sprawdź((await panel.odczytaj(stan)).wykluczenia.length === 2, "Konkurencja zgubiła wykluczenie.");
  await drugiPanel.zamknij();
  await panel.odczytaj(`(() => {
    const filtr = document.querySelector('[data-refresh="widoczność"]');
    filtr.value = 'online';
    filtr.dispatchEvent(new Event('input'));
  })()`);
  sprawdź((await panel.odczytaj(stan)).wykluczenia.length === 2, "Filtr widoczności zmienił kolejkę.");
  await panel.odczytaj(`(() => {
    const filtr = document.querySelector('[data-refresh="widoczność"]');
    filtr.value = 'wszystko';
    filtr.dispatchEvent(new Event('input'));
    const pierwszy = document.querySelector('[data-refresh=lista] details');
    pierwszy.open = true;
    pierwszy.querySelector('li button').click();
  })()`);
  await poczekaj(async () => (await panel.odczytaj(stan)).wykluczenia.length === 1,
    () => "Panel nie przywrócił terminu do kolejki.");

  async function otwórzListę(profil) {
    const karta = await devTools.karta();
    await karta.wyślij("Fetch.enable", { patterns: [{ urlPattern: "https://uslugirozwojowe.parp.gov.pl/*" }] });
    karta.nasłuchuj("Fetch.requestPaused", ({ requestId }) => odpowiedz(karta, requestId, listaBur(profil)));
    await karta.przejdź("https://uslugirozwojowe.parp.gov.pl/usluga/usluga/lista");
    await karta.uaktywnij();
    await poczekaj(async () => {
      const stanKontentu = await panel.odczytaj(`(async () => {
        const [karta] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!karta?.url?.includes('/usluga/usluga/lista')) { return null; }
        return chrome.tabs.sendMessage(karta.id, { typ: 'REFRESH_BUR_ODCZYTAJ_LISTĘ' }).catch(() => null);
      })()`);
      return stanKontentu;
    }, () => "Content script Refresh nie odpowiada w karcie BUR.");
    return karta;
  }

  const semper = await otwórzListę("semper");
  await semper.odczytaj("localStorage.setItem('bur_terms_raw', 'fixture')");
  await panel.odczytaj("document.querySelector('[data-refresh=diagnostyka]').closest('details').open = true");
  await kliknij(panel, "diagnostyka");
  await poczekaj(() => panel.odczytaj("document.querySelector('[data-refresh=struktura]').hidden === false"),
    () => "Diagnostyka nie odczytała widocznej listy BUR.");
  await kliknij(panel, "bur");
  await poczekaj(async () => (await panel.odczytaj(stan)).wynikiBur[a.klucz]?.numery.includes("BUR/123"),
    async () => "Nie powiodło się porównanie widocznej listy. " + await panel.odczytaj(tekstStatusu));
  sprawdź(await semper.odczytaj("localStorage.getItem('bur_terms_raw')") === "fixture", "Refresh zmienił zwykłą kolejkę BUR.");
  await semper.zamknij();
  const iist = await otwórzListę("iist");
  await poczekaj(() => panel.odczytaj(`document.querySelector('[data-profil-dostawcy=iist]').getAttribute('aria-pressed') === 'true'`),
    () => "Zwykła obsługa konta IIST nie odtworzyła profilu.");
  const profilPrzedOdczytem = await panel.odczytaj("chrome.storage.local.get('aktywnyProfilDostawcy')");
  await kliknij(panel, "bur");
  await poczekaj(async () => (await panel.odczytaj(tekstStatusu)).includes("na koncie SEMPER"),
    () => "Porównanie nie zablokowało listy IIST.");
  const profilPoOdczycie = await panel.odczytaj("chrome.storage.local.get('aktywnyProfilDostawcy')");
  sprawdź(profilPoOdczycie.aktywnyProfilDostawcy === profilPrzedOdczytem.aktywnyProfilDostawcy,
    "Refresh przełączył aktywny profil dostawcy.");
  await iist.zamknij();
  const odrębne = await panel.odczytaj("chrome.storage.local.get(['wybranyTerminSemperIndex','aktywnaSeriaOgloszenBur'])");
  sprawdź(odrębne.wybranyTerminSemperIndex === 6 && odrębne.aktywnaSeriaOgloszenBur.id === "fixture",
    "Refresh zmienił klucze wybranego terminu lub Serii ogłoszeń.");

  await kliknij(panel, "analizuj");
  const ponowna = await poczekaj(async () => {
    const sesja = await panel.odczytaj(stan);
    return sesja.id !== gotowa.id && sesja.status === "gotowa" ? sesja : null;
  }, async () => "Ponowna analiza nie zakończyła się. " + await panel.odczytaj(tekstStatusu));
  sprawdź(ponowna.wykluczenia.length === 1 && ponowna.plan.podsumowanie.terminy === 6,
    "Ponowne skanowanie straciło zachowane wykluczenie.");

  console.log("Integracja Refresh MV3 · SEMPER A–D, błąd/retry, anulowanie, restart workera, ponowne otwarcie panelu, ponowna analiza, wykluczenia, izolacja i odczyt BUR SEMPER/IIST · OK");
  await panel.zamknij();
  return { id, idSesji: ponowna.id };
}

async function sprawdźPoRestarcieChrome(devTools, poczekaj, poprzedni) {
  const { id } = await devTools.polecenie("Extensions.loadUnpacked", { path: resolve(__dirname, "..") });
  sprawdź(id === poprzedni.id, "Identyfikator rozszerzenia zmienił się po restarcie Chrome.");
  const karta = await devTools.karta();
  await karta.przejdź("chrome-extension://" + id + "/panel/panel.html");
  await poczekaj(() => karta.odczytaj("document.querySelector('[data-refresh=analizuj]')?.disabled === false"),
    () => "Panel nie uruchomił się po restarcie Chrome.");
  const zapisana = await karta.odczytaj("chrome.storage.local.get('sesjaRefreshBur').then(d => d.sesjaRefreshBur)");
  sprawdź(zapisana.id === poprzedni.idSesji && zapisana.status === "gotowa", "Restart Chrome zgubił sesję Refreshu.");
  sprawdź(zapisana.wykluczenia.length === 1 && zapisana.plan.podsumowanie.terminy === 6,
    "Restart Chrome zgubił plan lub stan wykluczenia.");
  console.log("Integracja Refresh MV3 · pełny restart Chrome i odtworzenie kolejki · OK");
}

module.exports = { sprawdźRozszerzenie, sprawdźPoRestarcieChrome };
