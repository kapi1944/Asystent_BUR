(function uruchomAplikacjęPanelu(globalny) {
  const panel = globalny.BurAsystent.panel;
  const flagiRefresh = panel.konfiguracja.features.refresh;
  const mountRefresh = document.getElementById("mount-refresh");
  const przyciskRefresh = document.querySelector('[data-feature-przycisk="refresh"]');

  if (mountRefresh) {
    mountRefresh.hidden = !flagiRefresh.enabled;
  }
  if (przyciskRefresh) {
    przyciskRefresh.hidden = !flagiRefresh.enabled;
  }
  if (mountRefresh && flagiRefresh.enabled && panel.refresh) {
    panel.refresh.zamontuj({ dokument: document, mount: mountRefresh }).podłącz();
  }

  panel.aplikacja.inicjalizuj();
})(globalThis);
