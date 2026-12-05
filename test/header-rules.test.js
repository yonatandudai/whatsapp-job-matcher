import { test } from "node:test";
import assert from "node:assert/strict";
import { postingHeader, isStudentOrInternship, isJuniorQaOrEmbedded } from "../classifier.js";

// Postings in the monitored groups follow a fixed format:
// "*Title*", then "Level: ...", then a link.
function post(title, level) {
  return `*${title}*\n${level ? `Level: ${level}\n` : ""}\nFull details:\nhttps://example.com/job/1`;
}

test("postingHeader extracts the title and level", () => {
  assert.deepEqual(postingHeader(post("Junior React Developer", "Junior")), {
    title: "Junior React Developer",
    level: "Junior",
  });
  assert.deepEqual(postingHeader(post("AI-Native Full Stack Developer", "")), {
    title: "AI-Native Full Stack Developer",
    level: "",
  });
});

test("drops student and internship positions (English and Hebrew)", () => {
  for (const [title, level] of [
    ["Backend Intern", "Student"],
    ["2027 Software Dev Engineer Intern - Haifa", "Student"],
    ["Software Development Student", "Student"],
    ['סטודנט.ית למדמ"ח / תוכנה', "Junior"],
    ["סטודנט/ית לפרויקט AI", "Student"],
    ["Summer Internship - Backend", ""],
  ]) {
    assert.equal(isStudentOrInternship(postingHeader(post(title, level))), true, title);
  }
});

test("keeps regular junior roles, even with look-alike words", () => {
  for (const [title, level] of [
    ["Junior Full Stack Developer", "Junior"],
    ["Internal Tools Developer", "Junior"], // "Internal" is not "Intern"
    ["Graduate Frontend / Full Stack Software Engineer – UpNEXT Program", "Junior"],
    ["מפתח.ת AI ג׳וניור.ית", "Junior"],
  ]) {
    assert.equal(isStudentOrInternship(postingHeader(post(title, level))), false, title);
  }
});

test("drops roles aimed at a future graduation year, keeps past or current years", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const check = (title) => isStudentOrInternship(postingHeader(post(title, "Junior")), now);

  for (const title of [
    "Software Development Engineer - 2027",
    "SDE 2028 - Tel Aviv",
    "מהנדס/ת תוכנה - מחזור 2027",
  ]) {
    assert.equal(check(title), true, title);
  }
  for (const title of [
    "Software Engineer - 2026 Graduates", // this year's grads are already graduating
    "Junior Developer (2025 grads welcome)",
    "Backend Developer - Team 20270", // not a year
    "Junior React Developer",
  ]) {
    assert.equal(check(title), false, title);
  }
});

test("only the header counts - 'students welcome' in the body doesn't drop a junior post", () => {
  const text = "*Junior Backend Developer*\nLevel: Junior\n\nStudents and graduates welcome to apply!";
  assert.equal(isStudentOrInternship(postingHeader(text)), false);
});

test("recognizes junior QA / embedded roles for the score floor", () => {
  for (const [title, level] of [
    ["Junior QA Engineer", "Junior"],
    ["Junior Embedded Software Engineer", "Junior"],
    ["Embedded Software Engineer, EFA Team", "Junior"], // junior only in the level line
    ["בודק/ת תוכנה ג׳וניור", ""], // junior only in the (Hebrew) title
  ]) {
    assert.equal(isJuniorQaOrEmbedded(postingHeader(post(title, level))), true, title);
  }
});

test("doesn't apply the floor to senior or unrelated roles", () => {
  for (const [title, level] of [
    ["Senior QA Engineer", "Senior"],
    ["Junior React Developer", "Junior"],
    ["Embedded Team Lead", "Senior"],
    ["Manual QA Tester", "Junior"], // manual-only QA is a weaker fit - found by the scoring eval
    ["בודק/ת תוכנה ידני/ת", "Junior"],
  ]) {
    assert.equal(isJuniorQaOrEmbedded(postingHeader(post(title, level))), false, title);
  }
});
