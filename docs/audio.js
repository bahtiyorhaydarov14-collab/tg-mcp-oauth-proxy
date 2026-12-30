/* Овоз ёзиш: микрофон → 16 кГц WAV. Safari ва Chrome ҳар хил форматда ёзади, Gemini эса WAV'ни аниқ тушунади. */
window.Voice = (() => {
  'use strict';
  const RATE = 16000;
  const MAX_SECONDS = 60;
  const TAIL_MS = 350; // Одам охирги сўзни айтиб тугатмай тугмани босади: унинг думи кесилмасин.

  const supported = () =>
    !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder &&
      (window.AudioContext || window.webkitAudioContext));

  /** Тугма босилган заҳоти чақирилади. onLevel(0..1, сония) ҳар кадрда келади. */
  function open({ onReady, onLevel, onLimit }) {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    ctx.resume().catch(() => {});
    let stream = null;
    let recorder = null;
    let frame = 0;
    let startedAt = 0;
    let peak = 0;
    let closed = false;
    const chunks = [];

    const release = () => {
      closed = true;
      cancelAnimationFrame(frame);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
    const seconds = () => (startedAt ? (performance.now() - startedAt) / 1000 : 0);

    const ready = (async () => {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      if (closed) { stream.getTracks().forEach((t) => t.stop()); return; }
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const wave = new Uint8Array(analyser.fftSize);

      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      recorder.start();
      startedAt = performance.now();
      onReady();

      const tick = () => {
        if (closed) return;
        analyser.getByteTimeDomainData(wave);
        let top = 0;
        for (const v of wave) top = Math.max(top, Math.abs(v - 128) / 128);
        peak = Math.max(peak, top);
        onLevel(top, seconds());
        if (seconds() >= MAX_SECONDS) { onLimit(); return; }
        frame = requestAnimationFrame(tick);
      };
      tick();
    })();

    const cancel = () => {
      release();
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      ctx.close().catch(() => {});
    };

    const finish = async () => {
      const length = seconds();
      await new Promise((done) => setTimeout(done, TAIL_MS));
      if (closed) return null;
      const stopped = new Promise((done) => { recorder.onstop = done; });
      recorder.stop();
      await stopped;
      release();
      const blob = new Blob(chunks, { type: recorder.mimeType });
      try {
        const wav = toWav(await ctx.decodeAudioData(await blob.arrayBuffer()));
        return { seconds: length, peak, mime: 'audio/wav', data: await toBase64(wav) };
      } catch (err) {
        // Ўқиб бўлмаса, телефон ёзган файлнинг ўзи юборилади.
        const type = blob.type.split(';')[0];
        return { seconds: length, peak, mime: type === 'audio/mp4' ? 'audio/m4a' : type || 'audio/m4a', data: await toBase64(blob) };
      } finally {
        ctx.close().catch(() => {});
      }
    };

    return { ready, cancel, finish, seconds };
  }

  function toWav(buffer) {
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
    const step = buffer.sampleRate / RATE;
    const count = Math.floor(buffer.length / step);
    const view = new DataView(new ArrayBuffer(44 + count * 2));
    const text = (at, s) => { for (let i = 0; i < s.length; i += 1) view.setUint8(at + i, s.charCodeAt(i)); };
    text(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); text(8, 'WAVEfmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    text(36, 'data'); view.setUint32(40, count * 2, true);
    for (let i = 0; i < count; i += 1) {
      const from = Math.floor(i * step);
      const to = Math.max(from + 1, Math.min(buffer.length, Math.floor((i + 1) * step)));
      let sum = 0;
      for (const c of channels) for (let j = from; j < to; j += 1) sum += c[j];
      const v = Math.max(-1, Math.min(1, sum / ((to - from) * channels.length)));
      view.setInt16(44 + i * 2, v * 32767, true);
    }
    return new Blob([view], { type: 'audio/wav' });
  }

  function toBase64(blob) {
    return new Promise((done, failed) => {
      const reader = new FileReader();
      reader.onload = () => done(String(reader.result).split(',')[1] || '');
      reader.onerror = () => failed(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  return { supported, open, MAX_SECONDS };
})();
