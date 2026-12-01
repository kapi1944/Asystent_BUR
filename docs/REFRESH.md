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

Formularz i paginację potwierdzono na danych scenariusza offline. Produkcyjny formularz SEMPER, znaczenie jego neutralnej opcji i układ listy BUR wymagają ręcznej weryfikacji. Jeżeli kalendarz nie potwierdzi opcji neutralnej, Refresh zapisze błąd fazy i pozwoli wznowić sesję.

## Testy

- `node tests/uruchom-regresje.js` uruchamia pełną regresję oraz integrację załadowanego rozszerzenia MV3 w czystym profilu Chrome. Integracja używa lokalnych odpowiedzi testowych i sprawdza ponowne uruchomienie przeglądarki.
- `node tests/uruchom-regresje.js --rozszerzenie` uruchamia samą integrację. `node tests/uruchom-regresje.js refresh` uruchamia grupę Refresh z runnera HTML.
- `node test-server.js 0` uruchamia sam lokalny serwer. Adres runnera zostanie wypisany w terminalu.
- Jeśli Chrome znajduje się w niestandardowej lokalizacji, ustaw zmienną `BUR_CHROME` na ścieżkę do programu. W środowisku Codex ten przebieg wymagał uruchomienia Chrome poza sandboxem Codex.
