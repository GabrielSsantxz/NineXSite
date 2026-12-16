const test = require("node:test");
const assert = require("node:assert/strict");
const { rosterActivity } = require("../src/roster-presence");

test("extracts a public activity and start time without exposing other presence data", () => {
  const startedAt = Date.now() - 60_000;
  const assets = {
    largeImageURL: (options) => {
      assert.deepEqual(options, { extension: "png", size: 128 });
      return "https://cdn.discordapp.com/app-assets/123/keyboard.png?size=128";
    },
    smallImageURL: () => "https://media.discordapp.net/external/status.png",
  };
  assert.deepEqual(rosterActivity({
    activities: [
      { type: 4, state: "Status personalizado" },
      { type: 0, name: "Code", details: "Not in a file!", timestamps: { start: startedAt }, assets, secrets: "hidden" },
    ],
  }), {
    type: 0,
    name: "Code",
    details: "Not in a file!",
    state: "",
    imageUrl: "https://cdn.discordapp.com/app-assets/123/keyboard.png?size=128",
    smallImageUrl: "https://media.discordapp.net/external/status.png",
    startedAt,
  });
});

test("uses a custom Discord status when there is no other activity", () => {
  assert.deepEqual(rosterActivity({
    activities: [{ type: 4, state: "Disponível para conversar" }],
  }), {
    type: 4,
    name: "Custom Status",
    details: "Disponível para conversar",
    state: "",
    imageUrl: null,
    smallImageUrl: null,
    startedAt: null,
  });
});

test("returns no activity for offline or empty presences", () => {
  assert.equal(rosterActivity(null), null);
  assert.equal(rosterActivity({ activities: [] }), null);
  assert.equal(rosterActivity({ activities: [{ type: 0, name: "" }] }), null);
});

test("ignores activity artwork outside Discord and supported platform image hosts", () => {
  assert.equal(rosterActivity({
    activities: [{
      type: 0,
      name: "Game",
      assets: {
        largeImageURL: () => "https://example.com/image.png",
        smallImageURL: () => "javascript:alert(1)",
      },
    }],
  }).imageUrl, null);
});

test("uses the available small image when Discord has no large activity artwork", () => {
  assert.deepEqual(rosterActivity({
    activities: [{
      type: 0,
      name: "Game",
      assets: {
        smallImageURL: () => "https://cdn.discordapp.com/app-assets/123/icon.png",
      },
    }],
  }), {
    type: 0,
    name: "Game",
    details: "",
    state: "",
    imageUrl: "https://cdn.discordapp.com/app-assets/123/icon.png",
    smallImageUrl: null,
    startedAt: null,
  });
});
