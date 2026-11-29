# Härjedalsk ordbok

Node.js (Express) + HTML. Data lagras i `DATA_DIR` (standard `./data`): `db.json`, `audio/`, `deleted/`, `backups/`, `logs/`.

## Starta lokalt
    npm install
    ADMIN_PASS=ettlosenord npm start      # http://localhost:3000
Första starten skapar användaren `admin` (lösenord från ADMIN_PASS, annars `admin`). Byt lösenord direkt på sidan /admin.html.

## GitHub + Render (utveckling/test)
Pusha mappen till GitHub, skapa en Web Service från repot (`render.yaml` finns) och sätt ADMIN_PASS. Beständig disk krävs för att data ska överleva omstart.

## Egen server (produktion)
Node 18+ och `tar` krävs. Kör `npm install --omit=dev`, sätt `DATA_DIR`, `PORT` och `ADMIN_PASS`, starta med `npm start` (t.ex. via systemd) och lägg en HTTPS-proxy (nginx/Caddy) framför. HTTPS krävs för mikrofoninspelning.

## Sidor
`/` publik · `/edit.html` redigering (redaktör/admin) · `/admin.html` administration.
Backup tas automatiskt 1 gång/dygn (14 sparas), raderat rensas efter 30 dagar.
