import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanPostText, stripTracking, cleanJob } from "../server/post-text.js";

// Shaped like the job-board posts in the groups (fictional ids and domains).
const post = `*Backend Developer*
Level: Junior
תל אביב



פרטים מלאים והגשה בקישור:


https://jobs.example.com/job/123?utm_source=wa_00000000&utm_content=wa_clean


משרה שעדיין פתוחה להגשה


🆕 חדש! השקנו אפליקציית צ׳אטים — כל המשרות של הקבוצה גם שם, בלי מגבלת משתתפים. הכל חינמי:
iOS:
https://apps.apple.com/il/app/some-app/id1234567890
Android:
https://play.google.com/store/apps/details?id=com.example.app

מגייסים למשרות הייטק? הרשמו בחינם:
https://jobs.example.com/company/register?utm_source=wa_00000000`;

test("cuts the promo footer, strips tracking codes and extra blank lines", () => {
  assert.equal(
    cleanPostText(post),
    `*Backend Developer*
Level: Junior
תל אביב

פרטים מלאים והגשה בקישור:

https://jobs.example.com/job/123

משרה שעדיין פתוחה להגשה`
  );
});

test("leaves ordinary posts alone, including iOS/Android in the job itself", () => {
  const text = "*Mobile Developer*\nLevel: Junior\n\nStack - iOS: Swift, Android: Kotlin\nhttps://example.com/job/1?ref=abc";
  assert.equal(cleanPostText(text), text);
});

test("stripTracking removes only utm_* parameters", () => {
  assert.equal(stripTracking("https://x.com/j/1?utm_source=a&id=7&utm_medium=b"), "https://x.com/j/1?id=7");
  assert.equal(stripTracking("not a url"), "not a url");
});

test("cleanJob cleans text and link without touching other fields", () => {
  const job = { id: "a", title: "T", text: post, link: "https://jobs.example.com/job/123?utm_source=wa_00000000" };
  const out = cleanJob(job);
  assert.equal(out.link, "https://jobs.example.com/job/123");
  assert.ok(!out.text.includes("apps.apple.com"));
  assert.equal(out.title, "T");
  assert.equal(job.text, post); // original not mutated
});
