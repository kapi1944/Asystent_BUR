(function uruchomRefreshBurContent(globalny) {
  const przestrzeń = globalny.BurAsystent || {};
  const komunikaty = przestrzeń.KOMUNIKATY;

  if (globalny.__burAsystentRefreshContent) { return; }
  globalny.__burAsystentRefreshContent = true;

  chrome.runtime.onMessage.addListener(function obsłużRefresh(wiadomość, nadawca, odpowiedz) {
    if (wiadomość?.typ !== komunikaty.REFRESH_BUR_ODCZYTAJ_LISTĘ
      && wiadomość?.typ !== komunikaty.REFRESH_BUR_DIAGNOSTYKA_DOM) { return false; }
    const adapter = przestrzeń.adapterBurRefresh;

    try {
      if (wiadomość.typ === komunikaty.REFRESH_BUR_DIAGNOSTYKA_DOM) {
        const konto = przestrzeń.wykryjKontoBur({ bezPowiadomienia: true });
        odpowiedz({ ok: true, wynik: { ...adapter.zbierzDiagnostykęDom(document),
          profilKonta: { profilId: konto.profilId, nazwaProfilu: konto.nazwaProfilu } } });
      } else if (!przestrzeń.czyAdresListyUsługBur(globalny.location.href)
        || !przestrzeń.profileDetector.matches("semper", przestrzeń.wykryjKontoBur({ bezPowiadomienia: true }))) {
        odpowiedz({ ok: false, błąd: "Otwórz listę Moje usługi na koncie SEMPER w BUR." });
      } else {
        const stan = adapter.odczytajStanListy(document);
        odpowiedz(stan.ok ? { ok: true, wynik: stan.wynik } : { ok: false, kod: stan.kod, błąd: stan.błąd });
      }
    } catch (błąd) {
      odpowiedz({ ok: false, kod: "WYJĄTEK_REFRESH", błąd: błąd.message });
    }
    return false;
  });
})(globalThis);
