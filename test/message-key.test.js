import { test } from "node:test";
import assert from "node:assert/strict";
import { messageKey } from "../wa-groups.js";

const GROUP = "120363000000000000@g.us";

test("uses _serialized when WhatsApp Web provides it", () => {
  assert.equal(messageKey({ id: { _serialized: "false_x@g.us_ABC" } }), "false_x@g.us_ABC");
});

test("builds a key from plain fields when _serialized is missing (minified WhatsApp Web build)", () => {
  // Real shape observed 2026-11-09: _serialized renamed to "$1".
  const msg = { id: { fromMe: false, remote: GROUP, id: "3EB05D0A50A7F56512E4D2", $1: "minified" } };
  assert.equal(messageKey(msg), `false_${GROUP}_3EB05D0A50A7F56512E4D2`);
});

test("different messages get different keys (the original duplicate bug)", () => {
  const a = messageKey({ id: { fromMe: false, remote: GROUP, id: "AAA" } });
  const b = messageKey({ id: { fromMe: false, remote: GROUP, id: "BBB" } });
  assert.notEqual(a, b);
});

test("accepts remote as a wid object", () => {
  const msg = { id: { fromMe: true, remote: { _serialized: GROUP }, id: "CCC" } };
  assert.equal(messageKey(msg), `true_${GROUP}_CCC`);
});

test("throws instead of returning a shared 'undefined' key", () => {
  assert.throws(() => messageKey({ id: {} }), /no usable id/);
  assert.throws(() => messageKey({}), /no usable id/);
});
