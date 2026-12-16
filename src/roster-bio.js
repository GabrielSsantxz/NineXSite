const segmenter = new Intl.Segmenter("pt-BR", { granularity: "grapheme" });
const decorativeSymbolPattern = /[\p{Extended_Pictographic}\p{So}\p{Emoji_Modifier}]|[#*0-9]\uFE0F?\u20E3/u;

function stripRosterBio(value) {
  const normalized = String(value ?? "").replace(/\r\n?/g, "\n").normalize("NFC");
  const withoutDecorations = Array.from(segmenter.segment(normalized), ({ segment }) =>
    decorativeSymbolPattern.test(segment) ? " " : segment).join("");

  return withoutDecorations
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/ +([,.;:!?])/g, "$1")
    .trim();
}

module.exports = { stripRosterBio };
