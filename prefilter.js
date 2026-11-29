// Cheap, fast, recall-oriented pre-filter: does this message contain any
// signal of the FIELDS you care about (software / AI / data / analysis /
// automation)? Since every message in these groups is already a job
// posting, checking "is this a job post" is pointless - the useful cheap
// filter here is topical: skip postings for unrelated hi-tech roles
// (hardware, QA manual testing, sales, HR, embedded, IT support, etc.)
// before spending a slower local-model call on them.
//
// This is deliberately broad/generous - it only needs to catch ANY hint the
// posting might be in-field. The real precise judgment (topic fit + fit
// against your CV/seniority) still happens in the Ollama classifier.

const PATTERNS = [
  // English - software
  /\bsoftware\b/i, /\bdeveloper\b/i, /\bprogrammer\b/i, /\bcoding\b/i,
  /\bcode\b/i, /\bfull.?stack\b/i, /\bbackend\b/i, /\bfrontend\b/i,
  /\bweb dev/i, /\bmobile dev/i, /\bapp dev/i, /\bengineer\b/i,
  /\bpython\b/i, /\bjava\b/i, /\bjavascript\b/i, /\btypescript\b/i,
  /\breact\b/i, /\bnode\.?js\b/i, /\bangular\b/i, /\bvue\b/i, /\bsql\b/i,
  /\b\.net\b/i, /\bc\+\+\b/i, /\bc#\b/i, /\bgolang\b/i,
  /\bswift\b/i, /\bkotlin\b/i, /\bdevops\b/i, /\bcloud\b/i, /\baws\b/i,
  /\bazure\b/i, /\bgcp\b/i, /\balgorithm/i, /\barchitect/i,

  // English - AI/ML
  /\bai\b/i, /\bartificial intelligence\b/i, /\bmachine learning\b/i,
  /\bml\b/i, /\bdeep learning\b/i, /\bnlp\b/i, /\bllm\b/i, /\bgenai\b/i,
  /\bneural network/i, /\bcomputer vision\b/i,

  // English - data
  /\bdata\b/i, /\banalyst\b/i, /\banalytics\b/i, /\bscientist\b/i,
  /\bdata science\b/i, /\betl\b/i, /\bpipeline\b/i, /\bbusiness intelligence\b/i,
  /\bbi\b/i, /\bdata engineer/i, /\bdashboard/i, /\btableau\b/i, /\bpower ?bi\b/i,

  // English - automation
  /\bautomation\b/i, /\brpa\b/i, /\bqa automation\b/i, /\btest automation\b/i,
  /\bselenium\b/i, /\bci\/cd\b/i,

  // English - QA (general, not just automation - relevant at junior level per profile)
  /\bqa\b/i, /\bquality assurance\b/i, /\bqa engineer\b/i, /\btester\b/i,
  /\bsdet\b/i, /\bmanual testing\b/i,

  // English - embedded (relevant at junior level per profile)
  /\bembedded\b/i, /\bfirmware\b/i, /\bembedded software\b/i,

  // Hebrew - software
  /תוכנה/, /מתכנת/, /מתכנתת/, /מפתח/, /מפתחת/, /פיתוח/, /תכנות/,
  /קוד/, /אלגוריתם/, /ענן/, /פולסטאק/, /פול ?סטאק/, /בקאנד/, /פרונטאנד/,

  // Hebrew - AI/ML
  /בינה מלאכותית/, /למידת מכונה/, /רשת נוירונים/,

  // Hebrew - data
  /דאטה/, /נתונים/, /אנליסט/, /אנליסטית/, /מדען נתונים/, /מדענית נתונים/,
  /ביג דאטה/,

  // Hebrew - automation
  /אוטומציה/, /בדיקות אוטומציה/,

  // Hebrew - QA (relevant at junior level per profile)
  /בדיקות תוכנה/, /בודק תוכנה/, /בודקת תוכנה/, /קיו ?איי/, /בקרת איכות/,

  // Hebrew - embedded (relevant at junior level per profile)
  /מוטבע/, /תוכנת מוטבעת/, /אמבדד/,
];

function matchesFieldsOfInterest(text) {
  if (!text) return false;
  return PATTERNS.some((re) => re.test(text));
}

export { matchesFieldsOfInterest };
