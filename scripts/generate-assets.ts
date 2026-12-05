import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

// 1. Minimalist monochrome PNG generator for AURIX PWA icons (zero external deps)
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function generateAurixIconPng(size: number, maskable: boolean): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const pad = maskable ? 0.22 : 0.12;
  const cx = size / 2;
  const cy = size / 2;
  const scale = size * (1 - pad * 2);

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      // Base obsidian #080808
      let r = 8;
      let g = 8;
      let b = 8;

      // Subtle architectural inner frame
      const borderInset = Math.round(size * (maskable ? 0.14 : 0.06));
      const borderWidth = Math.max(1, Math.round(size * 0.008));
      const onBorderX =
        (x >= borderInset && x < borderInset + borderWidth) ||
        (x <= size - borderInset && x > size - borderInset - borderWidth);
      const onBorderY =
        (y >= borderInset && y < borderInset + borderWidth) ||
        (y <= size - borderInset && y > size - borderInset - borderWidth);
      const inBox =
        x >= borderInset &&
        x <= size - borderInset &&
        y >= borderInset &&
        y <= size - borderInset;
      if (inBox && (onBorderX || onBorderY)) {
        r = 44;
        g = 44;
        b = 44;
      }

      // Crisp geometric "A" monogram normalized in [-0.5, 0.5]
      const nx = (x - cx) / scale;
      const ny = (y - cy) / scale;

      // Outer triangle legs of A: apex (0, -0.38), left (-0.32, 0.36), right (0.32, 0.36)
      if (ny >= -0.38 && ny <= 0.36) {
        const t = (ny + 0.38) / 0.74;
        const outerHalf = t * 0.34;
        const stroke = 0.095;
        const absX = Math.abs(nx);
        const onLeg = absX <= outerHalf && absX >= Math.max(0, outerHalf - stroke);
        const onBar = ny >= 0.08 && ny <= 0.175 && absX <= outerHalf - 0.02;
        if (onLeg || onBar) {
          r = 245;
          g = 245;
          b = 245;
        }
      }

      // Silver focal dot below crossbar
      const dx = nx;
      const dy = ny - 0.29;
      if (dx * dx + dy * dy <= 0.032 * 0.032) {
        r = 160;
        g = 160;
        b = 160;
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 6 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// 2. Real musical stereo WAV synthesizer for AURIX Originals royalty-free audio
interface TrackSynthSpec {
  filename: string;
  durationSec: number;
  bpm: number;
  chords: number[][];
  melody: number[];
  style: 'ambient' | 'piano' | 'electronic' | 'lofi' | 'pulse';
}

function generateMusicalWav(spec: TrackSynthSpec): Buffer {
  const sampleRate = 22050;
  const numChannels = 2;
  const bitsPerSample = 16;
  const numSamples = Math.floor(sampleRate * spec.durationSec);
  const dataSize = numSamples * numChannels * (bitsPerSample / 8);
  const buffer = Buffer.alloc(44 + dataSize);

  // WAV Header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * (bitsPerSample / 8), 28);
  buffer.writeUInt16LE(numChannels * (bitsPerSample / 8), 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  const beatSec = 60 / spec.bpm;
  const chordDur = beatSec * 4;
  const stepDur = beatSec / 2;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const fadeIn = Math.min(1, t / 1.5);
    const fadeOut = Math.min(1, Math.max(0, (spec.durationSec - t) / 2.2));
    const masterEnv = fadeIn * fadeOut;

    const chordIdx = Math.floor(t / chordDur) % spec.chords.length;
    const chord = spec.chords[chordIdx];
    const chordLocalT = t % chordDur;
    const chordEnv = Math.min(1, chordLocalT / 0.35) * Math.exp(-chordLocalT * 0.25);

    let left = 0;
    let right = 0;

    // Warm stereo pad / harmonic bed
    for (let c = 0; c < chord.length; c++) {
      const freq = chord[c];
      const detune = (c % 2 === 0 ? 1 : -1) * 0.45;
      const panL = 0.45 + 0.15 * Math.sin(c * 1.3 + t * 0.15);
      const panR = 1 - panL;
      const wave =
        Math.sin(2 * Math.PI * (freq + detune) * t) * 0.65 +
        Math.sin(2 * Math.PI * freq * 2 * t) * 0.22 +
        Math.sin(2 * Math.PI * freq * 0.5 * t) * 0.18;
      left += wave * chordEnv * panL * 0.22;
      right += wave * chordEnv * panR * 0.22;
    }

    // Melodic motif / piano hammer or synth pluck
    const stepIdx = Math.floor(t / stepDur);
    const noteFreq = spec.melody[stepIdx % spec.melody.length];
    const noteLocalT = t % stepDur;
    if (noteFreq > 0) {
      const decay = spec.style === 'piano' ? 4.8 : spec.style === 'ambient' ? 2.4 : 6.2;
      const attack = Math.min(1, noteLocalT / 0.015);
      const env = attack * Math.exp(-noteLocalT * decay);
      const tone =
        Math.sin(2 * Math.PI * noteFreq * t) * 0.72 +
        Math.sin(2 * Math.PI * noteFreq * 2 * t) * 0.2 +
        Math.sin(2 * Math.PI * noteFreq * 3 * t) * 0.08;
      const stereoShift = Math.sin(stepIdx * 0.9) * 0.22;
      left += tone * env * (0.5 - stereoShift) * 0.38;
      right += tone * env * (0.5 + stereoShift) * 0.38;
    }

    // Subtle rhythmic pulse for electronic / lofi / pulse styles
    if (spec.style === 'electronic' || spec.style === 'pulse' || spec.style === 'lofi') {
      const beatT = t % beatSec;
      const kickEnv = Math.exp(-beatT * 18);
      const kickFreq = 52 + 88 * Math.exp(-beatT * 28);
      const kick = Math.sin(2 * Math.PI * kickFreq * beatT) * kickEnv * 0.26;
      left += kick;
      right += kick;

      // Soft off-beat shimmer pulse
      const offT = (t + beatSec * 0.5) % beatSec;
      if (offT < 0.04) {
        const pulse = Math.sin(2 * Math.PI * 1840 * offT) * Math.exp(-offT * 70) * 0.05;
        left += pulse * 0.7;
        right += pulse * 1.1;
      }
    }

    const sL = Math.max(-0.95, Math.min(0.95, left * masterEnv));
    const sR = Math.max(-0.95, Math.min(0.95, right * masterEnv));
    const offset = 44 + i * 4;
    buffer.writeInt16LE(Math.round(sL * 32767), offset);
    buffer.writeInt16LE(Math.round(sR * 32767), offset + 2);
  }

  return buffer;
}

const publicDir = path.resolve('public');
const audioDir = path.resolve('public/audio');
fs.mkdirSync(audioDir, { recursive: true });

// Write PWA PNG icons
fs.writeFileSync(path.join(publicDir, 'pwa-192x192.png'), generateAurixIconPng(192, false));
fs.writeFileSync(path.join(publicDir, 'pwa-512x512.png'), generateAurixIconPng(512, false));
fs.writeFileSync(
  path.join(publicDir, 'pwa-maskable-512x512.png'),
  generateAurixIconPng(512, true)
);
fs.writeFileSync(path.join(publicDir, 'apple-touch-icon.png'), generateAurixIconPng(180, false));

// Write 8 distinct original stereo WAV compositions
const specs: TrackSynthSpec[] = [
  {
    filename: 'nocturne-in-glass.wav',
    durationSec: 36,
    bpm: 74,
    style: 'piano',
    chords: [
      [130.81, 196.0, 246.94, 329.63], // Cmaj7
      [110.0, 164.81, 220.0, 261.63], // Am7
      [87.31, 130.81, 174.61, 220.0], // Fmaj7
      [98.0, 146.83, 196.0, 246.94], // G6
    ],
    melody: [523.25, 0, 493.88, 392.0, 329.63, 0, 392.0, 440.0, 523.25, 0, 659.25, 587.33, 493.88, 0, 392.0, 0],
  },
  {
    filename: 'monolith-drift.wav',
    durationSec: 36,
    bpm: 92,
    style: 'electronic',
    chords: [
      [110.0, 164.81, 246.94, 329.63], // Am9
      [87.31, 130.81, 196.0, 261.63], // Fmaj9
      [98.0, 146.83, 220.0, 293.66], // Gsus2
      [82.41, 123.47, 196.0, 246.94], // Em7
    ],
    melody: [440.0, 523.25, 0, 659.25, 587.33, 0, 493.88, 440.0, 392.0, 0, 440.0, 523.25, 659.25, 0, 587.33, 493.88],
  },
  {
    filename: 'basalt-mist.wav',
    durationSec: 36,
    bpm: 66,
    style: 'ambient',
    chords: [
      [73.42, 146.83, 220.0, 261.63], // Dm7
      [116.54, 174.61, 220.0, 293.66], // Bbmaj7
      [65.41, 130.81, 196.0, 246.94], // Cmaj7
      [110.0, 164.81, 220.0, 261.63], // Am7
    ],
    melody: [293.66, 0, 349.23, 0, 440.0, 0, 392.0, 349.23, 329.63, 0, 293.66, 0, 261.63, 0, 220.0, 0],
  },
  {
    filename: 'silver-frequency.wav',
    durationSec: 36,
    bpm: 112,
    style: 'pulse',
    chords: [
      [82.41, 164.81, 246.94, 293.66], // Em7
      [65.41, 130.81, 196.0, 246.94], // Cmaj7
      [98.0, 196.0, 246.94, 293.66], // G
      [73.42, 146.83, 220.0, 293.66], // Dsus2
    ],
    melody: [329.63, 392.0, 493.88, 0, 587.33, 493.88, 392.0, 0, 523.25, 493.88, 392.0, 329.63, 293.66, 0, 329.63, 0],
  },
  {
    filename: 'velvet-static.wav',
    durationSec: 36,
    bpm: 84,
    style: 'lofi',
    chords: [
      [92.5, 138.59, 185.0, 220.0], // F#m7
      [123.47, 185.0, 220.0, 277.18], // Bm7
      [82.41, 123.47, 164.81, 207.65], // E7
      [110.0, 164.81, 207.65, 277.18], // Amaj7
    ],
    melody: [440.0, 0, 369.99, 329.63, 277.18, 0, 329.63, 369.99, 440.0, 493.88, 0, 440.0, 369.99, 0, 329.63, 0],
  },
  {
    filename: 'still-water-etude.wav',
    durationSec: 36,
    bpm: 70,
    style: 'piano',
    chords: [
      [87.31, 130.81, 174.61, 220.0], // Fmaj7
      [98.0, 146.83, 196.0, 246.94], // G6
      [110.0, 164.81, 196.0, 261.63], // Am7
      [82.41, 123.47, 164.81, 196.0], // Em7
    ],
    melody: [523.25, 440.0, 392.0, 0, 349.23, 392.0, 440.0, 0, 587.33, 523.25, 440.0, 0, 392.0, 329.63, 0, 0],
  },
  {
    filename: 'obsidian-horizon.wav',
    durationSec: 36,
    bpm: 104,
    style: 'electronic',
    chords: [
      [65.41, 130.81, 155.56, 196.0], // Cm7
      [103.83, 155.56, 196.0, 261.63], // Abmaj7
      [116.54, 174.61, 233.08, 293.66], // Bb
      [98.0, 146.83, 196.0, 233.08], // Gm7
    ],
    melody: [523.25, 0, 466.16, 392.0, 311.13, 0, 349.23, 392.0, 466.16, 0, 523.25, 587.33, 466.16, 0, 392.0, 0],
  },
  {
    filename: 'kinetic-silence.wav',
    durationSec: 36,
    bpm: 78,
    style: 'ambient',
    chords: [
      [146.83, 220.0, 277.18, 329.63], // Dmaj9
      [123.47, 185.0, 220.0, 293.66], // Bm7
      [98.0, 146.83, 185.0, 246.94], // Gmaj7
      [110.0, 164.81, 220.0, 277.18], // A6
    ],
    melody: [587.33, 0, 554.37, 493.88, 440.0, 0, 369.99, 440.0, 493.88, 0, 587.33, 659.25, 554.37, 0, 440.0, 0],
  },
];

for (const spec of specs) {
  const wav = generateMusicalWav(spec);
  fs.writeFileSync(path.join(audioDir, spec.filename), wav);
}

console.log(`Generated 4 PWA icons and ${specs.length} stereo WAV tracks in public/audio.`);
