// Owner: Stream A. Near-duplicate detection: 64-bit SimHash over 3-word shingles.
import { createHash } from 'node:crypto';
const MASK64 = (1n << 64n) - 1n;
/** Unicode-aware word split after NFC normalisation and lower-casing. */
export function words(text) {
    return text.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+(?:['\u2019-][\p{L}\p{N}]+)*/gu) ?? [];
}
function hash64(s) {
    return BigInt(`0x${createHash('md5').update(s).digest('hex').slice(0, 16)}`);
}
/** 64-bit SimHash of word shingles, as 16 hex chars. Empty text gives sixteen zeros. */
export function simhash(text) {
    const w = words(text);
    const shingles = w.length < 3 ? w : w.slice(0, w.length - 2).map((_, i) => `${w[i]} ${w[i + 1]} ${w[i + 2]}`);
    if (shingles.length === 0)
        return '0'.repeat(16);
    const weights = new Array(64).fill(0);
    for (const sh of shingles) {
        const h = hash64(sh);
        for (let bit = 0; bit < 64; bit++)
            weights[bit] += (h >> BigInt(bit)) & 1n ? 1 : -1;
    }
    let out = 0n;
    for (let bit = 0; bit < 64; bit++)
        if (weights[bit] > 0)
            out |= 1n << BigInt(bit);
    return (out & MASK64).toString(16).padStart(16, '0');
}
export function hammingDistance(a, b) {
    let x = BigInt(`0x${a || '0'}`) ^ BigInt(`0x${b || '0'}`);
    let n = 0;
    while (x > 0n) {
        n += Number(x & 1n);
        x >>= 1n;
    }
    return n;
}
//# sourceMappingURL=similarity.js.map