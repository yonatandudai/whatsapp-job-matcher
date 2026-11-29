import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesFieldsOfInterest } from "../prefilter.js";

test("matches software / data / AI postings in English", () => {
  for (const text of [
    "Junior Python developer wanted",
    "Hiring a Full Stack engineer (React, Node.js)",
    "Data Analyst - SQL and dashboards",
    "Machine learning researcher, NLP",
    "QA automation engineer with Selenium",
  ]) {
    assert.equal(matchesFieldsOfInterest(text), true, text);
  }
});

test("matches Hebrew postings", () => {
  for (const text of [
    "דרוש/ה מפתח/ת לחברת סטארטאפ",
    "משרת פיתוח בצוות backend",
    "אנליסט/ית נתונים",
    "בודק תוכנה ג׳וניור",
  ]) {
    assert.equal(matchesFieldsOfInterest(text), true, text);
  }
});

test("skips messages with no field-of-interest signal", () => {
  for (const text of ["Good morning everyone!", "Sales manager wanted for retail chain", "בוקר טוב לכולם", ""]) {
    assert.equal(matchesFieldsOfInterest(text), false, JSON.stringify(text));
  }
});

test("uses word boundaries (no false hits inside other words)", () => {
  // "ai" inside "maintenance"/"sustain" must not count as AI
  assert.equal(matchesFieldsOfInterest("Building maintenance staff, sustain operations"), false);
});
