# Dizel LJ (PWA)

Statična spletna aplikacija s cenami dizla v ljubljanski regiji. Ne potrebuje strežnika: cene ob vsakem odprtju (in vsakih 30 min) prenese iz javne kopije goriva.si (github.com/stefanb/goriva-data, osvežuje se vsako uro), ker goriva.si ne dovoli klicev iz brskalnika.

Objava: celotno mapo naloži na katerikoli HTTPS statični gostitelj (GitHub Pages, Netlify, Cloudflare Pages). HTTPS je nujen za lokacijo, namestitev na telefon in delovanje brez povezave.

Datoteke: index.html, style.css, app.js (vsa logika), sw.js (brez povezave), manifest.webmanifest, ikone, vendor/leaflet (zemljevid).
Ob spremembi app.js/style.css povečaj V v sw.js (npr. dizel-v2), da telefoni dobijo novo verzijo.
