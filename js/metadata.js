// 01 메타데이터 확인 — 항목 이름만 읽고 값은 읽지 않음 (intake.py 의 read_metadata 와 같은 역할)
// JPEG(APP1 Exif·XMP, APP2 ICC, APP13, COM) · PNG(eXIf, tEXt/iTXt/zTXt, iCCP) · WebP(EXIF, XMP, ICCP)

const TAGS = {
  0x010e: "ImageDescription", 0x010f: "Make", 0x0110: "Model", 0x0112: "Orientation", 0x011a: "XResolution",
  0x011b: "YResolution", 0x0128: "ResolutionUnit", 0x0131: "Software", 0x0132: "DateTime", 0x013b: "Artist",
  0x013c: "HostComputer", 0x0213: "YCbCrPositioning", 0x8298: "Copyright", 0x8769: "ExifOffset", 0x8825: "GPSInfo",
  0x829a: "ExposureTime", 0x829d: "FNumber", 0x8822: "ExposureProgram", 0x8827: "ISOSpeedRatings", 0x9000: "ExifVersion",
  0x9003: "DateTimeOriginal", 0x9004: "DateTimeDigitized", 0x9010: "OffsetTime", 0x9011: "OffsetTimeOriginal",
  0x9012: "OffsetTimeDigitized", 0x9101: "ComponentsConfiguration", 0x9201: "ShutterSpeedValue", 0x9202: "ApertureValue",
  0x9203: "BrightnessValue", 0x9204: "ExposureBiasValue", 0x9205: "MaxApertureValue", 0x9207: "MeteringMode",
  0x9208: "LightSource", 0x9209: "Flash", 0x920a: "FocalLength", 0x927c: "MakerNote", 0x9286: "UserComment",
  0x9290: "SubsecTime", 0x9291: "SubsecTimeOriginal", 0x9292: "SubsecTimeDigitized", 0xa000: "FlashPixVersion",
  0xa001: "ColorSpace", 0xa002: "ExifImageWidth", 0xa003: "ExifImageHeight", 0xa005: "ExifInteroperabilityOffset",
  0xa217: "SensingMethod", 0xa300: "FileSource", 0xa301: "SceneType", 0xa401: "CustomRendered", 0xa402: "ExposureMode",
  0xa403: "WhiteBalance", 0xa404: "DigitalZoomRatio", 0xa405: "FocalLengthIn35mmFilm", 0xa406: "SceneCaptureType",
  0xa420: "ImageUniqueID", 0xa430: "CameraOwnerName", 0xa431: "BodySerialNumber", 0xa432: "LensSpecification",
  0xa433: "LensMake", 0xa434: "LensModel", 0x0201: "JpegIFOffset", 0x0202: "JpegIFByteCount",
};

export const SENSITIVE = {
  GPSInfo: "GPS 위치", Make: "촬영 기기 제조사", Model: "촬영 기기 모델", DateTime: "촬영·수정 시각",
  DateTimeOriginal: "촬영 시각", DateTimeDigitized: "디지털화 시각", Software: "편집 프로그램", Artist: "작성자",
  BodySerialNumber: "기기 일련번호", LensModel: "렌즈 모델", CameraOwnerName: "소유자", HostComputer: "컴퓨터 이름",
};

function tiffTags(view, start, len) {
  // TIFF 머리글 → IFD0 · Exif 세부 · GPS 의 태그 이름
  const names = new Set();
  if (len < 8) return names;
  const le = view.getUint16(start) === 0x4949;
  const u16 = o => view.getUint16(start + o, le), u32 = o => view.getUint32(start + o, le);
  const readIfd = (off, depth) => {
    if (!off || off + 2 > len || depth > 2) return;
    const n = u16(off);
    for (let i = 0; i < n && off + 2 + i * 12 + 12 <= len; i++) {
      const e = off + 2 + i * 12, tag = u16(e);
      if (tag === 0x8825) { names.add("GPSInfo"); continue; }
      if (tag === 0x8769) { names.add("ExifOffset"); readIfd(u32(e + 8), depth + 1); continue; }
      if (tag === 0xa005) continue;
      names.add(TAGS[tag] || `Tag${tag}`);
    }
  };
  try { readIfd(u32(4), 0); } catch (_) {}
  return names;
}

/** 반환: {format, exif_tags[], other[], sensitive[]} — 값은 반환하지 않음 */
export function readMetadata(buf) {
  const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tags = new Set(), other = new Set();
  let format = null;
  const str = (o, n) => String.fromCharCode(...b.subarray(o, o + n));
  try {
    if (b[0] === 0xff && b[1] === 0xd8) {
      format = "JPEG";
      let p = 2;
      while (p + 4 <= b.length && b[p] === 0xff) {
        const m = b[p + 1];
        if (m === 0xd9 || m === 0xda) break;
        if (m >= 0xd0 && m <= 0xd7 || m === 0x01) { p += 2; continue; }
        const len = v.getUint16(p + 2), d = p + 4;
        if (m === 0xe1 && str(d, 6) === "Exif\0\0") tiffTags(v, d + 6, len - 8).forEach(t => tags.add(t));
        else if (m === 0xe1 && str(d, 28).startsWith("http://ns.adobe.com/xap/1.0/")) other.add("xmp");
        else if (m === 0xe2 && str(d, 11) === "ICC_PROFILE") other.add("icc_profile");
        else if (m === 0xed) other.add("photoshop");
        else if (m === 0xfe) other.add("comment");
        else if (m === 0xee) other.add("adobe");
        p += 2 + len;
      }
    } else if (b[0] === 0x89 && str(1, 3) === "PNG") {
      format = "PNG";
      let p = 8;
      while (p + 8 <= b.length) {
        const len = v.getUint32(p), type = str(p + 4, 4), d = p + 8;
        if (type === "eXIf") tiffTags(v, d, len).forEach(t => tags.add(t));
        else if (type === "tEXt" || type === "iTXt" || type === "zTXt") {
          let e = d; while (e < d + len && b[e] !== 0) e++;
          const key = str(d, e - d);
          other.add(/XML:com\.adobe\.xmp/i.test(key) ? "xmp" : key);
        } else if (type === "iCCP") other.add("icc_profile");
        else if (type === "tIME") other.add("수정 시각(tIME)");
        if (type === "IEND") break;
        p += 12 + len;
      }
    } else if (str(0, 4) === "RIFF" && str(8, 4) === "WEBP") {
      format = "WEBP";
      let p = 12;
      while (p + 8 <= b.length) {
        const type = str(p, 4), len = v.getUint32(p + 4, true), d = p + 8;
        if (type === "EXIF") { const off = str(d, 6) === "Exif\0\0" ? 6 : 0; tiffTags(v, d + off, len - off).forEach(t => tags.add(t)); }
        else if (type === "XMP ") other.add("xmp");
        else if (type === "ICCP") other.add("icc_profile");
        p += 8 + len + (len & 1);
      }
    } else if (str(0, 3) === "GIF") format = "GIF";
    else if (str(0, 2) === "BM") format = "BMP";
  } catch (_) { /* 깨진 파일이어도 읽은 데까지만 */ }
  const exif_tags = [...tags].sort();
  return { format, exif_tags, other: [...other].sort(), sensitive: exif_tags.filter(t => t in SENSITIVE).map(t => SENSITIVE[t]) };
}
