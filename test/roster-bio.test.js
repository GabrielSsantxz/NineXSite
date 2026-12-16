const test = require("node:test");
const assert = require("node:assert/strict");
const { stripRosterBio } = require("../src/roster-bio");

test("removes emoji and decorative symbols while preserving bio text and line breaks", () => {
  assert.equal(
    stripRosterBio("Olá 👋, mundo ✦\r\nSou do Japão 🇯🇵\n\n\nAté mais!"),
    "Olá, mundo\nSou do Japão\n\nAté mais!",
  );
});

test("preserves punctuation, links, and text from different writing systems", () => {
  assert.equal(
    stripRosterBio("Oi! @membro — https://exemplo.com\n日本語 e नमस्ते"),
    "Oi! @membro — https://exemplo.com\n日本語 e नमस्ते",
  );
});

test("removes keycap emoji and trims surrounding whitespace", () => {
  assert.equal(stripRosterBio("  Perfil 1️⃣ ✨  "), "Perfil");
});
