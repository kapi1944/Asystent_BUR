const http = require("node:http");
const fs = require("node:fs");
const ścieżka = require("node:path");

const katalog = __dirname;
const typy = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

function utwórzSerwerTestów() {
  return http.createServer((żądanie, odpowiedź) => {
    let adres;
    try {
      adres = decodeURIComponent(new URL(żądanie.url, "http://127.0.0.1").pathname);
    } catch (błąd) {
      odpowiedź.writeHead(400).end();
      return;
    }

    if (adres === "/") { adres = "/tests/test-runner.html"; }

    const plik = ścieżka.resolve(katalog, "." + adres);
    if (!plik.startsWith(katalog + ścieżka.sep)) {
      odpowiedź.writeHead(403).end();
      return;
    }

    fs.readFile(plik, (błąd, dane) => {
      if (błąd) {
        odpowiedź.writeHead(404).end("Not found: " + adres);
        return;
      }

      odpowiedź.writeHead(200, {
        "Content-Type": typy[ścieżka.extname(plik)] || "text/plain; charset=utf-8"
      }).end(dane);
    });
  });
}

if (require.main === module) {
  const serwer = utwórzSerwerTestów();
  serwer.listen(Number(process.argv[2] ?? 8765), "127.0.0.1", () => {
    console.log("http://127.0.0.1:" + serwer.address().port + "/tests/test-runner.html");
  });
}

module.exports = utwórzSerwerTestów;
