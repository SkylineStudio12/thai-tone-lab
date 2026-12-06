import { PitchDetector } from 'pitchy';
import { createIcons, AudioLines, ArrowUpRight, ArrowRight, Play, RotateCcw, Info, ShieldCheck, TriangleAlert, ArrowDown, Square, Circle } from 'lucide';
import './style.css';

type Point = { t: number; hz: number; clarity: number };
type Phase = 'listen' | 'ready' | 'recording' | 'review';

const app = document.querySelector<HTMLDivElement>('#app')!;
let phase: Phase = 'listen';
let nativeThai = false;
let nativeVoice: SpeechSynthesisVoice | undefined;
let modelSpeaking = false;
let modelPlaybackId = 0;
let message = '';
let userPoints: Point[] = [];
let stream: MediaStream | undefined;
let audioContext: AudioContext | undefined;
let animation = 0;
let recordingStarted = 0;
let recordingDuration = 0;
let recordingURL: string | undefined;
let chunks: BlobPart[] = [];
let recorder: MediaRecorder | undefined;
let startingRecording = false;
let stoppingRecording = false;
let recordingActive = false;
let disableReviewUntil = 0;
let signalClear = true;
let heardBoth = false;
let compared = false;

// Pronunția model. Pentru înregistrarea unui vorbitor nativ: înlocuiește public/audio/nueng.mp3
// și schimbă MODEL_SOURCE în 'native'.
const MODEL_SOURCE: 'ai' | 'native' = 'ai';
const modelAudio = new Audio(`${import.meta.env.BASE_URL}audio/nueng.mp3`);
modelAudio.preload = 'auto';
let modelFileOk = true;
modelAudio.addEventListener('error', () => {
  modelFileOk = false;
  findThaiVoice();
  if (!startingRecording && !recordingActive && !stoppingRecording && phase !== 'recording') render();
});

function findThaiVoice() {
  const voices = window.speechSynthesis?.getVoices?.() ?? [];
  nativeVoice = voices.find(v => /^th(-|_)/i.test(v.lang));
  nativeThai = modelFileOk || !!nativeVoice;
}

function modelLabel() {
  if (!nativeThai) return { title: 'Demo tehnic', text: 'Acest dispozitiv nu are o voce thailandeză disponibilă.' };
  if (modelFileOk && MODEL_SOURCE === 'native') return { title: 'Model thailandez', text: 'Ascultă pronunția, apoi urmărește conturul vocii.' };
  if (modelFileOk) return { title: 'Pronunție generată cu AI', text: 'Model temporar, până la înregistrarea unui vorbitor nativ.' };
  return { title: 'Voce thai a dispozitivului', text: 'Voce sintetică a browserului; ascultă și urmărește conturul vocii.' };
}

// Conturul de înălțime măsurat din fișierul model (puncte fiabile, t în ms). Gol dacă analiza nu a reușit.
let modelPoints: Point[] = [];

async function analyzeModel() {
  try {
    const response = await fetch(modelAudio.src);
    if (!response.ok) return;
    const decoded = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await response.arrayBuffer());
    const samples = decoded.getChannelData(0);
    const size = 2048, hop = 512;
    const detector = PitchDetector.forFloat32Array(size); detector.minVolumeAbsolute = 0.015;
    const points: Point[] = [];
    for (let start = 0; start + size <= samples.length; start += hop) {
      const frame = samples.subarray(start, start + size);
      const rms = Math.sqrt(frame.reduce((sum, n) => sum + n * n, 0) / size);
      const [hz, clarity] = detector.findPitch(frame, decoded.sampleRate);
      points.push({ t: start / decoded.sampleRate * 1000, hz: rms > 0.007 ? hz : 0, clarity: rms > 0.007 ? clarity : 0 });
    }
    const valid = reliablePoints(points);
    if (valid.length < 8) return;
    modelPoints = valid;
    if (!startingRecording && !recordingActive && !stoppingRecording && phase !== 'recording') render();
  } catch {
    modelPoints = [];
  }
}

let userAudio: HTMLAudioElement | undefined;
let playingBoth = false;

function stopModel() {
  modelPlaybackId++;
  modelAudio.pause();
  userAudio?.pause();
  window.speechSynthesis?.cancel();
  modelSpeaking = false;
  playingBoth = false;
}

// Redă modelul și apelează onDone(true) la final, onDone(false) la eroare. Întoarce false dacă nu există model.
function speakModel(onDone: (ok: boolean) => void) {
  const playbackId = ++modelPlaybackId;
  const done = (ok: boolean) => { if (playbackId === modelPlaybackId) onDone(ok); };
  const viaSpeech = () => {
    if (!nativeVoice) { done(false); return; }
    const utterance = new SpeechSynthesisUtterance('หนึ่ง');
    utterance.lang = nativeVoice.lang;
    utterance.voice = nativeVoice;
    utterance.rate = 0.78;
    utterance.onend = () => done(true);
    utterance.onerror = () => done(false);
    window.speechSynthesis.speak(utterance);
  };
  window.speechSynthesis?.cancel();
  if (modelFileOk) {
    modelAudio.pause();
    modelAudio.currentTime = 0;
    modelAudio.onended = () => done(true);
    modelAudio.play().catch(() => { if (playbackId === modelPlaybackId) viaSpeech(); });
    return true;
  }
  if (nativeVoice) { viaSpeech(); return true; }
  return false;
}

// Redă înregistrarea utilizatorului, apoi modelul. Compararea devine posibilă doar după ce ambele s-au terminat.
function playBoth() {
  stopModel();
  if (!recordingURL) {
    message = 'Înregistrarea nu este disponibilă. Încearcă din nou.';
    render(); return;
  }
  playingBoth = true;
  heardBoth = false;
  compared = false;
  message = 'Ascultă întâi înregistrarea ta, apoi modelul.';
  let chainId = modelPlaybackId;
  const finish = (ok: boolean) => {
    if (chainId !== modelPlaybackId || !playingBoth) return;
    window.clearTimeout(guard);
    // Eșecul (eroare sau expirare) este terminal: oprește tot sunetul și ignoră evenimentele întârziate.
    if (!ok) stopModel();
    playingBoth = false;
    heardBoth = ok;
    message = ok
      ? 'Ai ascultat ambele versiuni. Apasă Compară ca să vezi diferența de mișcare.'
      : 'Redarea nu s-a încheiat. Ascultă din nou ambele versiuni.';
    render();
  };
  const guard = window.setTimeout(() => finish(false), recordingDuration + 12000);
  userAudio = new Audio(recordingURL);
  userAudio.onended = () => {
    if (chainId !== modelPlaybackId) return;
    window.setTimeout(() => {
      if (chainId !== modelPlaybackId || !playingBoth) return;
      const started = speakModel(ok => finish(ok));
      chainId = modelPlaybackId;
      if (!started) finish(false);
    }, 250);
  };
  userAudio.onerror = () => finish(false);
  userAudio.play().catch(() => finish(false));
  render();
}

function voicedSpan(valid: Point[]) {
  return { t0: valid[0].t, t1: valid[valid.length - 1].t };
}

function meanLog(points: Point[]) {
  return points.length ? points.reduce((sum, p) => sum + Math.log2(p.hz), 0) / points.length : null;
}

// Schimbarea de înălțime (în octave) între prima și ultima treime a porțiunii vocale.
function movement(valid: Point[]) {
  if (valid.length < 6) return null;
  const { t0, t1 } = voicedSpan(valid);
  const span = t1 - t0;
  if (span <= 0) return null;
  const start = meanLog(valid.filter(p => p.t <= t0 + span / 3));
  const end = meanLog(valid.filter(p => p.t >= t0 + span * 2 / 3));
  return start === null || end === null ? null : end - start;
}

// Desenează conturul relativ: porțiunea vocală pe toată lățimea, înălțimea față de începutul silabei.
function contourPath(valid: Point[]) {
  if (valid.length < 2) return '';
  const { t0, t1 } = voicedSpan(valid);
  const span = Math.max(1, t1 - t0);
  const baseline = meanLog(valid.filter(p => p.t <= t0 + span / 6)) ?? Math.log2(valid[0].hz);
  return valid.map((p, i) => {
    const x = (p.t - t0) / span * 320;
    const y = Math.min(88, Math.max(8, 30 - (Math.log2(p.hz) - baseline) * 56));
    return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');
}

function render() {
  const canRecord = !!navigator.mediaDevices?.getUserMedia && !!window.AudioContext;
  app.innerHTML = `
    <main class="shell">
      <header class="top"><span class="brand-mark" aria-hidden="true"><i data-lucide="audio-lines"></i></span><span>TON / THAI</span><span class="step-count">01 <i>/ 01</i></span></header>
      <section class="lesson" aria-labelledby="word">
        <div class="eyebrow"><span class="dot"></span> ASCULTĂ ȘI SIMTE MIȘCAREA</div>
        <h1 id="word" lang="th">หนึ่ง</h1>
        <p class="transcription">nʉ̀ng <span>·</span> unu</p>
        <div class="listen-card">
          <div class="sound-icon" aria-hidden="true"><i data-lucide="${phase === 'listen' ? 'audio-lines' : 'arrow-up-right'}"></i></div>
          <div class="listen-copy"><strong>${modelLabel().title}</strong><span>${modelLabel().text}</span></div>
          <button class="play-button" id="play" aria-label="Ascultă modelul" ${startingRecording || recordingActive || stoppingRecording ? 'disabled' : ''}><i data-lucide="play"></i></button>
        </div>
        <div class="graph-card">
          <div class="graph-head"><span>ÎNĂLȚIMEA VOCII</span><span class="unit">relativă în timp <b data-lucide="arrow-up-right"></b></span></div>
          <div class="chart" aria-label="Graficul înălțimii vocii în timp">
            <div class="chart-y"><span>mai sus</span><span>mai jos</span></div>
            <svg viewBox="0 0 320 96" preserveAspectRatio="none" role="img" aria-label="Conturul mișcării vocii">
              <path class="gridline" d="M0 24H320 M0 48H320 M0 72H320" />
              ${!nativeThai ? '<path class="ghost-line" d="M0 55 H320" />' : `<path class="guide-line" d="${modelFileOk && modelPoints.length ? contourPath(modelPoints) : 'M0 45 C75 46 170 54 240 57 S290 59 320 61'}" />`}
              <path class="voice-line" d="${phase === 'review' ? pathFor(userPoints) : ''}" />
              ${phase === 'recording' ? '<circle class="live-dot" cx="300" cy="16" r="4" />' : ''}
            </svg>
            <div class="chart-x"><span>început</span><span>timp</span><span>sfârșit</span></div>
          </div>
          <p class="graph-note">${nativeThai ? 'Linia punctată este un contur orientativ · comparăm mișcarea, nu frecvența dintre persoane.' : 'Urmărim înălțimea vocii în timp, nu volumul.'}</p>
        </div>
        ${!nativeThai ? '<div class="demo-note"><span><i data-lucide="info"></i></span><span>Demo tehnic: redarea locală nu are model audio nativ. Nu oferim feedback de pronunție thai.</span></div>' : ''}
        <div class="feedback" aria-live="polite">${message ? `<span class="feedback-mark"><i data-lucide="${message.startsWith('Semnal') || message.startsWith('Microfon') ? 'triangle-alert' : 'arrow-up-right'}"></i></span><span>${message}</span>` : ''}</div>
        <div class="actions">${actionMarkup(canRecord)}</div>
        <p class="privacy"><span><i data-lucide="shield-check"></i></span> Audio-ul rămâne în această pagină și nu este trimis sau salvat. Microfonul se oprește după înregistrare.</p>
      </section>
      <footer><span>O EXPERIMENTARE CU TONURILE</span><span>1 CUVÂNT · FĂRĂ SCOR</span></footer>
    </main>`;
  createIcons({ icons: { AudioLines, ArrowUpRight, ArrowRight, Play, RotateCcw, Info, ShieldCheck, TriangleAlert, ArrowDown, Square, Circle } });
  document.querySelector('#play')?.addEventListener('click', playModel);
  document.querySelector('#primary')?.addEventListener('click', primaryAction);
  document.querySelector('#retry')?.addEventListener('click', reset);
  document.querySelector('#compare')?.addEventListener('click', compareVoices);
}

function actionMarkup(canRecord: boolean) {
  if (!canRecord) return '<button class="primary" disabled>Înregistrarea nu este disponibilă</button>';
  if (startingRecording) return '<button class="primary" disabled>Se conectează microfonul…</button>';
  if (stoppingRecording) return '<button class="primary" disabled>Se încheie înregistrarea…</button>';
  if (recordingActive || recorder?.state === 'recording') return '<button class="primary recording" id="primary">Oprește înregistrarea <span data-lucide="square"></span></button>';
  if (phase === 'review' && Date.now() < disableReviewUntil) return '<button class="primary" disabled>Înregistrarea s-a oprit</button>';
  if (modelSpeaking) return '<button class="primary" disabled>Ascultă modelul…</button>';
  if (phase === 'listen') return '<button class="primary" id="primary">Ascultă modelul <span data-lucide="arrow-right"></span></button>';
  if (phase === 'ready') return '<button class="primary" id="primary">Înregistrează <span data-lucide="circle"></span></button>';
  if (phase === 'recording') return '<button class="primary recording" id="primary">Oprește înregistrarea <span data-lucide="square"></span></button>';
  if (!signalClear) return '<button class="secondary retry-only" id="retry">Încearcă din nou <span data-lucide="rotate-ccw"></span></button>';
  if (!nativeThai) return '<div class="review-actions"><button class="secondary" id="retry">Încearcă din nou <span data-lucide="rotate-ccw"></span></button><button class="primary" id="primary">Ascultă înregistrarea <span data-lucide="play"></span></button></div>';
  if (playingBoth) return '<div class="review-actions"><button class="secondary" id="retry">Încearcă din nou <span data-lucide="rotate-ccw"></span></button><button class="primary" disabled>Se redau versiunile…</button></div><button class="compare" disabled>Compară <span data-lucide="arrow-down"></span></button>';
  return '<div class="review-actions"><button class="secondary" id="retry">Încearcă din nou <span data-lucide="rotate-ccw"></span></button><button class="primary" id="primary">Ascultă ambele versiuni <span data-lucide="play"></span></button></div><button class="compare" id="compare">Compară <span data-lucide="arrow-down"></span></button>';
}

function pathFor(points: Point[]) {
  return contourPath(reliablePoints(points));
}

function reliablePoints(points: Point[]) {
  const candidates = points.filter(p => p.clarity > 0.82 && p.hz >= 55 && p.hz <= 700);
  return candidates.filter((point, index) => {
    const neighborhood = candidates.slice(Math.max(0, index - 2), Math.min(candidates.length, index + 3)).map(p => Math.log2(p.hz)).sort((a, b) => a - b);
    const middle = neighborhood[Math.floor(neighborhood.length / 2)];
    return Math.abs(Math.log2(point.hz) - middle) <= 0.20;
  });
}

function playModel() {
  if (startingRecording || stoppingRecording || recordingActive || recorder?.state === 'recording' || phase === 'recording') return;
  if (!nativeThai) {
    message = 'Demo tehnic: fără model audio nativ, exercițiul nu oferă feedback de thai.';
    phase = 'ready';
    render(); return;
  }
  if (phase === 'review') {
    // În ecranul de rezultat, ▶ doar reascultă modelul; nu pierde înregistrarea și nici comparația.
    stopModel();
    speakModel(() => {});
    render(); return;
  }
  modelSpeaking = true;
  phase = 'listen';
  message = 'Ascultă conturul vocii modelului, apoi înregistrează-te.';
  const started = speakModel(() => {
    if (!modelSpeaking) return;
    modelSpeaking = false;
    phase = 'ready';
    render();
  });
  if (!started) { modelSpeaking = false; phase = 'ready'; }
  render();
}

async function primaryAction() {
  if (recordingActive || recorder?.state === 'recording') { stopRecording(); return; }
  if (Date.now() < disableReviewUntil) return;
  if (phase === 'listen') { playModel(); return; }
  if (phase === 'ready') { await startRecording(); return; }
  if (phase === 'recording') { stopRecording(); return; }
  if (phase === 'review') {
    if (playingBoth) return;
    if (nativeThai) { playBoth(); return; }
    stopModel();
    if (recordingURL) { userAudio = new Audio(recordingURL); userAudio.play().catch(() => {}); }
    message = 'Demo tehnic: redarea nu are model thai nativ și feedbackul thai este dezactivat.';
    render();
  }
}

async function startRecording() {
  if (startingRecording || phase !== 'ready') return;
  stopModel();
  startingRecording = true;
  signalClear = true;
  message = '';
  userPoints = [];
  heardBoth = false; compared = false;
  render();
  try {
    stream = await navigator.mediaDevices.getUserMedia({audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false }});
    audioContext = new AudioContext();
    await audioContext.resume();
    const source = audioContext.createMediaStreamSource(stream);
    const analyser = audioContext.createAnalyser(); analyser.fftSize = 2048; source.connect(analyser);
    const detector = PitchDetector.forFloat32Array(analyser.fftSize); detector.minVolumeAbsolute = 0.015;
    const buffer = new Float32Array(detector.inputLength);
    chunks = [];
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
    recorder = new MediaRecorder(stream, mime ? {mimeType: mime} : undefined);
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      if (recordingURL) URL.revokeObjectURL(recordingURL);
      recordingURL = chunks.length ? URL.createObjectURL(new Blob(chunks, {type: recorder?.mimeType || 'audio/webm'})) : undefined;
      stream?.getTracks().forEach(track => track.stop());
      stream = undefined;
      void audioContext?.close(); audioContext = undefined;
      stoppingRecording = false;
      finalizeRecording();
    };
    startingRecording = false;
    phase = 'recording'; recordingStarted = performance.now(); recorder.start(); recordingActive = true; render();
    const tick = () => {
      if (!recordingActive || !audioContext) return;
      analyser.getFloatTimeDomainData(buffer);
      const [hz, clarity] = detector.findPitch(buffer, audioContext.sampleRate);
      const rms = Math.sqrt(buffer.reduce((sum, n) => sum + n * n, 0) / buffer.length);
      userPoints.push({t: performance.now() - recordingStarted, hz: rms > 0.007 ? hz : 0, clarity: rms > 0.007 ? clarity : 0});
      if (performance.now() - recordingStarted >= 5000) { stopRecording(); return; }
      const line = document.querySelector<SVGPathElement>('.voice-line');
      if (line) line.setAttribute('d', pathFor(userPoints));
      animation = requestAnimationFrame(tick);
    };
    animation = requestAnimationFrame(tick);
  } catch (error) {
    startingRecording = false;
    recordingActive = false;
    stream?.getTracks().forEach(track => track.stop()); stream = undefined;
    message = error instanceof DOMException && error.name === 'NotAllowedError'
      ? 'Microfonul nu a fost permis. Activează accesul în setările browserului și încearcă din nou.'
      : 'Microfonul nu a pornit. Verifică permisiunea și conexiunea audio, apoi încearcă din nou.';
    phase = 'ready'; render();
  }
}

function stopRecording() {
  if (!recordingActive && recorder?.state !== 'recording' && phase !== 'recording') return;
  recordingActive = false;
  cancelAnimationFrame(animation);
  stoppingRecording = true;
  disableReviewUntil = Date.now() + 500;
  recordingDuration = Math.min(5000, performance.now() - recordingStarted);
  signalClear = hasClearSignal();
  if (recorder?.state === 'recording') recorder.stop();
  if (!signalClear) message = 'Semnalul este neclar sau prea scurt. Încearcă din nou, mai aproape de microfon și într-un loc liniștit.';
  else message = nativeThai
    ? 'Înregistrarea s-a încheiat. Ascultă ambele versiuni, apoi compară mișcarea vocii.'
    : 'Înregistrarea s-a încheiat. Poți asculta înregistrarea sau încerca din nou.';
  if (audioContext) void audioContext.close();
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined; audioContext = undefined;
  phase = 'review';
  render();
  window.setTimeout(() => { if (phase === 'review' && !stoppingRecording) render(); }, 520);
}

function hasClearSignal() {
  // Liniștea înainte și după silabă este normală: măsurăm acoperirea doar în porțiunea vocală.
  const valid = reliablePoints(userPoints);
  if (recordingDuration < 900 || valid.length < 12) return false;
  const { t0, t1 } = voicedSpan(valid);
  const inSpan = userPoints.filter(p => p.t >= t0 && p.t <= t1).length;
  return t1 - t0 >= 250 && valid.length / Math.max(1, inSpan) >= 0.5;
}

function finalizeRecording() {
  const valid = reliablePoints(userPoints);
  phase = 'review';
  if (!signalClear || !compared) { render(); return; }
  if (!nativeThai) message = 'Demo tehnic: fără voce thai nativă disponibilă, nu oferim feedback de pronunție.';
  else {
    // Comparăm schimbarea relativă (în octave) a vocii utilizatorului cu cea măsurată din model.
    const user = movement(valid);
    const model = modelFileOk && modelPoints.length ? movement(modelPoints) : null;
    if (user === null) message = 'Semnalul este neclar. Încearcă din nou, într-un loc liniștit.';
    else if (model === null) message = 'Ascultă din nou ambele versiuni și urmărește cum se mișcă vocea pe silabă.';
    else {
      const tolerance = Math.max(0.15, Math.abs(model) * 0.35);
      const diff = user - model;
      const modelFalls = model < -0.05;
      if (Math.abs(diff) <= tolerance) message = 'Mișcarea vocii tale urmează conturul modelului. Repetă ca să o fixezi.';
      else if (diff > 0) message = modelFalls
        ? (user > 0.05 ? 'Vocea ta urcă spre final, iar modelul coboară. Lasă vocea să coboare spre finalul silabei.' : 'Lasă vocea să coboare mai mult spre final, ca modelul.')
        : 'Vocea ta rămâne mai sus spre final decât modelul. Urmărește conturul și încearcă din nou.';
      else message = modelFalls
        ? 'Vocea ta coboară mai abrupt decât modelul. Încearcă o coborâre mai blândă.'
        : 'Vocea ta coboară spre final mai mult decât modelul. Urmărește conturul și încearcă din nou.';
    }
  }
  if (phase === 'review') render();
}

function compareVoices() {
  if (playingBoth) return;
  if (!heardBoth) {
    message = 'Ascultă mai întâi ambele versiuni, apoi compară mișcarea vocii.';
    render(); return;
  }
  compared = true;
  finalizeRecording();
}

function reset() {
  stopModel();
  if (recordingURL) URL.revokeObjectURL(recordingURL);
  recordingURL = undefined; userPoints = []; recordingDuration = 0; message = ''; phase = 'listen'; startingRecording = false; stoppingRecording = false; recordingActive = false; disableReviewUntil = 0; signalClear = true; heardBoth = false; compared = false; render();
}

window.addEventListener('pagehide', () => {
  stopModel();
  stream?.getTracks().forEach(track => track.stop());
  if (recordingURL) URL.revokeObjectURL(recordingURL);
});
findThaiVoice();
void analyzeModel();
window.speechSynthesis?.addEventListener('voiceschanged', () => {
  findThaiVoice();
  if (!startingRecording && !recordingActive && !stoppingRecording && phase !== 'recording') render();
});
render();
