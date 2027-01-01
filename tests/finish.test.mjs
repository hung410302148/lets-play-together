import test from "node:test";
import assert from "node:assert/strict";
import { makeRoom, act, project } from "../functions/engine.mjs";

function room(size, questions = 3) {
  const s = makeRoom("0", "*房主*");
  for (let i = 1; i < size; i++) act(s, String(i), "join", { name: String(i) });
  s.questions = [];
  for (let i = 0; i < questions; i++)
    act(s, "0", "submit", { mode: "box", text: String(i) });
  act(s, "0", "draw", { mode: "box" });
  return s;
}
function current(s) {
  return { id: s.current.box, turn: project(s, "0").finishVote.turn };
}

for (const [size, needed] of [
  [1, 1],
  [2, 2],
  [3, 3],
  [4, 3],
  [5, 4],
  [6, 5],
  [40, 27],
]) {
  test("strict threshold " + size, () => {
    const s = room(size);
    const p = current(s);
    assert.equal(project(s, "0").finishVote.required, needed);
    for (let i = 0; i < needed; i++) {
      assert.equal(s.current.box, p.id);
      act(s, String(i), "finish", p);
      if (i < needed - 1) {
        act(s, String(i), "finish", p);
        assert.equal(project(s, String(i)).finishVote.voted, true);
        assert.equal(project(s, String(i + 1)).finishVote.voted, false);
        assert.equal(project(s, "0").finishVote.count, i + 1);
      }
    }
    const next = s.current.box;
    assert.ok(next && next !== p.id);
    assert.equal(project(s, "0").finishVote.count, 0);
    assert.throws(() => act(s, "0", "finish", p));
    assert.throws(() => act(s, "0", "draw", { mode: "box", turn: p.turn }));
    assert.equal(s.current.box, next);
  });
}
test("host override and restored question reject stale votes", () => {
  const s = room(4),
    p = current(s);
  act(s, "1", "finish", p);
  assert.throws(() => act(s, "1", "draw", { mode: "box" }));
  act(s, "0", "draw", { mode: "box", turn: p.turn });
  assert.equal(project(s, "1").finishVote.count, 0);
  act(s, "0", "moderate", { id: p.id, status: "approved" });
  act(s, "0", "draw", { mode: "box", id: p.id });
  assert.equal(s.current.box, p.id);
  assert.throws(() => act(s, "1", "finish", p));
});
test("membership changes remove votes and recalculate", () => {
  const s = room(6),
    p = current(s);
  for (const uid of ["1", "2", "3", "4"]) act(s, uid, "finish", p);
  act(s, "1", "leave");
  assert.equal(project(s, "0").finishVote.count, 3);
  act(s, "0", "kick", { uid: "5" });
  assert.notEqual(s.current.box, p.id);
});
test("old rooms, PASS and empty pool", () => {
  const s = room(2, 1);
  delete s.boxTurn;
  delete s.finished;
  const p = current(s);
  act(s, "0", "pass", p);
  act(s, "1", "finish", p);
  act(s, "0", "finish", p);
  assert.equal(s.current.box, null);
  assert.equal(project(s, "1").finishVote, null);
});
