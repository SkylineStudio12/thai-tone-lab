import { PitchDetector } from 'pitchy';
import './style.css';

type Point = { t: number; hz: number; clarity: number };
type Phase = 'listen' | 'ready' | 'recording' | 'review';

const app = document.querySelector<HTMLDivElement>('#app')!;
let phase: Phase = 'listen';
let nativeThai = false;
let nativeVoice: SpeechSynthesisVoice | undefined;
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
let retrying = false;
let heardBoth = false;
let compared = false;

function findThaiVoice() {
  const voices = window.speechSynthesis?.getVoices?.() ?? [];
  nativeVoice = voices.find(v => /^th(-|_)/i.test(v.lang));
  nativeThai = !!nativeVoice;
}

function render() {
  const canRecord = !!navigator.mediaDevices?.getUserMedia && !!window.AudioContext;
  app.innerHTML = `
    <main class="shell">
      <header class="top"><span class="brand-mark" aria-hidden="true">◒</span><span>TON / THAI</span><span class="step-count">01 <i>/ 01</i></span></header>
      <section class="lesson" aria-labelledby="word">
        <div class="eyebrow"><span class="dot"></span> ASCULTĂ ȘI SIMTE MIȘCAREA</div>
        <h1 id="word" lang="th">หนึ่ง</h1>
        <p class="transcription">nʉ̀ng <span>·</span> unu</p>
        <div class="listen-card">
          <div class="sound-icon" aria-hidden="true">${phase === 'listen' ? '♫' : '↗'}</div>
          <div class="listen-copy"><strong>${nativeThai ? 'Model thailandez' : 'Demo tehnic'}</strong><span>${nativeThai ? 'Ascultă pronunția, apoi urmărește conturul vocii.' : 'Acest dispozitiv nu are o voce thailandeză disponibilă.'}</span></div>
          <button class="play-button" id="play" aria-label="Ascultă modelul">▶</button>
        </div>
        <div class="graph-card">
          <div class="graph-head"><span>ÎNĂLȚIMEA VOCII</span><span class="unit">relativă în timp <b>↗</b></span></div>
          <div class="chart" aria-label="Graficul înălțimii vocii în timp">
            <div class="chart-y"><span>mai sus</span><span>mai jos</span></div>
            <svg viewBox="0 0 320 96" preserveAspectRatio="none" role="img" aria-label="Conturul mișcării vocii">
              <path class="gridline" d="M0 24H320 M0 48H320 M0 72H320" />
          ${phase === 'review' && userPoints.length ? `<path class="voice-line" d="${pathFor(userPoints)}" />` : '<path class="ghost-line" d="M0 57 C40 56 46 40 82 43 S130 61 165 53 S220 48 250 55 S290 45 320 47" />'}
              ${phase === 'recording' ? '<circle class="live-dot" cx="300" cy="16" r="4" />' : ''}
            </svg>
            <div class="chart-x"><span>început</span><span>timp</span><span>sfârșit</span></div>
          </div>
          <p class="graph-note">${phase === 'review' ? 'Conturul tău · frecvențele absolute nu se compară între persoane.' : 'Urmărim cum se mișcă vocea, nu cât de tare este.'}</p>
        </div>
        ${!nativeThai ? '<div class="demo-note"><span>i</span><span>Demo tehnic: redarea locală nu are model audio nativ. Nu oferim feedback de pronunție thai.</span></div>' : ''}
        <div class="feedback" aria-live="polite">${message ? `<span class="feedback-mark">${message.startsWith('Semnal') || message.startsWith('Microfon') ? '!' : '↗'}</span><span>${message}</span>` : ''}</div>
        <div class="actions">${actionMarkup(canRecord)}</div>
        <p class="privacy"><span>⌑</span> Audio-ul rămâne în această pagină și nu este trimis sau salvat. Microfonul se oprește după înregistrare.</p>
      </section>
      <footer><span>O EXPERIMENTARE CU TONURILE</span><span>1 CUVÂNT · FĂRĂ SCOR</span></footer>
    </main>`;
  document.querySelector('#play')?.addEventListener('click', playModel);
  document.querySelector('#primary')?.addEventListener('click', primaryAction);
  document.querySelector('#retry')?.addEventListener('click', reset);
  document.querySelector('#compare')?.addEventListener('click', compareVoices);
}

function actionMarkup(canRecord: boolean) {
  if (!canRecord) return '<button class="primary" disabled>Înregistrarea nu este disponibilă</button>';
  if (phase === 'listen') return '<button class="primary" id="primary">Ascultă modelul <span>→</span></button>';
  if (phase === 'ready') return '<button class="primary" id="primary">Înregistrează <span>●</span></button>';
  if (phase === 'recording') return '<button class="primary recording" id="primary">Oprește înregistrarea <span>■</span></button>';
  return '<div class="review-actions"><button class="secondary" id="retry">Încearcă din nou <span>↻</span></button><button class="primary" id="primary">Ascultă ambele versiuni <span>▶</span></button></div><button class="compare" id="compare">Compară <span>↓</span></button>';
}

function pathFor(points: Point[]) {
  const valid = points.filter(p => p.clarity > 0.82 && p.hz > 0);
  if (valid.length < 2) return '';
  const logs = valid.map(p => Math.log2(p.hz));
  const min = Math.min(...logs), max = Math.max(...logs), range = Math.max(0.35, max - min);
  return valid.map((p, i) => {
    const x = i / (valid.length - 1) * 320;
    const y = 82 - ((Math.log2(p.hz) - min) / range) * 66;
    return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');
}

function playModel() {
  if (!nativeThai || !nativeVoice) {
    message = 'Demo tehnic: fără model audio nativ, exercițiul nu oferă feedback de thai.';
    render(); return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance('หนึ่ง');
  utterance.lang = nativeVoice.lang;
  utterance.voice = nativeVoice;
  utterance.rate = 0.78;
  window.speechSynthesis.speak(utterance);
  message = 'Ascultă conturul vocii modelului, apoi înregistrează-te.';
  if (phase === 'listen') phase = 'ready';
  render();
}

async function primaryAction() {
  if (phase === 'listen') { playModel(); return; }
  if (phase === 'ready') { await startRecording(); return; }
  if (phase === 'recording') { stopRecording(); return; }
  if (phase === 'review') {
    if (recordingURL) new Audio(recordingURL).play().catch(() => {});
    if (nativeThai && nativeVoice) {
      window.setTimeout(() => {
        const utterance = new SpeechSynthesisUtterance('หนึ่ง'); utterance.voice = nativeVoice!; utterance.lang = nativeVoice!.lang; utterance.rate = 0.78; window.speechSynthesis.speak(utterance);
      }, recordingDuration + 250);
    }
    heardBoth = true;
    message = 'Ascultă conturul celor două voci, apoi compară mișcarea lor.';
    render();
  }
}

async function startRecording() {
  message = '';
  userPoints = [];
  retrying = false; heardBoth = false; compared = false;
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
      finalizeRecording();
    };
    phase = 'recording'; recordingStarted = performance.now(); recorder.start(); render();
    const tick = () => {
      if (phase !== 'recording' || !audioContext) return;
      analyser.getFloatTimeDomainData(buffer);
      const [hz, clarity] = detector.findPitch(buffer, audioContext.sampleRate);
      const rms = Math.sqrt(buffer.reduce((sum, n) => sum + n * n, 0) / buffer.length);
      userPoints.push({t: performance.now() - recordingStarted, hz: rms > 0.007 ? hz : 0, clarity: rms > 0.007 ? clarity : 0});
      if (performance.now() - recordingStarted >= 5000) { stopRecording(); return; }
      if (userPoints.length % 10 === 0) render();
      animation = requestAnimationFrame(tick);
    };
    animation = requestAnimationFrame(tick);
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop()); stream = undefined;
    message = error instanceof DOMException && error.name === 'NotAllowedError'
      ? 'Microfonul nu a fost permis. Activează accesul în setările browserului și încearcă din nou.'
      : 'Microfonul nu a pornit. Verifică permisiunea și conexiunea audio, apoi încearcă din nou.';
    phase = 'ready'; render();
  }
}

function stopRecording() {
  cancelAnimationFrame(animation);
  recordingDuration = Math.min(5000, performance.now() - recordingStarted);
  if (recorder?.state === 'recording') recorder.stop();
  else finalizeRecording();
  if (audioContext) void audioContext.close();
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined; audioContext = undefined;
  phase = 'review';
  message = 'Înregistrarea s-a încheiat. Ascultă ambele versiuni, apoi compară mișcarea vocii.';
  render();
}

function finalizeRecording() {
  const valid = userPoints.filter(p => p.hz > 0 && p.clarity > 0.82);
  const duration = recordingDuration;
  const coverage = userPoints.length ? valid.length / userPoints.length : 0;
  const silent = userPoints.filter(p => p.hz === 0).length / Math.max(1, userPoints.length);
  phase = 'review';
  if (!compared) { render(); return; }
  if (!nativeThai) message = 'Demo tehnic: fără voce thai nativă disponibilă, nu oferim feedback de pronunție.';
  else if (duration < 900 || valid.length < 12 || coverage < 0.32 || silent > 0.62) message = 'Semnalul este neclar sau prea scurt. Încearcă din nou, mai aproape de microfon și într-un loc liniștit.';
  else {
    const bins = 6; const means: number[] = [];
    for (let b = 0; b < bins; b++) {
      const slice = valid.filter(p => p.t >= duration * b / bins && p.t < duration * (b + 1) / bins);
      if (slice.length) means.push(slice.reduce((s, p) => s + Math.log2(p.hz), 0) / slice.length);
    }
    const drift = means.length > 1 ? Math.abs(means[means.length - 1] - means[0]) : 0;
    const spread = Math.max(...valid.map(p => Math.log2(p.hz))) - Math.min(...valid.map(p => Math.log2(p.hz)));
    if (spread < 0.16) message = 'Încearcă să lași vocea puțin mai jos și mai așezată pe toată silaba.';
    else if (drift > 0.38) message = 'Încearcă să menții înălțimea vocii mai constantă până la finalul silabei.';
    else message = 'Ascultă din nou ambele versiuni și observă cum se mișcă vocea pe silabă.';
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
  if (recordingURL) URL.revokeObjectURL(recordingURL);
  recordingURL = undefined; userPoints = []; recordingDuration = 0; message = ''; phase = 'listen'; heardBoth = false; compared = false; render();
}

window.addEventListener('pagehide', () => {
  window.speechSynthesis?.cancel();
  stream?.getTracks().forEach(track => track.stop());
  if (recordingURL) URL.revokeObjectURL(recordingURL);
});
findThaiVoice();
window.speechSynthesis?.addEventListener('voiceschanged', () => { findThaiVoice(); render(); });
render();
