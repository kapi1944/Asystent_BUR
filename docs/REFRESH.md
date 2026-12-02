# Refresh BUR

Zakładka **Refresh** kwalifikuje tematy SEMPER z co najmniej jednym potwierdzonym terminem. Dla zakwalifikowanych tematów zbiera wszystkie terminy z tego samego zakresu. Datą kwalifikacji jest data rozpoczęcia. Zakres automatyczny obejmuje dzień startu w strefie Europe/Warsaw i ostatni dzień następnego miesiąca. Obie granice są włączne.

## Przebieg i stan

1. Analiza odczytuje formularz kalendarza, ustawia „Ostatnie miejsca: Tak”, daty, kategorię i opcjonalny fragment tytułu.
2. Po pobraniu wszystkich stron zapisuje potwierdzone terminy stanowiące podstawę kwalifikacji. Jeśli znalazła tematy, używa jawnej opcji neutralnej odczytanej z formularza i ponownie pobiera kalendarz w tym samym zakresie i kategorii. Ograniczenie tytułu działa w fazie kwalifikacji.
3. Panel grupuje wyniki po pełnych tytułach i rozpoznanych wariantach. Zachowuje oryginalne tytuły, adresy i odrębne lokalizacje. Podobne tytuły o niepewnym dopasowaniu trafiają do sekcji weryfikacji. Rozbieżność licznika, filtrów lub danych między fazami przerywa analizę z komunikatem o błędzie.
4. Koordynator zapisuje kolejkę i postęp w agregacie `chrome.storage.local.sesjaRefreshBur`. Operacje zapisu są sekwencyjne. Blokada przeglądarki pozwala prowadzić skan z jednego panelu na raz. Wznowienie korzysta z zapisanego zakresu i zakończonej fazy kwalifikacji. Ponowna analiza tworzy nową sesję. Zachowuje wykluczenia nadal obecnych wpisów w tej samej kategorii.

Porównanie z BUR odczytuje bieżącą stronę „Moje usługi” na koncie SEMPER i pokazuje numery pasujących usług oraz przypadki do weryfikacji. Dalsze decyzje podejmuje użytkownik w zwykłym workflow BUR. Automatyczna korekta podstawy wpisu i publikacja z wersji roboczej są odłożone do czasu weryfikacji produkcyjnych widoków i reguł edycji.

## Ręczna weryfikacja

1. W Chrome otwórz `chrome://extensions` i załaduj katalog projektu jako rozszerzenie rozpakowane. Jeśli rozszerzenie jest już wczytane, przeładuj je.
2. Otwórz panel **Refresh**. Sprawdź zakres automatyczny albo ustaw zakres ręczny. W razie potrzeby kliknij **Wczytaj kategorie SEMPER**, wybierz kategorię i wpisz fragment tytułu. Kliknij **Analizuj szkolenia**.
3. Rozwiń temat i sprawdź, czy kolejka zawiera potwierdzone i niepotwierdzone daty, lokalizacje, tryby oraz adresy źródłowe. Wyklucz i przywróć termin. Zmień filtr widoczności i sprawdź licznik kolejki.
4. Zatrzymaj analizę podczas pobierania, zamknij panel, otwórz go ponownie i kliknij **Wznów analizę**. Sprawdź zachowany zakres.
5. Otwórz w BUR „Moje usługi” na koncie SEMPER. Ustaw interesujące Cię filtry w samej liście i kliknij **Porównaj z widoczną listą BUR**. Sprawdź numery i przypadki do weryfikacji na każdej interesującej Cię stronie listy. Sekcja **Diagnostyka Refresh** pozwala odczytać strukturę widocznej listy.

Strona BUR „Moje usługi” wymaga logowania, więc jej układ nadal nie jest potwierdzony produkcyjnie. Kalendarz SEMPER zweryfikowano na żywo (patrz niżej). Jeżeli kalendarz nie potwierdzi opcji neutralnej, Refresh zapisze błąd fazy i pozwoli wznowić sesję.

## Weryfikacja produkcyjna SEMPER (2026-12-02, publiczne żądania GET)

Rzeczywisty parser uruchomiono na żywym HTML kalendarza (jsdom, poza repozytorium). Potwierdzono:

- Formularz: `GET https://www.szkolenia-semper.pl/index.php`, pola `option=com_trainings`, `name`, `category[]` (select wielokrotny, etykieta „Kategoria:”), `city[]`, `last`, `df`, `dt`.
- „Ostatnie miejsca” (`last`): `""` = „Dowolne” (neutralna), `1` = „Tak”. Daty: datepicker jQuery `yy-mm-dd`, czyli ISO. Pole ma tylko placeholder „Dowolna”, więc parser zostaje przy ISO.
- Licznik „Liczba szkoleń: N” zgadza się z liczbą unikalnych terminów po wszystkich stronach. Paginacja: odnośniki `title="Strona: N"`, parametr `start=N` (numer strony), 50 wierszy na stronę.
- Faza A (`last=1`) dla 2026-12-02…2027-01-31 zwróciła 140 terminów, faza B (`last=`) 1102 terminy (23 strony). Powtórzone z kategorią 6: 134 i 1007. Zero terminów spoza zakresu, brak duplikatów kluczy.
- Wiersz tabeli: data w komórce 0 (`od: … do: …`), tytuł i adres w `a[title]` komórki 1, miejsce w komórce 2. Warianty tej samej oferty (np. `szkolenie,333.html`) mają wspólny adres i różnią się miejscem/trybem („– online”).
- Znalezione i poprawione: SEMPER oznacza ostatnie miejsca znacznikiem `div.gw` w komórce z datą („OSTATNIE<br>WOLNE MIEJSCA”). Parser szukał statusu tylko w komórkach od szóstej, więc wszystkie terminy miały status nieznany. Teraz `div.gw` daje `potwierdzony: true`. Zbiór terminów z `div.gw` w fazie B jest identyczny ze zbiorem fazy A (140/140 i 137/137). Brak znacznika nie oznacza niepotwierdzenia, dlatego status terminów bez znacznika nadal wynika z kwalifikacji fazy A.
- Serwis nie ma tekstowego statusu „niepotwierdzony”. Fixture z takim tekstem w testach `refresh.test.js` jest syntetyczny.

Fragment prawdziwego HTML: `tests/fixtures/semper-kalendarz-produkcyjny.html`.

## Diagnostyka

W sekcji **Diagnostyka Refresh** przycisk **Kopiuj raport diagnostyczny** buduje jeden raport JSON: wersja rozszerzenia, profil konta BUR (przy aktywnej karcie listy usług), typ aktywnej karty, zakres i kategoria sesji, rozpoznane filtry formularza SEMPER (dwa próbne żądania pierwszych stron faz A i B), liczby stron, rekordów, tematów, terminów potwierdzonych i niepotwierdzonych, duplikaty, nierozpoznane elementy, błędy parserów, rozbieżności liczników oraz zanonimizowane fragmenty HTML (formularz, pierwszy wiersz, paginacja, pierwszy wiersz listy BUR). Anonimizacja usuwa skrypty, wartości pól, tokeny w adresach, adresy e-mail, telefony i długie numery. Raport trafia do schowka, a przy odmowie dostępu do schowka jest widoczny w polu tekstowym. Sesja zapisuje liczniki każdej fazy w `sesja.diagnostyka` (także przy błędzie), bez treści stron.

## Odporność

Pobieranie nie ponawia automatycznie żądań. Błąd sieci, niezgodny licznik, brak strony paginacji lub brak neutralnej opcji kończą sesję błędem bez planu, a użytkownik może ją wznowić. Częściowe dane nigdy nie są raportowane jako kompletny wynik.

## Testy

- `node tests/uruchom-regresje.js` uruchamia pełną regresję oraz integrację załadowanego rozszerzenia MV3 w czystym profilu Chrome. Integracja używa lokalnych odpowiedzi testowych i sprawdza ponowne uruchomienie przeglądarki.
- `node tests/uruchom-regresje.js --rozszerzenie` uruchamia samą integrację. `node tests/uruchom-regresje.js refresh` uruchamia grupę Refresh z runnera HTML.
- `node test-server.js 0` uruchamia sam lokalny serwer. Adres runnera zostanie wypisany w terminalu.
- Jeśli Chrome znajduje się w niestandardowej lokalizacji, ustaw zmienną `BUR_CHROME` na ścieżkę do programu. W środowisku Codex ten przebieg wymagał uruchomienia Chrome poza sandboxem Codex.
