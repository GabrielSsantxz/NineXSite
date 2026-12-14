const test = require("node:test");
const assert = require("node:assert/strict");
const { MessageFlags } = require("discord.js");

const { portalLinkComponentsV2, portalLinkReply } = require("../src/bot");

test("cria componente V2 com texto e botão de link", () => {
  const [container] = portalLinkComponentsV2({
    title: "Central de suporte",
    description: "Abra o atendimento pelo site.",
    buttonLabel: "Abrir suporte",
    url: "https://example.com/ticket",
  });
  const json = container.toJSON();

  assert.equal(json.accent_color, 0x8b5cf6);
  assert.equal(json.components[0].content, "# Central de suporte");
  assert.equal(json.components[1].content, "Abra o atendimento pelo site.");
  assert.equal(json.components[2].components[0].style, 5);
  assert.equal(json.components[2].components[0].label, "Abrir suporte");
  assert.equal(json.components[2].components[0].url, "https://example.com/ticket");
});

test("monta resposta de portal com flags Components V2 e Ephemeral", () => {
  process.env.PUBLIC_URL = "https://example.com";
  const reply = portalLinkReply({
    title: "Denúncia",
    description: "Envie pelo site.",
    buttonLabel: "Abrir denúncia",
    path: "/report",
  });

  assert.equal(reply.flags, MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral);
  assert.equal(reply.components[0].toJSON().components[2].components[0].url,
    "https://example.com/report");
});
