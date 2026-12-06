# Thai Tone Lab

Prototip mobil, într-un singur ecran, pentru cuvântul **หนึ่ง** („unu”). Nu are backend. Interfața urmează fluxul: ascultă modelul → înregistrează → ascultă ambele versiuni → compară → încearcă din nou.

## Pornire

Necesită Node.js 20 sau mai nou.

```sh
npm install
npm run dev
```

Deschide URL-ul local afișat de Vite. Accesul la microfon funcționează pe `localhost` sau HTTPS. Pentru o versiune compilată: `npm run build`, apoi `npm run preview`.

## Publicare pe GitHub Pages

Repository-ul `SkylineStudio12/thai-tone-lab` folosește GitHub Actions pentru a construi și publica automat la fiecare push pe `main`. După primul deploy, pagina este la `https://skylinestudio12.github.io/thai-tone-lab/`. Pe telefon, microfonul este disponibil prin HTTPS după acordarea permisiunii.

## Comportament și limite

- Modelul audio este `public/audio/nueng.mp3`: pronunție generată cu AI (Microsoft Edge TTS, vocea neuronală `th-TH-PremwadeeNeural`, viteză -15%), etichetată în pagină „Pronunție generată cu AI”. Este temporară: pentru înregistrarea unui vorbitor nativ, înlocuiește fișierul (același nume) și setează `MODEL_SOURCE = 'native'` în `src/main.ts`.
- Dacă fișierul nu se încarcă, folosește o voce `th-*` din Web Speech API-ul browserului. Dacă nici aceasta nu există, pagina afișează „Demo tehnic” și nu oferă feedback despre pronunția thai.
- În demo-ul tehnic, butonul de ascultare continuă spre înregistrare, apoi permite redarea propriei înregistrări; nu cere comparație sau feedback thai.
- La pornire, pagina măsoară cu Pitchy conturul de înălțime din `nueng.mp3` și îl desenează ca linie punctată. Feedback-ul compară schimbarea relativă (în octave, între prima și ultima treime a porțiunii vocale) a înregistrării cu cea a modelului, cu o toleranță de max(0,15; 35% din mișcarea modelului). Dacă modelul vine din vocea browserului (fără fișier), linia este un ghid vizual fix și feedback-ul nu dă indicații de direcție.
- „Compară” devine disponibil doar după ce înregistrarea proprie și modelul s-au redat complet; în timpul redării butoanele sunt dezactivate.
- Semnalul clar se evaluează pe porțiunea vocală, nu pe toată înregistrarea: liniștea înainte și după silabă nu mai duce la „semnal neclar”.
- Pentru microfon folosește Web Audio API, MediaRecorder și Pitchy. Graficul urmărește frecvența fundamentală în timp (înălțimea vocii), nu amplitudinea (volumul). Comparația folosește schimbarea relativă a vocii fiecărei persoane, nu compară frecvențele absolute dintre persoane.
- Pictogramele interfeței provin din pachetul oficial Lucide (`lucide`); nu sunt desenate manual.
- Feedback-ul nu este scor și nu declară pronunția corectă. Când urmărirea pitch-ului este clară oferă cel mult un indiciu; la liniște, zgomot sau semnal neclar cere o nouă încercare.
- Blob-ul înregistrării există doar în memoria paginii și este revocat la reînregistrare sau la închiderea paginii. Înregistrarea nu este încărcată și nu este salvată persistent. Microfonul este oprit la oprirea înregistrării. Redarea modelului este dezactivată cât timp microfonul înregistrează sau se oprește.
- Permisiunea refuzată explică verificarea setărilor browserului. O înregistrare prea scurtă sau liniștită primește îndemnul să încerce din nou.
- Semnalul neclar este detectat imediat la oprire și oferă direct reînregistrarea; cât timp permisiunea microfonului este în curs, butonul este blocat pentru a preveni porniri duplicate. O scurtă stare de închidere împiedică o atingere dublă să pornească redarea accidental.

## Verificare efectuată

- `npm install`
- `npm run build` (TypeScript și build Vite)
- `git diff --check`
- Chrome headless la 375×667 cu flux audio Web Audio sintetic: fallback fără voce thai, semnal neclar, contururi de coborâre și urcare, redare blocată în timpul înregistrării, oprire automată, track-ul microfonului oprit după stop și atingere dublă la înregistrare/oprire.

Nu a fost făcută o probă reală cu microfon sau cu voce thai: disponibilitatea vocii depinde de browser și sistemul de operare.
