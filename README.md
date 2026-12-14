# Jurnal de trading – The5ers și LucidFlex

Aplicație web într-un singur fișier (`index.html`), fără server și fără instalare. Deschizi fișierul în browser și datele rămân salvate local, în browser (localStorage).

## Programe suportate
**The5ers High Stakes** (forex/CFD, ora serverului MT5):
- limita zilnică: 95% din valoarea mai mare dintre balanța și echitatea de la închiderea zilei precedente (00:00 ora serverului, UTC+3);
- prag fix de pierdere maximă de 10% (4.500 $ pe 5k);
- țintă 8% / 5% (400 $ / 250 $ pe 5k, confirmat în panoul The5ers pentru Faza 1);
- 3 zile profitabile de cel puțin 0,5% (25 $ pe 5k);
- inactivitate: 30 de zile întregi de la ultimul trade;
- trade-urile din fereastra de ±2 minute la știri.

**LucidFlex** (futures CME, după support.lucidtrading.com, octombrie 2026):
- țintă și Max Loss Limit pe mărimi: 25K 1.250 $ / 1.000 $, 50K 3.000 $ / 2.000 $, 100K 6.000 $ / 3.000 $, 150K 9.000 $ / 4.500 $;
- MLL trailing EOD, blocat la balanța inițială + 100 $ după depășirea Initial Trail Balance (de ex. 26.100 $ pe 25K) sau după prima plată;
- limita zilnică opțională, cu încălcare „soft” (blocat până la sesiunea următoare);
- consistență în evaluare: cea mai bună zi / profitul total ≤ 40% (sau 50%), de unde rezultă minimum 3 (sau 2) zile;
- contracte: maximul complet în evaluare, plan de scalare după profit pe contul finanțat;
- plăți pe contul finanțat: 5 zile pe ciclu cu profit minim (100–250 $), P&L pozitiv pe ciclu, minim 500 $, maxim 50% din profit plafonat (1.000–3.000 $), maximum 5 plăți, împărțire 90/10;
- ziua de sesiune se calculează automat (după 17:00 ora New York-ului începe ziua următoare);
- inactivitate de 30 de zile fără P&L ≥ 1 $ (sursă secundară).

## Ce mai face
Statistici (rată de câștig, profit factor, R mediu, cea mai bună și cea mai slabă zi), grafic al balanței cu pragul de pierdere, calculator de lot / contracte (forex, XAUUSD, MES/ES, MNQ/NQ, MGC/GC, MCL/CL), mai multe conturi, export JSON/CSV și import JSON.

## Limitări importante
- Jurnalul vede doar trade-urile **închise**. Limitele firmelor se aplică și pe pozițiile deschise. Panoul oficial al fiecărei firme rămâne sursa de adevăr.
- Toate valorile regulilor sunt în obiectul `FIRMS` de la începutul scriptului din `index.html`.
- Regulile marcate „neclar” în fila „Reguli” apar contradictoriu în surse. Verifică-le pe the5ers.com și pe lucidtrading.com.
