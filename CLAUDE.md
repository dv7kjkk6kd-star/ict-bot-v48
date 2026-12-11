# ICT bot v48 – web s výsledky

Repozitář: ict-bot-v48

Statický web (GitHub Pages) s výsledky backtestu tradingového robota ICT MNQ v48.
- `data.js` se generuje z exportu TradingView (CSV): `python3 tools/mkdata.py <export.csv> data.js` (vedlejší `trades.json` do repa nepatří).
- Stránky: úvod, `vysledky/`, `tradeify/`, `samouceni/`, `strategie/`; společné `style.css` a `app.js`.
- Kontroly výpočtů (statistiky = TradingView, Tradeify simulace = Python, samoučení = Pine) jsou `console.assert` v `app.js`.
