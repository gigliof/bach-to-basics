/**
 * Levels a rendered song so every instrument exports at the same peak:
 * louder ones (the grand piano in forte) no longer clip, and quieter ones
 * (harpsichord, bright piano) are no longer several times softer.
 */

/** Peak level of an exported song, just under full scale */
export const EXPORT_PEAK_DB = -1;
/** Never boost more than this, so a nearly silent render isn't blown up */
export const EXPORT_MAX_GAIN_DB = 20;

/**
 * Scales the channels in place so the loudest sample sits at `targetDb` dBFS,
 * boosting by at most `maxGainDb`. Returns the gain applied (1 for silence).
 */
export function normalizePeak(
  channels: Float32Array[],
  targetDb = EXPORT_PEAK_DB,
  maxGainDb = EXPORT_MAX_GAIN_DB
): number {
  let peak = 0;
  for (const ch of channels)
    for (let i = 0; i < ch.length; i++) {
      const v = Math.abs(ch[i]!);
      if (v > peak) peak = v;
    }
  if (peak === 0) return 1;
  const gain = Math.min(10 ** (targetDb / 20) / peak, 10 ** (maxGainDb / 20));
  for (const ch of channels) for (let i = 0; i < ch.length; i++) ch[i]! *= gain;
  return gain;
}
