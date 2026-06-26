export function hasAudioSignature(bytes: Uint8Array, format: string): boolean {
  const prefix = String.fromCharCode(...bytes.subarray(0, 4));
  return format === 'pcm'
    || (format === 'wav' && ['RIFF', 'RF64'].includes(prefix))
    || (format === 'opus' && prefix === 'OggS')
    || (format === 'mp3' && (prefix.startsWith('ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)));
}
