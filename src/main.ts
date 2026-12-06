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

function stopModel() {
  modelPlaybackId++;
  modelAudio.pause();
  window.speechSynthesis?.cancel();
  modelSpeaking = false;
}

// Redă modelul și apelează onDone la final (sau la eroare). Întoarce false dacă nu există model.
function speakModel(onDone: () => void) {
  const playbackId = ++modelPlaybackId;
  const done = () => { if (playbackId === modelPlaybackId) onDone(); };
  const viaSpeech = () => {
    if (!nativeVoice) { done(); return; }
    const utterance = new SpeechSynthesisUtterance('หนึ่ง');
    utterance.lang = nativeVoice.lang;
    utterance.voice = nativeVoice;
    utterance.rate = 0.78;
    utterance.onend = utterance.onerror = done;
    window.speechSynthesis.speak(utterance);
  };
  window.speechSynthesis?.cancel();
  if (modelFileOk) {
    modelAudio.pause();
    modelAudio.currentTime = 0;
    modelAudio.onended = done;
    modelAudio.play().catch(() => { if (playbackId === modelPlaybackId) viaSpeech(); });
    return true;
  }
  if (nativeVoice) { viaSpeech(); return true; }
  return false;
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
              ${nativeThai ? '<path class="guide-line" d="M0 45 C75 46 170 54 240 57 S290 59 320 61" />' : '<path class="ghost-line" d="M0 55 H320" />'}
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
  return '<div class="review-actions"><button class="secondary" id="retry">Încearcă din nou <span data-lucide="rotate-ccw"></span></button><button class="primary" id="primary">Ascultă ambele versiuni <span data-lucide="play"></span></button></div><button class="compare" id="compare">Compară <span data-lucide="arrow-down"></span></button>';
}

function pathFor(points: Point[]) {
  const valid = reliablePoints(points);
  if (valid.length < 2) return '';
  const baseline = Math.log2(valid[0].hz);
  const duration = phase === 'recording' ? Math.max(1, performance.now() - recordingStarted) : recordingDuration;
  return valid.map((p, i) => {
    const x = Math.min(320, Math.max(0, p.t / duration * 320));
    const y = Math.min(88, Math.max(8, 48 - (Math.log2(p.hz) - baseline) * 96));
    return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');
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
    if (recordingURL) new Audio(recordingURL).play().catch(() => {});
    if (nativeThai) {
      stopModel();
      const playbackId = modelPlaybackId;
      window.setTimeout(() => {
        if (playbackId === modelPlaybackId && phase === 'review') speakModel(() => {});
      }, recordingDuration + 250);
    }
    heardBoth = nativeThai;
    message = nativeThai ? 'Ascultă conturul celor două voci, apoi compară mișcarea lor.' : 'Demo tehnic: redarea nu are model thai nativ și feedbackul thai este dezactivat.';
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
  const valid = reliablePoints(userPoints);
  const coverage = userPoints.length ? valid.length / userPoints.length : 0;
  const silent = userPoints.filter(p => p.hz === 0).length / Math.max(1, userPoints.length);
  return recordingDuration >= 900 && valid.length >= 12 && coverage >= 0.32 && silent <= 0.62;
}

function finalizeRecording() {
  const valid = reliablePoints(userPoints);
  phase = 'review';
  if (!signalClear || !compared) { render(); return; }
  if (!nativeThai) message = 'Demo tehnic: fără voce thai nativă disponibilă, nu oferim feedback de pronunție.';
  else {
    const bins = 6; const means: (number | null)[] = [];
    for (let b = 0; b < bins; b++) {
      const slice = valid.filter(p => p.t >= recordingDuration * b / bins && p.t < recordingDuration * (b + 1) / bins);
      means.push(slice.length ? slice.reduce((s, p) => s + Math.log2(p.hz), 0) / slice.length : null);
    }
    const beginning = means.slice(0, 2).filter((v): v is number => v !== null);
    const ending = means.slice(-2).filter((v): v is number => v !== null);
    if (!beginning.length || !ending.length) message = 'Semnalul este neclar. Încearcă din nou, într-un loc liniștit.';
    else {
      const movement = ending.reduce((a, b) => a + b, 0) / ending.length - beginning.reduce((a, b) => a + b, 0) / beginning.length;
      if (movement > 0.08) message = 'Încearcă să lași vocea să coboare ușor spre finalul silabei.';
      else if (movement < -0.28) message = 'Încearcă o coborâre mai blândă spre finalul silabei.';
      else if (movement < -0.04) message = 'Vocea coboară ușor spre final; ascultă modelul din nou și observă conturul.';
      else message = 'Încearcă o coborâre ușoară spre finalul silabei.';
    }
  }
  if (phase === 'review') render();
}

function compareVoices() {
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
window.speechSynthesis?.addEventListener('voiceschanged', () => {
  findThaiVoice();
  if (!startingRecording && !recordingActive && !stoppingRecording && phase !== 'recording') render();
});
render();
