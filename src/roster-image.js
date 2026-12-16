const imageExtensions = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);
const imageContentTypes = new Map([
  ["jpg", "image/jpeg"],
  ["png", "image/png"],
  ["webp", "image/webp"],
]);
const imageFilenamePattern = /^([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\.(jpg|png|webp)$/i;

function rosterImageExtension(mimeType) {
  return typeof mimeType === "string" ? imageExtensions.get(mimeType.toLowerCase()) || null : null;
}

function rosterImageUrl(filename) {
  return `/api/roster/image/${filename}`;
}

function rosterImageFilename(url) {
  if (typeof url !== "string") return null;
  const match = /^\/api\/roster\/image\/([^/?#]+)$/.exec(url);
  return match && imageFilenamePattern.test(match[1]) ? match[1] : null;
}

function rosterImageContentType(filename) {
  const match = imageFilenamePattern.exec(filename);
  return match ? imageContentTypes.get(match[2].toLowerCase()) || null : null;
}

function isValidRosterImage(mimeType, size, signature) {
  if (typeof mimeType !== "string" || !Buffer.isBuffer(signature) || size <= 0) return false;
  switch (mimeType.toLowerCase()) {
    case "image/jpeg":
      return size >= 4 && signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
    case "image/png":
      return size >= 24
        && signature.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
        && signature.toString("ascii", 12, 16) === "IHDR";
    case "image/webp":
      return size >= 12 && signature.toString("ascii", 0, 4) === "RIFF"
        && signature.toString("ascii", 8, 12) === "WEBP";
    default:
      return false;
  }
}

module.exports = {
  isValidRosterImage,
  rosterImageContentType,
  rosterImageExtension,
  rosterImageFilename,
  rosterImageUrl,
};
