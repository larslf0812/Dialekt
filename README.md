# Ordbok på Härjedalska
Version 2.0.0 (v1.0 frusen 2026-12-20). Se CHANGELOG.md.

Node.js 22.13+ (Express) + HTML. Data lagras i `DATA_DIR` (standard `./data`): `ordbok.db` (SQLite), `audio/`, `deleted/`, `backups/`, `logs/`, `reports/`, `exports/`. Byggd för cirka 20 000 poster.

## Starta lokalt
    npm install
    ADMIN_PASS=ettlosenord npm start      # http://localhost:3000
Första starten skapar användaren `admin` (och migrerar `db.json` från version 1.x om den finns) (lösenord från ADMIN_PASS, annars `admin`). Byt lösenord direkt på sidan /admin.html.

## GitHub + Render (utveckling/test)
Pusha mappen till GitHub, skapa en Web Service från repot (`render.yaml` finns) och sätt ADMIN_PASS. Beständig disk krävs för att data ska överleva omstart.

## Egen server (produktion)
Node 18+ och `tar` krävs. Kör `npm install --omit=dev`, sätt `DATA_DIR`, `PORT` och `ADMIN_PASS`, starta med `npm start` (t.ex. via systemd) och lägg en HTTPS-proxy (nginx/Caddy) framför. HTTPS krävs för mikrofoninspelning.

## Sidor
`/` publik · `/edit.html` redigering (redaktör/admin) · `/admin.html` administration.
Databasbackup tas automatiskt 1 gång/dygn (14 sparas, `BACKUP_KEEP_DAYS`), ljud speglas inkrementellt, raderat rensas efter 30 dagar.

## Importera export eller backup
Admin → *Importera export eller backup*. Välj en `.tar.gz` från Exportera eller Backup. Ord med samma id eller uppslagsord skrivs över, nya läggs till, och ljudfiler följer med. Användare och inställningar påverkas inte. Resultatet loggas.

## CSV-import: vad styr kolumnerna?
Rubrikraden (första raden) styr. Systemet läser varje kolumn efter dess rubrik, inte efter position. Kolumnernas ordning är därför fri, valfria kolumner kan utelämnas och okända kolumner ignoreras. Se `public/exempel_import.csv` (finns också som nedladdning på redigeringssidan).

## Expert, granskning och e-post
Roller: Läsare, Redaktör, Expert, Administratör. Redaktörens poster väntar på godkännande av Expert innan de visas publikt. E-post skickas via SMTP: sätt `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` (true/false), `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` och gärna `BASE_URL` och `ADMIN_EMAIL`. E-postaviseringen är pausad som standard; aktivera den i admin (Inställningar) vid produktionssättning. Utan SMTP, eller medan den är pausad, sparas meddelanden i `DATA_DIR/logs/mail-outbox.log`.

## Stavningsregler för uppslagsord
Reglerna ligger i `public/spelling-rules.json` (mönster, ersättning och meddelande). Ändra filen och starta om servern för att ändra reglerna.

## Dokumentation
Se `docs/`: användarmanual, installationsmanual, testspecifikation, teknisk dokumentation (med systemskiss), regelverk för uppslagsord, flyer och presentation.
