const test = require("node:test");
const assert = require("node:assert/strict");
const { rosterActivity } = require("../src/roster-presence");

test("extracts a public activity and start time without exposing other presence data", () => {
  const startedAt = Date.now() - 60_000;
  assert.deepEqual(rosterActivity({
    activities: [
      { type: 4, state: "Status personalizado" },
      { type: 0, name: "Code", details: "Not in a file!", timestamps: { start: startedAt }, secrets: "hidden" },
    ],
  }), {
    type: 0,
    name: "Code",
    details: "Not in a file!",
    state: "",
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
    startedAt: null,
  });
});

test("returns no activity for offline or empty presences", () => {
  assert.equal(rosterActivity(null), null);
  assert.equal(rosterActivity({ activities: [] }), null);
  assert.equal(rosterActivity({ activities: [{ type: 0, name: "" }] }), null);
});
