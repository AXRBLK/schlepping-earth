// Reads the GPS position stored in a JPEG photo's EXIF block, if the camera wrote one.
// Many apps and chat tools strip it on export, so a missing position is normal.
// Returns {lat, lng, when} or null. Pass the original file: re-encoding a photo drops EXIF.
export async function photoGps(file) {
  if (!file || !/jpe?g$/i.test(file.type.split('/')[1] || '')) return null;
  const buf = await file.slice(0, 256 * 1024).arrayBuffer();
  const v = new DataView(buf);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null;
  let off = 2;
  while (off + 4 < v.byteLength) {
    const marker = v.getUint16(off), size = v.getUint16(off + 2);
    if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) return readTiff(v, off + 10);
    if ((marker & 0xff00) !== 0xff00) break;
    off += 2 + size;
  }
  return null;
}
function readTiff(v, start) {
  const le = v.getUint16(start) === 0x4949;
  const u16 = (o) => v.getUint16(start + o, le), u32 = (o) => v.getUint32(start + o, le);
  const ifd = (o) => { const n = u16(o), tags = {}; for (let i = 0; i < n; i++) { const e = o + 2 + i * 12; tags[u16(e)] = { type: u16(e + 2), count: u32(e + 4), at: e + 8 }; } return tags; };
  try {
    const ifd0 = ifd(u32(4)), gpsPtr = ifd0[0x8825];
    if (!gpsPtr) return null;
    const g = ifd(u32(gpsPtr.at));
    const ascii = (t) => (t ? String.fromCharCode(v.getUint8(start + (t.count > 4 ? u32(t.at) : t.at))) : '');
    const rat3 = (t) => { if (!t) return null; const o = u32(t.at), r = (k) => u32(o + k * 8) / (u32(o + k * 8 + 4) || 1); return r(0) + r(1) / 60 + r(2) / 3600; };
    let lat = rat3(g[2]), lng = rat3(g[4]);
    if (lat == null || lng == null || !isFinite(lat) || !isFinite(lng) || (lat === 0 && lng === 0)) return null;
    if (ascii(g[1]) === 'S') lat = -lat;
    if (ascii(g[3]) === 'W') lng = -lng;
    return { lat: +lat.toFixed(5), lng: +lng.toFixed(5) };
  } catch (e) { return null; }
}
