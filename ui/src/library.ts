// 논문 서재: rules that turn a folder of paper PDFs into an organized,
// searchable library. The classification axes and synonym list follow
// ems-quest-explorer (src/lib/taxonomy.ts, term_synonyms), applied as keyword
// rules on the PDF text instead of an AI call.

export interface TaxonomyItem {
  key: string;
  ko: string;
  en: string;
  synonyms: string[];
}

export type Axis = "subject" | "ems_tech" | "exercise_mode" | "outcome";
export type Categories = Record<Axis, string[]>;

export const AXES: Axis[] = ["ems_tech", "subject", "outcome", "exercise_mode"];

export const TAXONOMY: Record<Axis, TaxonomyItem[]> = {
  subject: [
    { key: "elderly", ko: "노인", en: "Older adults", synonyms: ["노인", "고령", "older adults", "older men", "older women", "elderly", "aged", "geriatric", "octogenarian"] },
    { key: "middle_aged", ko: "중년", en: "Middle-aged", synonyms: ["중년", "middle-aged", "middle aged"] },
    { key: "menopause", ko: "폐경기 여성", en: "Postmenopausal women", synonyms: ["폐경", "postmenopausal", "menopausal", "menopause"] },
    { key: "sarcopenia", ko: "근감소증", en: "Sarcopenia", synonyms: ["근감소증", "sarcopenia", "sarcopenic", "muscle wasting", "osteosarcopenia"] },
    { key: "osteoporosis", ko: "골감소증·골다공증", en: "Osteoporosis", synonyms: ["골다공증", "골감소증", "osteoporosis", "osteopenia", "bone loss", "low bone mass"] },
    { key: "obesity", ko: "비만", en: "Obesity", synonyms: ["비만", "과체중", "obesity", "obese", "overweight"] },
    { key: "diabetes", ko: "당뇨", en: "Diabetes", synonyms: ["당뇨", "diabetes", "type 2 diabetes", "T2DM", "diabetic"] },
    { key: "cancer", ko: "암환자", en: "Cancer", synonyms: ["암환자", "cancer", "oncology", "chemotherapy"] },
    { key: "cardiovascular", ko: "심혈관질환", en: "Cardiovascular disease", synonyms: ["심혈관", "심장질환", "cardiac", "cardiovascular", "heart failure", "myocardial"] },
    { key: "orthopedic", ko: "정형외과 질환", en: "Orthopedic", synonyms: ["정형외과", "orthopedic", "orthopaedic", "knee osteoarthritis", "hip replacement", "TKA", "ACL"] },
    { key: "critically_ill", ko: "중환자·입원환자", en: "Critically ill", synonyms: ["중환자", "critically ill", "intensive care", "ICU", "hospitalized"] },
    { key: "athlete", ko: "스포츠 선수", en: "Athletes", synonyms: ["선수", "athlete", "athletes", "players", "elite", "soccer", "rugby", "volleyball", "basketball", "taekwondo", "태권도", "swimming"] },
    { key: "postnatal", ko: "출산 후 여성", en: "Postnatal women", synonyms: ["출산", "산후", "postnatal", "postpartum", "diastasis recti"] },
  ],
  ems_tech: [
    { key: "wb_ems", ko: "전신 EMS", en: "WB-EMS", synonyms: ["WB-EMS", "WBEMS", "whole body EMS", "whole-body EMS", "whole-body electromyostimulation", "whole body electromyostimulation", "whole-body electrostimulation", "whole body electrical muscle stimulation", "whole-body electrical muscle stimulation", "전신 EMS", "전신EMS", "전신 전기근육자극", "전신 전기자극", "전신전기자극"] },
    { key: "local_ems", ko: "국소 EMS", en: "Local EMS", synonyms: ["local EMS", "localized EMS", "국소 EMS", "superimposed", "superimlosed"] },
    { key: "nmes", ko: "신경근 전기자극(NMES)", en: "NMES", synonyms: ["NMES", "neuromuscular electrical stimulation", "신경근 전기자극", "신경근전기자극"] },
    { key: "fes", ko: "기능적 전기자극(FES)", en: "FES", synonyms: ["FES", "functional electrical stimulation", "기능적 전기자극"] },
    { key: "low_frequency", ko: "저주파 자극", en: "Low-frequency stimulation", synonyms: ["저주파", "low frequency", "low-frequency"] },
    { key: "medium_freq", ko: "중주파·러시안 전류", en: "Medium-frequency / Russian current", synonyms: ["러시안 전류", "러시안전류", "러시아 전류", "Russian current", "Russian electrical stimulation", "Russian stimulation", "중주파", "medium frequency", "medium-frequency"] },
    { key: "tens_micro", ko: "TENS·미세전류", en: "TENS / microcurrent", synonyms: ["TENS", "transcutaneous electrical nerve stimulation", "경피신경 전기자극", "경피신경전기자극", "미세전류", "미세 전류", "microcurrent", "MENS"] },
    { key: "general_es", ko: "전기자극 일반", en: "Electrotherapy in general", synonyms: ["electrotherapy", "electrical stimulation therapy", "전기치료", "전기자극치료", "의용전류", "의용 전류"] },
  ],
  exercise_mode: [
    { key: "resistance", ko: "저항운동", en: "Resistance training", synonyms: ["resistance training", "resistance exercise", "strength training", "weight training", "저항운동", "근력운동"] },
    { key: "aerobic", ko: "유산소운동", en: "Aerobic", synonyms: ["aerobic", "endurance training", "유산소"] },
    { key: "hiit", ko: "HIIT", en: "HIIT", synonyms: ["HIIT", "high-intensity interval", "고강도 인터벌"] },
    { key: "walking", ko: "걷기", en: "Walking", synonyms: ["walking", "nordic walking", "걷기", "노르딕"] },
    { key: "cycling", ko: "사이클링", en: "Cycling", synonyms: ["cycling", "cycle ergometer", "사이클"] },
    { key: "stretching", ko: "스트레칭", en: "Stretching", synonyms: ["stretching", "PNF", "스트레칭"] },
    { key: "rehabilitation", ko: "재활운동", en: "Rehabilitation", synonyms: ["rehabilitation", "rehab", "재활"] },
  ],
  outcome: [
    { key: "strength", ko: "근력", en: "Strength", synonyms: ["strength", "muscle strength", "근력", "MVC", "1RM", "isokinetic", "isometric", "등속성", "악력", "handgrip", "leg press", "knee extension", "chair stand"] },
    { key: "muscle_mass", ko: "근육량·근두께", en: "Muscle mass", synonyms: ["muscle mass", "hypertrophy", "muscle thickness", "cross-sectional area", "근육량", "근비대", "근두께", "근육두께", "골격근량", "skeletal muscle mass", "appendicular"] },
    { key: "body_composition", ko: "신체구성", en: "Body composition", synonyms: ["body composition", "fat mass", "body fat", "lean body mass", "lean mass", "체성분", "신체구성", "체지방", "제지방", "골격근량", "abdominal fat"] },
    { key: "bone_density", ko: "골밀도", en: "Bone density", synonyms: ["BMD", "bone density", "bone mineral density", "DXA", "T-score", "골밀도", "trabecular bone"] },
    { key: "metabolism", ko: "대사·혈당", en: "Metabolism", synonyms: ["metabolic rate", "resting metabolic", "basal metabolic", "glucose", "HbA1c", "insulin", "HOMA-IR", "혈당", "대사", "metabolic syndrome", "대사증후군", "lactate", "젖산"] },
    { key: "cardio", ko: "심폐체력", en: "Cardiorespiratory fitness", synonyms: ["VO2max", "VO2 max", "VO2peak", "VO2 peak", "aerobic capacity", "cardiorespiratory", "심폐", "최대산소섭취량"] },
    { key: "performance", ko: "운동수행력", en: "Performance", synonyms: ["jump", "jumping", "sprint", "power", "performance", "점프", "순발력", "경기력", "countermovement"] },
    { key: "gait_balance", ko: "보행·균형", en: "Gait and balance", synonyms: ["gait", "walking speed", "gait speed", "TUG", "6MWT", "balance", "BBS", "보행", "균형"] },
    { key: "pain", ko: "통증", en: "Pain", synonyms: ["pain", "VAS", "NRS", "WOMAC", "통증", "low back pain", "요통"] },
    { key: "recovery", ko: "회복·근손상", en: "Recovery", synonyms: ["recovery", "fatigue", "DOMS", "CK", "creatine kinase", "회복", "피로", "rhabdomyolysis"] },
    { key: "safety", ko: "안전성", en: "Safety", synonyms: ["safety", "adverse", "contraindication", "안전", "부작용", "금기"] },
  ],
};

/** Search synonyms from ems-quest-explorer's term_synonyms seed. */
const TERM_SYNONYMS: string[][] = [
  ["노인", "고령자", "어르신", "elderly", "older adults", "aging", "seniors", "aged"],
  ["성인", "adult", "adults"],
  ["청소년", "adolescent", "teen", "teenager"],
  ["아동", "어린이", "child", "children", "pediatric"],
  ["여성", "여자", "female", "women"],
  ["남성", "남자", "male", "men"],
  ["근감소증", "사르코페니아", "sarcopenia", "muscle wasting"],
  ["비만", "obesity", "obese", "overweight"],
  ["당뇨", "당뇨병", "diabetes", "T2DM", "type 2 diabetes"],
  ["고혈압", "hypertension", "high blood pressure"],
  ["회복", "피로", "recovery", "fatigue", "DOMS", "muscle soreness"],
  ["재활", "rehabilitation", "rehab"],
  ["만성요통", "요통", "low back pain", "LBP", "chronic low back pain"],
  ["뇌졸중", "중풍", "stroke", "CVA"],
  ["척수손상", "spinal cord injury", "SCI"],
  ["파킨슨병", "파킨슨", "Parkinson"],
  ["골다공증", "osteoporosis", "osteopenia"],
  ["혈당", "공복혈당", "glucose", "fasting glucose", "blood glucose", "HOMA-IR", "HbA1c"],
  ["인슐린저항성", "insulin resistance", "HOMA-IR"],
  ["심박변이도", "HRV", "heart rate variability"],
  ["최대산소섭취량", "VO2max", "VO2 peak", "aerobic capacity"],
  ["골밀도", "BMD", "bone density", "bone mineral density", "DXA"],
  ["근력", "근육강도", "muscle strength", "strength", "MVC", "1RM"],
  ["근육량", "근육질량", "muscle mass", "lean mass", "SMM", "ASM"],
  ["체지방", "체지방률", "body fat", "fat mass", "%fat"],
  ["보행", "걸음걸이", "gait", "walking", "TUG", "timed up and go", "6MWT"],
  ["균형", "평형", "balance", "postural stability", "BBS"],
  ["통증", "pain", "VAS", "NRS"],
  ["삶의질", "QOL", "quality of life", "SF-36"],
  ["근지구력", "muscle endurance", "endurance"],
  ["악력", "grip strength", "handgrip"],
  ["전신EMS", "전신 EMS", "WB-EMS", "whole body EMS", "whole-body electromyostimulation", "whole-body electrical muscle stimulation", "전신 전기근육자극"],
  ["국소EMS", "local EMS", "localized EMS"],
  ["신경근전기자극", "NMES", "neuromuscular electrical stimulation"],
  ["기능적전기자극", "FES", "functional electrical stimulation"],
  ["스쿼트", "squat", "squats"],
  ["런지", "lunge"],
  ["데드리프트", "deadlift"],
  ["플랭크", "plank"],
  ["레그프레스", "leg press"],
  ["근두께", "근육두께", "muscle thickness"],
  ["등속성", "isokinetic"],
  ["주파수", "frequency", "Hz"],
  ["빈도", "frequency", "sessions per week"],
];

// ---------------------------------------------------------------- file names

const MATERIAL = /(사용설명서|설명서|브로셔|브로슈어|매뉴얼|manual|brochure|소개서|카탈로그|catalog)/i;

export function isMaterial(fileName: string): boolean {
  return MATERIAL.test(fileName);
}

/** `2018_제목 홍길동 박사.pdf` -> year 2018, title "제목". Underscores read as spaces
 * when the name has no year prefix. */
export function parseFileName(fileName: string): { year: number | null; title: string } {
  let base = fileName.replace(/\.[a-z0-9]+$/i, "");
  let year: number | null = null;
  const prefixed = /^((?:19|20)\d{2})[_\s-]+(.+)$/.exec(base);
  if (prefixed) {
    year = Number(prefixed[1]);
    base = prefixed[2];
  } else {
    base = base.replace(/_/g, " ");
  }
  base = base.replace(/\s+[가-힣]{2,4}\s*박사\s*$/, "");
  return { year, title: base.replace(/\s+/g, " ").trim() };
}

export function detectDoi(text: string): string | null {
  const found = /\b(10\.\d{4,9}\/[^\s"<>]+)/i.exec(text);
  if (!found) return null;
  return found[1].replace(/[).,;:\]]+$/, "");
}

export function languageOf(text: string): "ko" | "en" {
  const hangul = (text.match(/[가-힣]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  return hangul > 0 && hangul / (hangul + latin) > 0.3 ? "ko" : "en";
}

// ---------------------------------------------------------------- matching

const SHORT_LATIN = /^[A-Za-z0-9%+-]{1,4}$/;

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** How often `term` occurs in `text` (case-insensitive). Short Latin terms
 * (CK, VAS, pain) only count as whole words. */
export function countTerm(text: string, term: string): number {
  if (!term) return 0;
  if (SHORT_LATIN.test(term)) {
    const re = new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(term)}(?![A-Za-z0-9])`, "gi");
    return (text.match(re) ?? []).length;
  }
  const hay = text.toLowerCase();
  const needle = term.toLowerCase();
  let n = 0;
  for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) n++;
  return n;
}

/** Categories on each axis: a synonym in the title, or two mentions in the
 * opening text (title page and abstract). */
export function classify(title: string, openingText: string): Categories {
  const out = { subject: [], ems_tech: [], exercise_mode: [], outcome: [] } as Categories;
  for (const axis of AXES) {
    for (const item of TAXONOMY[axis]) {
      const inTitle = item.synonyms.some((s) => countTerm(title, s) > 0);
      const mentions = item.synonyms.reduce((sum, s) => sum + countTerm(openingText, s), 0);
      if (inTitle || mentions >= 2) out[axis].push(item.key);
    }
  }
  return out;
}

const TAXONOMY_ITEMS = AXES.flatMap((axis) => TAXONOMY[axis]);

/** A paper's categories: the ones the rules found in its text plus any set by
 * hand in its study details (`details.categories`). Hand-set keys the library
 * doesn't know are dropped. Kept apart from the rules' result so re-reading
 * the PDF never loses them. */
export function paperCategories(paper: {
  meta: { categories: Partial<Categories> };
  details?: { categories?: Partial<Record<string, string[]>> } | null;
}): Categories {
  const manual = paper.details?.categories ?? {};
  const out = {} as Categories;
  for (const axis of AXES) {
    const known = new Set(TAXONOMY[axis].map((i) => i.key));
    const keys = [...(paper.meta.categories[axis] ?? []), ...(manual[axis] ?? []).filter((k) => known.has(k))];
    out[axis] = [...new Set(keys)];
  }
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");

/** Search words -> one group per word (a paper must match every group, any
 * term within it). Quoted phrases stay whole. */
export function expandQuery(rawQuery: string): string[][] {
  const query = rawQuery.normalize("NFC");
  const tokens: string[] = [];
  const re = /"([^"]+)"|(\S+)/g;
  for (let m = re.exec(query); m; m = re.exec(query)) {
    const t = (m[1] ?? m[2]).trim();
    if (t) tokens.push(t);
  }
  return tokens.map((token) => {
    const group = [token];
    const key = norm(token);
    const add = (terms: string[]) => {
      for (const s of terms) if (!group.some((g) => norm(g) === norm(s))) group.push(s);
    };
    // True synonyms expand from any member.
    for (const syn of TERM_SYNONYMS) if (syn.some((s) => norm(s) === key)) add(syn);
    // A category expands only from its own name: "선수" finds every sport,
    // "taekwondo" finds taekwondo.
    for (const item of TAXONOMY_ITEMS) {
      if ([item.ko, item.en, item.key, item.synonyms[0]].some((s) => norm(s) === key)) add(item.synonyms);
    }
    return group;
  });
}

export function taxonomyLabel(axis: Axis, key: string, korean: boolean): string {
  const item = TAXONOMY[axis].find((i) => i.key === key);
  return item ? (korean ? item.ko : item.en) : key;
}

// ---------------------------------------------------------------- indexing

/** Bump when the rules above change, so stored papers are read again.
 * Papers already read are re-classified from their stored text (see
 * `pagesToIndex`), so OCR text added for scanned papers is kept. Categories set
 * by hand live in the study details (see `paperCategories`). */
export const RULES_VERSION = 2;

export interface PaperMeta {
  title: string;
  year: number | null;
  doi: string | null;
  lang: "ko" | "en";
  categories: Categories;
  material: boolean;
  rules: number;
}

/** Collapse the spacing PDF text extraction leaves behind. */
export function tidyPageText(text: string): string {
  // PDFs sometimes yield half of a surrogate pair, which no JSON parser accepts.
  return text
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim();
}

/** Details for one paper: year and title from the file name, the rest from
 * the first two pages (title page and abstract). */
export function buildMeta(rawFileName: string, pages: string[]): PaperMeta {
  // macOS may store Korean file names decomposed (NFD), which matches nothing typed.
  const fileName = rawFileName.normalize("NFC");
  const { year, title } = parseFileName(fileName);
  const opening = pages.slice(0, 2).join(" ");
  return {
    title,
    year,
    doi: detectDoi(opening),
    lang: languageOf(`${title} ${opening.slice(0, 4000)}`),
    categories: classify(title, opening),
    material: isMaterial(fileName),
    rules: RULES_VERSION,
  };
}

/** The page texts to classify a paper from. A paper that has been read keeps
 * its stored text (which may include OCR of a scanned PDF); the PDF is read
 * again only when there is no stored text with any words in it. */
export async function pagesToIndex(
  paper: { indexed?: boolean },
  readStored: () => Promise<string[] | null>,
  readPdf: () => Promise<string[]>,
): Promise<string[]> {
  if (paper.indexed) {
    const stored = await readStored().catch(() => null);
    if (stored?.some((page) => page.trim())) return stored;
  }
  return readPdf();
}

/** Split text into plain and matched parts for highlighting, using the same
 * matching as search (short Latin words only as whole words). */
export function highlightParts(text: string, terms: string[]): { text: string; hit: boolean }[] {
  const patterns = [...terms]
    .filter((t) => t.trim())
    .sort((a, b) => b.length - a.length)
    .map((t) =>
      SHORT_LATIN.test(t) ? `(?<![A-Za-z0-9])${escapeRegExp(t)}(?![A-Za-z0-9])` : escapeRegExp(t),
    );
  if (!patterns.length) return [{ text, hit: false }];
  const re = new RegExp(patterns.join("|"), "gi");
  const parts: { text: string; hit: boolean }[] = [];
  let last = 0;
  for (const match of text.matchAll(re)) {
    const at = match.index ?? 0;
    if (!match[0]) continue;
    if (at > last) parts.push({ text: text.slice(last, at), hit: false });
    parts.push({ text: match[0], hit: true });
    last = at + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), hit: false });
  return parts.length ? parts : [{ text, hit: false }];
}

// ---------------------------------------------------------------- study details

/** Study details saved by the research pack (`library_details.py`); same keys
 * and order as its FIELDS. Every value carries the page and sentence it came from. */
export const DETAIL_FIELDS: { key: string; ko: string; en: string }[] = [
  { key: "purpose", ko: "연구 목적", en: "Purpose" },
  { key: "design", ko: "연구 설계", en: "Design" },
  { key: "subjects", ko: "연구 대상", en: "Participants" },
  { key: "sample_size", ko: "대상자 수", en: "Sample size" },
  { key: "age", ko: "나이", en: "Age" },
  { key: "gender", ko: "성별", en: "Sex" },
  { key: "groups", ko: "집단 구성", en: "Groups" },
  { key: "ems_type", ko: "EMS 방식", en: "EMS type" },
  { key: "device", ko: "장비", en: "Device" },
  { key: "frequency_hz", ko: "주파수(Hz)", en: "Frequency (Hz)" },
  { key: "pulse_width_us", ko: "펄스 폭(µs)", en: "Pulse width (µs)" },
  { key: "on_off", ko: "자극·휴식 시간", en: "On/off time" },
  { key: "intensity", ko: "강도", en: "Intensity" },
  { key: "session_min", ko: "1회 시간(분)", en: "Session (min)" },
  { key: "sessions_per_week", ko: "주당 횟수", en: "Sessions per week" },
  { key: "weeks", ko: "기간(주)", en: "Duration (weeks)" },
  { key: "exercise", ko: "함께 한 운동", en: "Exercise" },
  { key: "measures", ko: "측정 항목", en: "Measures" },
  { key: "conclusion", ko: "결론", en: "Conclusion" },
];

export interface DetailValue {
  value: string | number;
  page: number;
  quote: string;
}

export interface DetailResult {
  measure: string;
  group?: string;
  before?: string;
  after?: string;
  change?: string;
  p?: string;
  page: number;
  quote: string;
}

/** A note on weak evidence (abstract and body disagree, no randomization...),
 * with the sentences in the paper that show it. */
export interface DetailCaution {
  note: string;
  evidence: { page: number; quote: string }[];
}

export interface PaperDetails {
  /** Categories set by hand, added to the ones the rules found. */
  categories?: Partial<Record<Axis, string[]>>;
  made_by?: string;
  made_at?: string;
  checked_by_person?: boolean;
  /** The day a person marked it checked, `YYYY-MM-DD`. */
  checked_at?: string;
  fields?: Record<string, DetailValue>;
  results?: DetailResult[];
  cautions?: DetailCaution[];
}

/** Caution notes that have text and at least one quoted page to show. */
export function detailCautions(details: PaperDetails | null | undefined): DetailCaution[] {
  return (details?.cautions ?? []).flatMap((item) => {
    const evidence = (item?.evidence ?? []).filter((q) => Number.isInteger(q?.page) && q.page > 0 && q.quote);
    return typeof item?.note === "string" && item.note.trim() && evidence.length ? [{ note: item.note, evidence }] : [];
  });
}

/** The paper has study details that no person has checked against the PDF yet. */
export function needsCheck(paper: { details?: PaperDetails | null }): boolean {
  return Boolean(paper.details) && !paper.details?.checked_by_person;
}

/** `YYYY-MM-DD` of the person's own calendar day. */
export function localDate(now: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export function detailRows(details: PaperDetails | null | undefined, korean: boolean) {
  const fields = details?.fields ?? {};
  return DETAIL_FIELDS.flatMap(({ key, ko, en }) => {
    const item = fields[key];
    if (!item || item.value === "" || item.value == null) return [];
    return [{ key, label: korean ? ko : en, value: String(item.value), page: item.page, quote: item.quote }];
  });
}

/** A few words from the start of a sentence, for the PDF viewer's find. */
export function findPhrase(quote: string): string {
  return quote.split(/\s+/).filter(Boolean).slice(0, 3).join(" ");
}

export interface CardFacts {
  sampleSize?: string;
  schedule: string[];
  protocol: string[];
  finding?: string;
}

/** The few study details a paper card shows at a glance. Numbers get their
 * unit; values written out in words are shown as written. */
export function cardFacts(details: PaperDetails | null | undefined, korean: boolean): CardFacts {
  const fields = details?.fields ?? {};
  const get = (key: string) => {
    const value = fields[key]?.value;
    return value === undefined || value === null || value === "" ? undefined : value;
  };
  const unit = (key: string, ko: (n: number) => string, en: (n: number) => string) => {
    const value = get(key);
    if (value === undefined) return [];
    return [typeof value === "number" ? (korean ? ko(value) : en(value)) : String(value)];
  };
  const sampleSize = get("sample_size");
  const finding = get("conclusion");
  return {
    // The card has room for the count only; the full value is in the details.
    sampleSize: String(sampleSize ?? "").match(/^\s*(\d+)/)?.[1],
    schedule: [
      ...unit("weeks", (n) => `${n}주`, (n) => `${n} wk`),
      ...unit("sessions_per_week", (n) => `주 ${n}회`, (n) => `${n}×/wk`),
      ...unit("session_min", (n) => `1회 ${n}분`, (n) => `${n} min`),
    ],
    protocol: [
      ...unit("frequency_hz", (n) => `${n}Hz`, (n) => `${n}Hz`),
      ...unit("pulse_width_us", (n) => `${n}µs`, (n) => `${n}µs`),
      ...unit("on_off", String, String),
    ],
    finding: finding === undefined ? undefined : String(finding),
  };
}
