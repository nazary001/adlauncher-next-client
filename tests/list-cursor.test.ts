// Node's built-in runner (v24 strips types natively): `node --test tests/list-cursor.test.ts`.
// The lit row of a dropdown list and whether the list scrolls to it (owner video 01.12.2026: with
// the pointer resting on the bottom edge of the Advertiser list «он проскакивает сильно вниз» — the
// list ran to its end on its own). Every picker (SearchSelect, MultiSelect, CityPicker) lit the row
// under the pointer and then scrolled to its lit row; the scroll slid the next row under the pointer,
// which lit and scrolled in turn. The rule lives in lib/list-cursor.ts: only a cursor that is NOT the
// pointer's asks the list to follow it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cursorAt, cursorUnderPointer } from "../lib/list-cursor.ts";

test("the keyboard, a new query and opening put the cursor on a row and ask the list to follow", () => {
  assert.deepEqual(cursorAt(7), { index: 7, follow: true });
});

test("the same row asked for again is a NEW cursor — the list re-checks that the row is in view", () => {
  assert.notEqual(cursorAt(3), cursorAt(3));
});

test("a row lit by the pointer never asks the list to scroll", () => {
  assert.deepEqual(cursorUnderPointer(cursorAt(0), 5), { index: 5, follow: false });
  assert.deepEqual(cursorUnderPointer({ index: 5, follow: false }, 6), { index: 6, follow: false });
});

test("the pointer on the row the keyboard just lit takes the cursor over without a scroll", () => {
  assert.deepEqual(cursorUnderPointer(cursorAt(4), 4), { index: 4, follow: false });
});

test("the pointer staying on its own row changes nothing (the same cursor, no re-render)", () => {
  const mine = { index: 2, follow: false };
  assert.equal(cursorUnderPointer(mine, 2), mine);
});

test("the runaway is cut: however many rows slide under a still pointer, none of them asks to scroll", () => {
  let cursor = cursorAt(5); // the list opened on the picked row
  const scrolls: number[] = [];
  for (let row = 6; row < 40; row++) {
    cursor = cursorUnderPointer(cursor, row);
    if (cursor.follow) scrolls.push(row);
  }
  assert.deepEqual(scrolls, []);
  assert.equal(cursor.index, 39);
});
