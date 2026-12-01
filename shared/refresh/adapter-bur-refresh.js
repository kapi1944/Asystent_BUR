(function zarejestrujAdapterBurRefresh(globalny) {
  const przestrzeń = globalny.BurAsystent || {};

  function adresDokumentu(dokument) {
    return dokument && dokument.location && dokument.location.href || dokument && dokument.baseURI || "https://uslugirozwojowe.parp.gov.pl/";
  }

  const KLUCZE_KOLUMN = [
    { klucz: "numer", wzorzec: "numeruslugi" },
    { klucz: "tytuł", wzorzec: "tytuluslugi" },
    { klucz: "miejscowość", wzorzec: "miejscowosc" },
    { klucz: "dataOd", wzorzec: "datarozpoczecia" },
    { klucz: "dataDo", wzorzec: "datazakonczenia" },
    { klucz: "status", wzorzec: "statususlugi" }
  ];
  const SELEKTOR_KONTROLEK_FILTRA = "input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select";

  function normalizuj(tekst) {
    return przestrzeń.normalizujPorównanieRefresh(tekst);
  }

  function kompaktuj(tekst) {
    return normalizuj(tekst).replace(/[^a-z0-9]+/g, "");
  }

  function oczyśćTekst(tekst) {
    return String(tekst || "").replace(/\s+/g, " ").trim();
  }

  function tekstBezKontrolek(element) {
    const kopia = element.cloneNode(true);
    Array.from(kopia.querySelectorAll("select, input, script, style, textarea")).forEach(function usuń(węzeł) { węzeł.remove(); });
    return oczyśćTekst(kopia.textContent);
  }

  function etykietaKomórkiNagłówka(komórka) {
    const kontrolka = komórka.querySelector("input, select");
    const atrybuty = kontrolka
      ? [kontrolka.getAttribute("placeholder"), kontrolka.getAttribute("aria-label"), kontrolka.getAttribute("name"), kontrolka.id].join(" ")
      : "";
    return kompaktuj(tekstBezKontrolek(komórka) + " " + atrybuty);
  }

  function mapujKolumny(wiersz) {
    const mapa = {};
    Array.from(wiersz.cells).forEach(function przypisz(komórka, indeks) {
      const etykieta = etykietaKomórkiNagłówka(komórka);
      KLUCZE_KOLUMN.forEach(function dopasuj(definicja) {
        if (mapa[definicja.klucz] === undefined && etykieta.includes(definicja.wzorzec)) { mapa[definicja.klucz] = indeks; }
      });
    });
    return mapa;
  }

  function czyWierszDanych(wiersz) {
    return wiersz.cells.length >= 3 && !wiersz.querySelector("th") && !wiersz.querySelector(SELEKTOR_KONTROLEK_FILTRA);
  }

  /**
   * Znajduje tabelę „Lista moich usług” po nagłówkach kolumn (Numer usługi + Tytuł usługi + ...).
   */
  function znajdźTabelęListy(dokument) {
    const tabele = Array.from(dokument.querySelectorAll("table"));
    for (let indeks = 0; indeks < tabele.length; indeks += 1) {
      const wiersze = Array.from(tabele[indeks].rows).slice(0, 6);
      for (let w = 0; w < wiersze.length; w += 1) {
        const mapa = mapujKolumny(wiersze[w]);
        if (mapa.numer !== undefined && mapa.tytuł !== undefined && Object.keys(mapa).length >= 3) {
          return { tabela: tabele[indeks], wierszNagłówka: wiersze[w], kolumny: mapa };
        }
      }
    }
    return null;
  }

  function znajdźKontrolkęFiltraKolumny(lista, klucz) {
    const indeks = lista.kolumny[klucz];
    if (indeks === undefined) { return null; }
    const wZNagłówka = lista.wierszNagłówka.cells[indeks] && lista.wierszNagłówka.cells[indeks].querySelector(SELEKTOR_KONTROLEK_FILTRA);
    if (wZNagłówka) { return wZNagłówka; }
    const wiersze = Array.from(lista.tabela.rows).slice(0, 8);
    for (let w = 0; w < wiersze.length; w += 1) {
      if (wiersze[w] === lista.wierszNagłówka || czyWierszDanych(wiersze[w])) { continue; }
      const komórka = wiersze[w].cells[indeks];
      const kontrolka = komórka && komórka.querySelector(SELEKTOR_KONTROLEK_FILTRA);
      if (kontrolka) { return kontrolka; }
    }
    return null;
  }

  function znajdźSelectySortowaniaIStrony(dokument) {
    const selecty = Array.from(dokument.querySelectorAll("select"));
    const sortowanie = selecty.find(function jestSortowaniem(select) {
      return Array.from(select.options).some(function opcja(o) { return /malejaco|rosnaco/.test(normalizuj(o.textContent)); });
    }) || null;
    const naStronie = selecty.find(function jestLiczbąWyników(select) {
      const opcje = Array.from(select.options).map(function tekst(o) { return oczyśćTekst(o.textContent); }).filter(Boolean);
      return opcje.length >= 2 && opcje.every(function liczba(t) { return /^\d+$/.test(t); });
    }) || null;
    return { sortowanie: sortowanie, naStronie: naStronie };
  }

  function odczytajTekstWybranejOpcji(select) {
    const opcja = select && select.selectedOptions && select.selectedOptions[0];
    return opcja ? oczyśćTekst(opcja.textContent) : "";
  }

  function odczytajFiltryListy(dokument, lista) {
    const brakujące = [];
    const filtry = { fraza: "", dataOd: "", dataDo: "", sortowanie: "", naStronie: "" };
    const polaTytułu = lista ? znajdźKontrolkęFiltraKolumny(lista, "tytuł") : null;
    const poleDat = lista ? znajdźKontrolkęFiltraKolumny(lista, "dataOd") : null;
    const selecty = znajdźSelectySortowaniaIStrony(dokument);

    if (polaTytułu) { filtry.fraza = oczyśćTekst(polaTytułu.value); } else { brakujące.push("fraza"); }
    if (poleDat) {
      const daty = String(poleDat.value || "").match(/\d{1,2}-\d{1,2}-\d{4}/g) || [];
      filtry.dataOd = daty[0] || "";
      filtry.dataDo = daty[1] || "";
    } else { brakujące.push("daty"); }
    if (selecty.sortowanie) { filtry.sortowanie = odczytajTekstWybranejOpcji(selecty.sortowanie); } else { brakujące.push("sortowanie"); }
    if (selecty.naStronie) { filtry.naStronie = odczytajTekstWybranejOpcji(selecty.naStronie); } else { brakujące.push("naStronie"); }

    return { filtry: filtry, brakująceFiltry: brakujące };
  }

  function odczytajAdresEdycji(wiersz) {
    const odnośnik = wiersz.querySelector("a[title*='Edycja' i], a[href*='edytuj' i], a[href*='edit' i], a[data-original-title*='Edycja' i]");
    if (!odnośnik) { return ""; }
    const surowy = odnośnik.getAttribute("href") || odnośnik.getAttribute("data-href") || odnośnik.getAttribute("data-url") || "";
    if (!surowy || /^javascript:|^#/i.test(surowy)) { return ""; }
    try { return new URL(surowy, adresDokumentu(wiersz.ownerDocument)).href; } catch (błąd) { return ""; }
  }

  function odczytajWierszeListy(lista) {
    const k = lista.kolumny;
    const tekstKolumny = function tekst(wiersz, klucz) {
      return k[klucz] === undefined || !wiersz.cells[k[klucz]] ? "" : tekstBezKontrolek(wiersz.cells[k[klucz]]);
    };
    return Array.from(lista.tabela.rows).filter(czyWierszDanych).map(function mapuj(wiersz) {
      return {
        numer: tekstKolumny(wiersz, "numer").replace(/\s+/g, ""),
        tytuł: tekstKolumny(wiersz, "tytuł"),
        miejscowość: tekstKolumny(wiersz, "miejscowość"),
        dataOd: tekstKolumny(wiersz, "dataOd"),
        dataDo: tekstKolumny(wiersz, "dataDo"),
        status: tekstKolumny(wiersz, "status"),
        edytujUrl: odczytajAdresEdycji(wiersz)
      };
    });
  }

  function odczytajStanListy(dokument) {
    const lista = znajdźTabelęListy(dokument);
    if (!lista) {
      return { ok: false, kod: "BRAK_TABELI_LISTY", błąd: "Nie znaleziono tabeli „Lista moich usług” (nagłówki Numer usługi / Tytuł usługi). Otwórz listę usług w BUR." };
    }
    const wiersze = odczytajWierszeListy(lista);
    const licznik = oczyśćTekst(dokument.body.textContent).match(/z\s+(\d+)\s+rekord/i);
    const filtry = odczytajFiltryListy(dokument, lista);
    return {
      ok: true,
      wynik: {
        url: adresDokumentu(dokument),
        filtry: filtry.filtry,
        brakująceFiltry: filtry.brakująceFiltry,
        wiersze: wiersze,
        liczbaWszystkich: licznik ? Number(licznik[1]) : null,
        kolumny: lista.kolumny
      }
    };
  }

  function wyemitujZdarzenia(element, typy) {
    przestrzeń.pisarzPólBur.wyemitujZdarzenia(element, typy);
  }

  function naciśnijEnter(element) {
    const okno = element.ownerDocument.defaultView;
    ["keydown", "keyup"].forEach(function wyślij(typ) {
      element.dispatchEvent(new okno.KeyboardEvent(typ, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
    });
  }

  /**
   * Przygotowuje zmianę jednego filtra. Zwraca { ok, zastosuj } — zastosuj() wykonuje zmianę;
   * wywołujący może najpierw odpowiedzieć panelowi, bo zmiana zwykle przeładowuje stronę.
   */
  function przygotujFiltr(dokument, pole, wartość) {
    const lista = znajdźTabelęListy(dokument);
    if (!lista) { return { ok: false, kod: "BRAK_TABELI_LISTY", błąd: "Nie znaleziono tabeli listy usług." }; }
    const pisarz = przestrzeń.pisarzPólBur;

    if (pole === "fraza" || pole === "daty") {
      const kontrolka = znajdźKontrolkęFiltraKolumny(lista, pole === "fraza" ? "tytuł" : "dataOd");
      if (!kontrolka || kontrolka.tagName === "SELECT") { return { ok: false, kod: "POLE_FILTRA_NIEZNALEZIONE", błąd: "Nie znaleziono pola filtra: " + pole + "." }; }
      return {
        ok: true,
        zastosuj: function zastosujTekst() {
          pisarz.ustawWartośćNatywną(kontrolka, wartość);
          wyemitujZdarzenia(kontrolka, ["input", "keyup", "change"]);
          // Gdy zmiana nie przeładowała strony w ~300 ms, zatwierdzamy filtr klawiszem Enter jak użytkownik.
          globalny.setTimeout(function zatwierdź() { naciśnijEnter(kontrolka); }, 300);
        }
      };
    }

    const selecty = znajdźSelectySortowaniaIStrony(dokument);
    const select = pole === "sortowanie" ? selecty.sortowanie : (pole === "naStronie" ? selecty.naStronie : null);
    if (!select) { return { ok: false, kod: "POLE_FILTRA_NIEZNALEZIONE", błąd: "Nie znaleziono pola filtra: " + pole + "." }; }
    const oczekiwana = normalizuj(wartość);
    const opcje = Array.from(select.options).filter(function pasuje(o) {
      return normalizuj(o.textContent) === oczekiwana || o.value === String(wartość);
    });
    if (opcje.length !== 1) {
      return { ok: false, kod: "BRAK_OPCJI_FILTRA", błąd: "Pole „" + pole + "” nie ma dokładnie jednej opcji „" + wartość + "” (znaleziono: " + opcje.length + ")." };
    }
    return {
      ok: true,
      zastosuj: function zastosujSelect() {
        pisarz.ustawWartośćNatywną(select, opcje[0].value);
        wyemitujZdarzenia(select, ["input", "change"]);
      }
    };
  }

  // ---------------------------------------------------------------- formularz edycji usługi

  function znajdźPrzyciskOpublikuj(dokument) {
    const kandydaci = Array.from(dokument.querySelectorAll("button, a, input[type=submit], input[type=button], [role=button]")).filter(function pasuje(element) {
      const tekst = normalizuj(element.tagName === "INPUT" ? element.value : element.textContent);
      return tekst === "opublikuj" && !element.disabled && element.getAttribute("aria-disabled") !== "true";
    });
    const widoczne = kandydaci.filter(function widoczny(element) { return element.getClientRects().length > 0; });
    const wybrane = widoczne.length ? widoczne : kandydaci;
    return wybrane[wybrane.length - 1] || null;
  }

  function znajdźPolePodstawy(dokument) {
    const definicja = przestrzeń.pobierzDefinicjęPodstawyWpisuBur();
    return przestrzeń.adapterSelect2.znajdźNatywnePole(dokument, definicja);
  }

  function obsłużPotwierdzenieModalne(dokument) {
    const okno = dokument.defaultView;
    let próby = 0;
    const timer = okno.setInterval(function szukaj() {
      próby += 1;
      const modale = Array.from(dokument.querySelectorAll(".modal.show, .modal.in, .bootbox, .swal2-popup, .sweet-alert.showSweetAlert"))
        .filter(function widoczny(element) { return element.getClientRects().length > 0 && /opublik/i.test(element.textContent || ""); });
      const przycisk = modale.length && Array.from(modale[0].querySelectorAll("button, a.btn, input[type=button]")).find(function potwierdzenie(element) {
        return /^(tak|ok|potwierdzam|opublikuj|zatwierdz)/.test(normalizuj(element.tagName === "INPUT" ? element.value : element.textContent));
      });
      if (przycisk) { okno.clearInterval(timer); przycisk.click(); return; }
      if (próby >= 14) { okno.clearInterval(timer); }
    }, 150);
  }

  /**
   * Krok 1: korekta „(nieaktualna)” w podstawie wpisu. Krok 2: kliknięcie Opublikuj (odroczone, bo strona się przeładuje).
   * W trybie próbnym niczego nie zmienia — tylko opisuje, co zostałoby zrobione.
   */
  function odświeżFormularzEdycji(dokument, opcje) {
    const ustawienia = opcje || {};
    const lokalizacja = znajdźPolePodstawy(dokument);
    if (!lokalizacja.ok) {
      return { ok: false, kod: "BRAK_POLA_PODSTAWY", błąd: "Nie znaleziono pola „Podstawa uzyskania wpisu do BUR” — to nie wygląda na formularz edycji usługi." };
    }
    const select = lokalizacja.natywnePole;
    const odczyt = przestrzeń.adapterSelect2.read(dokument, select);
    const obecny = odczyt.ok ? odczyt.tekst : "";
    const ocena = przestrzeń.oceńPodstawęWpisu(Array.from(select.options).map(function tekst(o) { return o.textContent; }), obecny);
    const przycisk = znajdźPrzyciskOpublikuj(dokument);
    const podstawa = { obecna: obecny, docelowa: ocena.docelowy || null, potrzebnaZmiana: Boolean(ocena.potrzebnaZmiana && ocena.docelowy) };

    if (ocena.kodBłędu) { return { ok: false, kod: ocena.kodBłędu, błąd: ocena.komunikat, podstawa: podstawa }; }

    if (ustawienia.tylkoPróbnie) {
      return {
        ok: true,
        wynik: {
          etap: "próbny", podstawa: podstawa,
          opis: (podstawa.potrzebnaZmiana ? "Zmieniłbym podstawę: „" + obecny + "” → „" + ocena.docelowy + "”. " : "Podstawa wpisu aktualna („" + obecny + "”). ")
            + (przycisk ? "Przycisk Opublikuj znaleziony." : "UWAGA: nie znaleziono przycisku Opublikuj.")
        }
      };
    }

    if (ocena.potrzebnaZmiana && ustawienia.autoKorekta !== false) {
      const zmiana = przestrzeń.adapterSelect2.setExactAndVerify(dokument, select, ocena.docelowy);
      if (!zmiana.ok) { return { ok: false, kod: zmiana.kodBłędu || "USTAWIENIE_PODSTAWY", błąd: zmiana.komunikat || "Nie udało się ustawić aktualnej podstawy wpisu.", podstawa: podstawa }; }
    }
    if (!przycisk) { return { ok: false, kod: "BRAK_PRZYCISKU_OPUBLIKUJ", błąd: "Nie znaleziono przycisku Opublikuj.", podstawa: podstawa }; }

    return {
      ok: true,
      wynik: { etap: "kliknięto", podstawa: podstawa, opis: "Kliknięto Opublikuj." },
      poOdpowiedzi: function kliknij() {
        przycisk.scrollIntoView({ block: "end" });
        przycisk.click();
        obsłużPotwierdzenieModalne(dokument);
      }
    };
  }

  function odczytajWynikFormularza(dokument) {
    const błędy = [];
    const dodaj = function dodajLinie(element) {
      String(element.innerText || element.textContent || "").split(/\n+/).forEach(function linia(wiersz) {
        const tekst = oczyśćTekst(wiersz);
        if (tekst && !błędy.includes(tekst)) { błędy.push(tekst); }
      });
    };
    Array.from(dokument.querySelectorAll(".alert-danger, .alert-error, .help-block-error, .invalid-feedback, .has-error .help-block")).forEach(function zbierz(element) {
      if (element.getClientRects().length > 0 || /alert/.test(element.className)) { dodaj(element); }
    });
    const sukces = dokument.querySelector(".alert-success");
    return {
      url: adresDokumentu(dokument),
      błędy: błędy,
      komunikatSukcesu: sukces ? oczyśćTekst(sukces.textContent) : "",
      czyFormularzEdycji: znajdźPolePodstawy(dokument).ok
    };
  }

  // ---------------------------------------------------------------- diagnostyka DOM (do dopracowania selektorów)

  function opiszKontrolkę(element) {
    if (!element) { return null; }
    return {
      tag: element.tagName.toLowerCase(), id: element.id || "", name: element.getAttribute("name") || "",
      klasa: element.className || "", placeholder: element.getAttribute("placeholder") || "", wartość: element.value || ""
    };
  }

  function zbierzDiagnostykęDom(dokument) {
    const lista = znajdźTabelęListy(dokument);
    const selecty = znajdźSelectySortowaniaIStrony(dokument);
    const pole = znajdźPolePodstawy(dokument);
    const przycisk = znajdźPrzyciskOpublikuj(dokument);
    const wierszeDanych = lista ? Array.from(lista.tabela.rows).filter(czyWierszDanych) : [];

    return {
      url: adresDokumentu(dokument),
      lista: lista ? {
        kolumny: lista.kolumny,
        nagłówkiTekst: Array.from(lista.wierszNagłówka.cells).map(tekstBezKontrolek),
        filtry: Object.keys(lista.kolumny).reduce(function zbierz(wynik, klucz) {
          wynik[klucz] = opiszKontrolkę(znajdźKontrolkęFiltraKolumny(lista, klucz));
          return wynik;
        }, {}),
        liczbaWierszyDanych: wierszeDanych.length,
        pierwszyWierszHtml: wierszeDanych[0] ? wierszeDanych[0].outerHTML.slice(0, 3500) : "",
        stanListy: odczytajStanListy(dokument).wynik || null
      } : null,
      selectySortowaniaIStrony: { sortowanie: opiszKontrolkę(selecty.sortowanie), naStronie: opiszKontrolkę(selecty.naStronie) },
      formularz: {
        polePodstawyZnalezione: pole.ok,
        opcjePodstawy: pole.ok ? Array.from(pole.natywnePole.options).map(function tekst(o) { return oczyśćTekst(o.textContent); }) : [],
        wybranaPodstawa: pole.ok ? odczytajTekstWybranejOpcji(pole.natywnePole) : "",
        przyciskOpublikuj: przycisk ? { tag: przycisk.tagName.toLowerCase(), klasa: przycisk.className || "", html: przycisk.outerHTML.slice(0, 400) } : null,
        przyciskiNaStronie: Array.from(dokument.querySelectorAll("button, input[type=submit]")).slice(-12).map(function opisz(element) {
          return oczyśćTekst(element.tagName === "INPUT" ? element.value : element.textContent).slice(0, 40);
        }),
        alerty: odczytajWynikFormularza(dokument).błędy
      }
    };
  }

  przestrzeń.adapterBurRefresh = Object.freeze({
    znajdźTabelęListy: znajdźTabelęListy,
    odczytajStanListy: odczytajStanListy,
    przygotujFiltr: przygotujFiltr,
    znajdźPrzyciskOpublikuj: znajdźPrzyciskOpublikuj,
    odświeżFormularzEdycji: odświeżFormularzEdycji,
    odczytajWynikFormularza: odczytajWynikFormularza,
    zbierzDiagnostykęDom: zbierzDiagnostykęDom
  });
  globalny.BurAsystent = przestrzeń;
})(globalThis);
