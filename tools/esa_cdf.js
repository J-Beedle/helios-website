/* A CDF as CDAWeb's subset service cuts it from a THEMIS ESA L2 file, made up for the checks (tools/centertags_check.js, tools/cut_answers_check.js). The
 * form is that of the team's files, as the Mac app reads them (ThemisEnergyTables.swift): CDF 3, little-endian, row-major; for each product (peir, peer,
 * peif, peef) of probe p
 *   p_peir_epoch             CDF_EPOCH     ms from the year 0, one a record; CDAWeb works it out for a subset (in the team's file it has no record)
 *   p_peir_epoch0            CDF_EPOCH     the start of 1970, one for all records
 *   p_peir_time              CDF_DOUBLE    s from 1970, compressed; a subset has the whole day's
 *   p_peir_en_eflux          CDF_DOUBLE    [32], eV/(cm² s sr eV), high energy → low, compressed; no value: NaN
 *   p_peir_en_eflux_yaxis    CDF_FLOAT     [32], eV, in the same order, compressed; no energy: NaN, or 0
 */
"use strict";
const zlib = require("zlib"), YEAR0 = 62167219200e3, TYPE = { 31: 8, 44: 4, 45: 8 };
/** vars: { name, type, elems, data: a flat list, gz, fixed: one record for all }. */
function cdf(vars) {
  const parts = [], out = []; let end = 8 + 312 + 84;
  for (const v of vars) {
    const size = TYPE[v.type], n = v.data.length / v.elems, raw = Buffer.alloc(v.data.length * size);
    v.data.forEach((x, i) => (size === 4 ? raw.writeFloatLE(x, 4 * i) : raw.writeDoubleLE(x, 8 * i)));
    const dims = v.elems > 1 ? 1 : 0, body = v.gz ? zlib.gzipSync(raw) : raw, vdr = 344 + 8 * dims, vxr = n ? 28 + 16 : 0, head = v.gz ? 24 : 12;
    parts.push({ ...v, n, dims, body, at: end, vdr, vxr, head }); end += vdr + (n ? vxr + head + body.length : 0);
  }
  const b = Buffer.alloc(end), u64 = (o, x) => b.writeBigUInt64BE(BigInt(x), o), i32 = (o, x) => b.writeInt32BE(x, o);
  b.writeUInt32BE(0xcdf30001, 0); b.writeUInt32BE(0xffff, 4);
  u64(8, 312); i32(16, 1); u64(20, 320); i32(28, 3); i32(32, 8); i32(36, 6); i32(40, 3); i32(52, 0); i32(56, 3); i32(60, -1);
  u64(320, 84); i32(328, 2); u64(340, parts[0].at); u64(356, end); i32(368, 0); i32(372, -1); i32(376, 0); i32(380, parts.length);
  parts.forEach((v, k) => {
    const o = v.at, x = o + v.vdr;
    u64(o, v.vdr); i32(o + 8, 8); u64(o + 12, k + 1 < parts.length ? parts[k + 1].at : 0); i32(o + 20, v.type); i32(o + 24, v.n - 1); u64(o + 28, v.n ? x : 0); u64(o + 36, v.n ? x : 0);
    i32(o + 44, v.fixed ? 0 : 1); i32(o + 48, 0); i32(o + 64, 1); i32(o + 68, k); b.writeBigInt64BE(-1n, o + 72); i32(o + 80, Math.max(1, v.n)); b.write(v.name, o + 84, "latin1");
    i32(o + 340, v.dims); if (v.dims) { i32(o + 344, v.elems); i32(o + 348, -1); }
    if (!v.n) return;
    u64(x, 44); i32(x + 8, 6); i32(x + 20, 1); i32(x + 24, 1); i32(x + 28, 0); i32(x + 32, v.n - 1); u64(x + 36, x + 44);
    const r = x + 44; u64(r, v.head + v.body.length); i32(r + 8, v.gz ? 13 : 7); if (v.gz) u64(r + 16, v.body.length); v.body.copy(b, r + v.head);
  });
  return new Uint8Array(b);
}
/** p: "tha" …; products: { peir: [{ t: ms, e: 32 energies, v: 32 fluxes }], … }; day: other records' times that _time has too (ms); team: as in the team's own
 *  file, without the epoch, whose times are those of the records; one: one row of energies for all records. */
function esaFile(p, products, { day = [], team = false, one = false } = {}) {
  return cdf(Object.entries(products).flatMap(([q, recs]) => {
    const t = recs.map(r => r.t), all = team ? t : [...day, ...t].sort((x, y) => x - y);
    return [{ name: `${p}_${q}_time`, type: 45, elems: 1, data: all.map(x => x / 1000), gz: true }, { name: `${p}_${q}_epoch`, type: 31, elems: 1, data: team ? [] : t.map(x => x + YEAR0) }, { name: `${p}_${q}_epoch0`, type: 31, elems: 1, data: [YEAR0], fixed: true },
      { name: `${p}_${q}_en_eflux`, type: 45, elems: 32, data: recs.flatMap(r => r.v || new Array(32).fill(1e6)), gz: true }, { name: `${p}_${q}_en_eflux_yaxis`, type: 44, elems: 32, data: (one ? recs.slice(0, 1) : recs).flatMap(r => r.e), gz: true, fixed: one }];
  }));
}
module.exports = { cdf, esaFile };
