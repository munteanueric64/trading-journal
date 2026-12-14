# Jurnal de trading – The5ers High Stakes

Aplicație web într-un singur fișier (`index.html`), fără server și fără instalare. Deschizi fișierul în browser și datele rămân salvate local, în browser (localStorage).

## Ce face
- **Trade-uri**: ore de deschidere și închidere (ora serverului MT5), instrument, loturi, prețuri, SL/TP, profit, comision, swap, risc planificat (pentru R), setup, notițe, marcaj pentru știri.
- **Verifică regulile High Stakes** pentru contul selectat:
  - limita zilnică de 5%, calculată din valoarea mai mare dintre balanța și echitatea de la închiderea zilei precedente (00:00 ora serverului, UTC+3);
  - pragul fix de pierdere maximă de 10% (4.500 $ pe contul de 5k);
  - ținta fazei: 8% / 5% (400 $ / 250 $ pe 5k, confirmat în panoul The5ers pentru Faza 1);
  - 3 zile profitabile de cel puțin 0,5% (25 $ pe 5k);
  - inactivitatea de 30 de zile (zile întregi scurse de la ultimul trade, ca în panoul The5ers);
  - trade-urile din fereastra de ±2 minute la știri.
- **Statistici**: rată de câștig, profit factor, rezultat mediu, R mediu, cea mai bună și cea mai slabă zi, grafic al balanței.
- **Calculator de lot** din % risc și distanța SL, cu numărul de pierderi care mai încap până la limita zilnică și până la pragul maxim.
- **Mai multe conturi** (Faza 1, Faza 2, Finanțat), export JSON/CSV, import JSON.

## Limitări importante
- Jurnalul vede doar trade-urile **închise**. The5ers aplică limitele pe **echitate**, deci și pe pozițiile deschise. Dacă ții poziții peste noapte, notează echitatea de la 23:59 în fila „Zile”. Panoul oficial The5ers rămâne sursa de adevăr.
- Toate regulile sunt în obiectul `RULES` de la începutul scriptului din `index.html`. Dacă The5ers le schimbă, modifici doar acolo.

## Sursele regulilor
Regulile au fost extrase din articolele furnizate (tradeventure.app, verificat pe the5ers.com în septembrie 2026, și lunefi.com, sursă secundară). Unde sursele se contrazic (știri, frecvența plăților, limitele contului finanțat), fila „Reguli” marchează regula drept **neclară**. Verifică pe the5ers.com înainte să te bazezi pe ele.
