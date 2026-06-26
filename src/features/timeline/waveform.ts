import { useEffect, useState } from 'react';

export interface WaveformData { peaks: Float32Array; durationMs: number }

const cache = new Map<string, WaveformData>();

export function extractPeaks(channel: Float32Array, bucketCount: number) {
  const peaks = new Float32Array(bucketCount);
  const bucketSize = Math.max(1, Math.ceil(channel.length / bucketCount));
  for (let bucket = 0; bucket < bucketCount; bucket += 1) {
    let peak = 0;
    const end = Math.min(channel.length, (bucket + 1) * bucketSize);
    for (let index = bucket * bucketSize; index < end; index += 1) peak = Math.max(peak, Math.abs(channel[index]));
    peaks[bucket] = peak;
  }
  return peaks;
}

async function decode(url: string, signal: AbortSignal): Promise<WaveformData> {
  const cached = cache.get(url);
  if (cached) return cached;
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Waveform fetch failed: ${response.status}`);
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await response.arrayBuffer());
    const channel = audio.getChannelData(0);
    const bucketCount = Math.min(1200, Math.max(100, Math.ceil(audio.duration * 20)));
    const peaks = extractPeaks(channel, bucketCount);
    const value = { peaks, durationMs: audio.duration * 1000 };
    cache.set(url, value);
    return value;
  } finally {
    void context.close();
  }
}

export function useWaveforms(sources: Array<{ id: string; url?: string }>) {
  const [waveforms, setWaveforms] = useState<Record<string, WaveformData>>({});
  const key = sources.map(({ id, url }) => `${id}:${url ?? ''}`).join('|');
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all(sources.filter((source): source is { id: string; url: string } => Boolean(source.url)).map(async (source) => {
      try { return [source.id, await decode(source.url, controller.signal)] as const; }
      catch { return null; }
    })).then((entries) => {
      if (!controller.signal.aborted) setWaveforms(Object.fromEntries(entries.filter((entry): entry is readonly [string, WaveformData] => Boolean(entry))));
    });
    return () => controller.abort();
  // URLs are represented by the stable primitive key; source array identity changes every render.
  }, [key]);
  return waveforms;
}
