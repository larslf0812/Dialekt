# Ändringslogg

## v1.3.1 – 2026-12-27
Fler stavningsregler för uppslagsord (varning före sparning, förslag med bevarad versal/gemen):
- "ck" → troligen "kk"
- "c"/"C" → troligen "s"/"S" (utom i "ck", som träffas av ck-regeln)
- "z"/"Z" → troligen "s"/"S"
- "q"/"Q" → troligen "k"/"K"
- "w"/"W" → troligen "v"/"V"

## v1.3.0 – 2026-12-27
- Regelverk för stavning av uppslagsord, definierat i `public/spelling-rules.json` (kan ändras utan kodändring). Reglerna ger en varning innan posten sparas, med möjlighet att spara ändå eller ändra:
  - innehåller "ks" → troligen "x"
  - innehåller versalt "L" → troligen "ł"
  - innehåller "â"/"Â", "ô"/"Ô" eller "û"/"Û"/"Ü" → kontrollera att stavningen är avsiktlig
- Vid CSV-import sparas ordet men raden loggas som tveksam med varningarna.

## v1.2.5 – 2026-12-27
- Stavningsregel för uppslagsord: innehåller ordet "ks" visas en varning innan det sparas, med förslag på stavning med "x". Användaren kan spara ändå eller gå tillbaka och ändra.
- Vid CSV-import sparas ordet men raden loggas som tveksam med samma varning.

## v1.2.4 – 2026-12-27
- Versionsnumret visas i sidhuvudet på alla tre sidor.
- Nya poster godkänns aldrig automatiskt. Även när Expert eller Administratör skapar ett ord får det status Väntar på granskning och måste godkännas med Godkänn. (Vid CSV-import gäller statusen som anges i filen.)

## v1.2.3 – 2026-12-27
- Varje ändring av en post, även av Expert och Administratör, gör att posten väntar på nytt godkännande. Därmed blir Godkänn aktiv igen efter redigering. Poster som Expert eller Administratör skapar är fortfarande godkända direkt.
- Gäller redigering av ord, betydelser, språkprov och länkar samt tillägg och radering av ljud.
- Ingen e-postavisering skickas till den som själv fattade beslutet. Det loggas som överhoppat.

## v1.2.2 – 2026-12-27
- Godkänn och Godkänn ej visas nu alltid tillsammans för Expert och Administratör. Knappen som motsvarar postens nuvarande status är gråad (en redan godkänd post har gråad Godkänn). Tidigare doldes Godkänn på godkända poster.

## v1.2.1 – 2026-12-27
- Adminsidan visar nu samma granskning som Expert: en lista över poster som inte är godkända, med knapparna Godkänn och Godkänn ej.
- Användarformuläret: Redaktör är förvald roll (tidigare Läsare, som inte får redigera), webbläsarens automatiska ifyllning av inloggningsuppgifter är avstängd i formuläret, och en bekräftelse visas när användaren sparats.
- En inloggad användare som saknar behörighet till en sida får nu ett tydligt meddelande om sin roll i stället för en ny inloggningsruta.

## v1.2.0 – 2026-12-27
- CSV-import kräver nu kolumnen **status** på varje rad: `godkänd` (publiceras), `ej godkänd` (väntar på granskning) eller `icke godkänd` (nekad). Rader utan giltig status loggas som felande och sparas inte.
- Bara Expert och Administratör kan importera poster som godkända eller icke godkända. Om en Redaktör importerar, sätts alla poster till väntar på granskning och raden loggas som tveksam.
- Exempelfilen har fått statuskolumnen.

## v1.1.1 – 2026-12-27
- E-postaviseringen är **pausad som standard**. Administratören aktiverar den under Inställningar i admin när systemet sätts i produktion. Medan den är pausad skickas ingen e-post; meddelandet sparas i `logs/mail-outbox.log` och loggas som "pausad" i granskningsloggen.

## v1.1.0 – 2026-12-27
Ny roll Expert och granskning av poster.

- Ny roll **Expert**. Experten kan godkänna eller inte godkänna poster och ändra hela posten. Administratör har samma rättigheter.
- Alla användare måste ha en e-postadress (administratören anger den vid registrering, och i admin syns användare som saknar den).
- Poster som skapas eller ändras av Redaktör får status *Väntar på granskning* och visas inte publikt förrän de är godkända. Poster från Expert är godkända direkt. Befintliga poster räknas som godkända.
- Expert kan filtrera på *Endast ej godkända* (väntar och icke godkända).
- Expert kan välja *Godkänn ej* (icke godkänd), med valfri kommentar.
- Granskningslogg över alla ändringar och beslut, med före och efter. Visas i admin och kan laddas ner som CSV.
- Upphovspersonen aviseras via e-post vid godkänd och icke godkänd. Kräver SMTP-inställningar (se installationsmanualen). Utan SMTP sparas meddelandet i `logs/mail-outbox.log`.
- Ny beroende: `nodemailer` (kör `npm install`).

## v1.0.0 – 2026-12-20
Första frysta versionen.

- Tre sidor: publik ordlista, redigering och administration.
- Ord med flera betydelser, byar, språkprov och länkar. Skapare och tid sparas för ord, språkprov och ljud.
- Ljudfiler (uppladdning och inspelning) kopplade till ordet eller till ett specifikt språkprov. Play, stopp och spola bakåt.
- Fri sökning på ord, betydelse och by. Publik sortering på ord eller svenska.
- CSV-import med logg (lyckade, tveksamma, felande) och exempelfil. Import av ljudkatalog med logg.
- Radering flyttar till raderade filer och sparas i 1 månad.
- Roller: Läsare, Redaktör, Administratör. Valfritt inloggningskrav för publika sidan.
- Backup dagligen och manuellt, export av hela systemet och import av export eller backup (dubbletter skrivs över).
- Ordbok som PDF.
- Dokument: kravspecifikation, användarmanual, installationsmanual, testspecifikation, flyer, presentation.

Känt: programmet är inte testkört mot en riktig installation. Kör testspecifikationen innan driftsättning.
