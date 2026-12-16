const test = require("node:test");
const assert = require("node:assert/strict");
const {
  isValidRosterImage,
  rosterImageContentType,
  rosterImageExtension,
  rosterImageFilename,
  rosterImageUrl,
} = require("../src/roster-image");

test("accepts supported image formats only when their signatures match", () => {
  assert.equal(isValidRosterImage("image/jpeg", 4, Buffer.from([0xff, 0xd8, 0xff, 0x00])), true);
  assert.equal(isValidRosterImage("image/png", 24, Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(4),
    Buffer.from("IHDR"),
    Buffer.alloc(4),
  ])), true);
  assert.equal(isValidRosterImage("image/webp", 12, Buffer.from("RIFF0000WEBP")), true);
  assert.equal(isValidRosterImage("image/jpeg", 4, Buffer.from("nope")), false);
  assert.equal(isValidRosterImage("image/svg+xml", 20, Buffer.from("<svg/>")), false);
  assert.equal(isValidRosterImage("image/png", 0, Buffer.alloc(24)), false);
});

test("maps image uploads and accepts only generated local image URLs", () => {
  const filename = "123e4567-e89b-12d3-a456-426614174000.webp";
  const url = rosterImageUrl(filename);
  assert.equal(rosterImageExtension("image/webp"), "webp");
  assert.equal(rosterImageExtension("image/svg+xml"), null);
  assert.equal(rosterImageContentType(filename), "image/webp");
  assert.equal(rosterImageContentType("../image.webp"), null);
  assert.equal(rosterImageFilename(url), filename);
  assert.equal(rosterImageFilename(`${url}?download=1`), null);
  assert.equal(rosterImageFilename("/api/roster/image/../../secret.webp"), null);
});
