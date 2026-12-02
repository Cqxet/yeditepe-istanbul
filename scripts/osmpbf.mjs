// Bağımlılıksız, küçük OSM PBF okuyucu (DenseNodes + Way + Relation)
import fs from 'node:fs';
import zlib from 'node:zlib';

class Reader {
  constructor(buf) { this.b = buf; this.p = 0; this.end = buf.length; }
  varint() {
    let r = 0, m = 1, x;
    do { x = this.b[this.p++]; r += (x & 127) * m; m *= 128; } while (x & 128);
    return r;
  }
  svarint() { const v = this.varint(); return v % 2 === 0 ? v / 2 : -(v + 1) / 2; }
  bytes() { const n = this.varint(); const s = this.b.subarray(this.p, this.p + n); this.p += n; return s; }
  skip(w) {
    if (w === 0) this.varint();
    else if (w === 1) this.p += 8;
    else if (w === 2) { const n = this.varint(); this.p += n; }
    else if (w === 5) this.p += 4;
  }
  *fields() {
    while (this.p < this.end) {
      const t = this.varint();
      yield [Math.floor(t / 8), t & 7];
    }
  }
}

function packed(buf, signed = false, delta = false) {
  const r = new Reader(buf);
  const out = [];
  let acc = 0;
  while (r.p < r.end) {
    const v = signed ? r.svarint() : r.varint();
    if (delta) { acc += v; out.push(acc); } else out.push(v);
  }
  return out;
}

/**
 * Dosyayı baştan sona okur.
 * cb.node(id, lat, lon, tags|null) / cb.way(id, tags, refs) / cb.relation(id, tags, members)
 */
export function readPbf(file, cb) {
  const fd = fs.openSync(file, 'r');
  const size = fs.fstatSync(fd).size;
  let pos = 0;
  const readAt = (n) => { const b = Buffer.allocUnsafe(n); fs.readSync(fd, b, 0, n, pos); pos += n; return b; };
  while (pos < size) {
    const hl = readAt(4).readUInt32BE(0);
    const h = new Reader(readAt(hl));
    let type = '', ds = 0;
    for (const [f, w] of h.fields()) {
      if (f === 1) type = h.bytes().toString();
      else if (f === 3) ds = h.varint();
      else h.skip(w);
    }
    const blob = new Reader(readAt(ds));
    let data = null;
    for (const [f, w] of blob.fields()) {
      if (f === 1) data = blob.bytes();
      else if (f === 3) data = zlib.inflateSync(blob.bytes());
      else blob.skip(w);
    }
    if (type === 'OSMData') block(data, cb);
  }
  fs.closeSync(fd);
}

function block(buf, cb) {
  const r = new Reader(buf);
  const st = [], groups = [];
  let gran = 100, la0 = 0, lo0 = 0;
  for (const [f, w] of r.fields()) {
    if (f === 1) {
      const s = new Reader(r.bytes());
      for (const [g, gw] of s.fields()) { if (g === 1) st.push(s.bytes().toString('utf8')); else s.skip(gw); }
    } else if (f === 2) groups.push(r.bytes());
    else if (f === 17) gran = r.varint();
    else if (f === 19) la0 = r.varint();
    else if (f === 20) lo0 = r.varint();
    else r.skip(w);
  }
  const tagsOf = (k, v) => { const t = {}; for (let i = 0; i < k.length; i++) t[st[k[i]]] = st[v[i]]; return t; };
  for (const gb of groups) {
    const g = new Reader(gb);
    for (const [f, w] of g.fields()) {
      if (f === 2) {
        const d = new Reader(g.bytes());
        let ids = [], la = [], lo = [], kv = [];
        for (const [df, dw] of d.fields()) {
          if (df === 1) ids = packed(d.bytes(), true, true);
          else if (df === 8) la = packed(d.bytes(), true, true);
          else if (df === 9) lo = packed(d.bytes(), true, true);
          else if (df === 10) kv = packed(d.bytes());
          else d.skip(dw);
        }
        let q = 0;
        for (let i = 0; i < ids.length; i++) {
          let tags = null;
          if (kv.length) {
            while (q < kv.length && kv[q] !== 0) { (tags ||= {})[st[kv[q]]] = st[kv[q + 1]]; q += 2; }
            q++;
          }
          cb.node(ids[i], (la0 + gran * la[i]) * 1e-9, (lo0 + gran * lo[i]) * 1e-9, tags);
        }
      } else if (f === 3) {
        const d = new Reader(g.bytes());
        let id = 0, k = [], v = [], refs = [];
        for (const [df, dw] of d.fields()) {
          if (df === 1) id = d.varint();
          else if (df === 2) k = packed(d.bytes());
          else if (df === 3) v = packed(d.bytes());
          else if (df === 8) refs = packed(d.bytes(), true, true);
          else d.skip(dw);
        }
        cb.way(id, tagsOf(k, v), refs);
      } else if (f === 4) {
        const d = new Reader(g.bytes());
        let id = 0, k = [], v = [], roles = [], mem = [], types = [];
        for (const [df, dw] of d.fields()) {
          if (df === 1) id = d.varint();
          else if (df === 2) k = packed(d.bytes());
          else if (df === 3) v = packed(d.bytes());
          else if (df === 8) roles = packed(d.bytes());
          else if (df === 9) mem = packed(d.bytes(), true, true);
          else if (df === 10) types = packed(d.bytes());
          else d.skip(dw);
        }
        cb.relation(id, tagsOf(k, v), mem.map((ref, i) => ({ ref, role: st[roles[i]], type: types[i] })));
      } else g.skip(w);
    }
  }
}
