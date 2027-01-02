import crypto from 'crypto';
import { PDFDocument } from 'pdf-lib';

const {
  GEMINI_API_KEY,
  GEMINI_API_KEY_2,
  GEMINI_API_KEY_3,
  GEMINI_API_KEY_4,
  GEMINI_API_KEY_5,
  GEMINI_API_KEY_6,
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  GOOGLE_REFRESH_TOKEN
} = process.env;

// Saari 6 API keys ki list (khali wali automatically filter ho jayegi)
const API_KEYS = [
  GEMINI_API_KEY,
  GEMINI_API_KEY_2,
  GEMINI_API_KEY_3,
  GEMINI_API_KEY_4,
  GEMINI_API_KEY_5,
  GEMINI_API_KEY_6
].filter(Boolean);
let activeKeyIndex = 0;

if (API_KEYS.length === 0) {
  throw new Error('No Gemini API key found in environment variables.');
}

const API = 'https://www.googleapis.com/drive/v3/files';
const QZ_URL = 'https://generativelanguage.googleapis.com/v1beta/';
const FILES_UPLOAD_URL = 'https://generativelanguage.googleapis.com/upload/v1beta/files';
const QZFULL = /(^|[^a-z])(bpsc|tre|ssc|ctet|stet|upsc|pyq|full[ _-]*(test|mock|paper)|mock[ _-]*test|previous[ _-]*year)([^a-z]|$)/i;
const SUB_KEYS = ['history','polity','geo','math','reason','eng','hindi','sci','comp','ca','phy','chem','bio','eco','env','sst','sans','teach','child','gk','life'];

const MAX_BATCHES_PER_RUN = 150;
const MAX_SKIP_PER_PDF = 5000; // Bade PDFs/chunks ke liye limit 5000
const MAX_RUN_MS = 20 * 60 * 1000;
const MAX_EMPTY_STREAK = 4; // 2 ki jagah 4 taaki chunk jaldi close na ho
const LOW_YIELD_RECHECK_THRESHOLD = 15; // <15 Qs wale done PDFs ek baar re-check honge
const PAGES_PER_CHUNK = 120; // Ek baar mein max 120 pages bhejega (1M token limit se kaafi neeche)
const RUN_START = Date.now();

// [subject, section, chapters] : naam index.html se hu-b-hu milne chahiye
const CH = [
  ['his', 'प्राचीन भारत', 'इतिहास के स्रोत|पाषाण काल|सिंधु सभ्यता|ऋग्वैदिक काल|उत्तर वैदिक काल|महाजनपद|बौद्ध धर्म|जैन धर्म|मौर्य साम्राज्य|मौर्योत्तर काल|गुप्त साम्राज्य|हर्ष और बाद का काल|संगम काल'],
  ['his', 'मध्यकालीन भारत', 'राजपूत|चोल और दक्षिण भारत|अरब-तुर्क आक्रमण|गुलाम और खिलजी वंश|तुगलक से लोदी|विजयनगर-बहमनी|भक्ति-सूफी|बाबर से शेरशाह|अकबर से औरंगजेब|मराठा'],
  ['his', 'आधुनिक भारत', 'यूरोपीय आगमन|कंपनी का विस्तार|भूमि और आर्थिक नीति|गवर्नर-वायसराय|1857 का विद्रोह|किसान-जनजातीय विद्रोह|समाज सुधार|प्रेस-शिक्षा|कांग्रेस और उदारवादी|स्वदेशी और गरम दल|गांधी: असहयोग|सविनय अवज्ञा|भारत छोड़ो से आज़ादी|क्रांतिकारी|बिहार का इतिहास|विश्व इतिहास'],
  ['pol', 'राजव्यवस्था', 'संविधान निर्माण|प्रस्तावना-अनुसूची|संघ और नागरिकता|मौलिक अधिकार|नीति निदेशक-कर्तव्य|राष्ट्रपति-उपराष्ट्रपति|प्रधानमंत्री-मंत्रिपरिषद|संसद|राज्य सरकार|सर्वोच्च न्यायालय|उच्च-अधीनस्थ न्यायालय|पंचायत-नगरपालिका|चुनाव-दल|आयोग|केंद्र-राज्य संबंध|आपातकाल|संविधान संशोधन'],
  ['geo', 'भूगोल', 'सौरमंडल|पृथ्वी की गतियाँ|भू-आकृतियाँ|वायुमंडल|महासागर|महाद्वीप|भारत की स्थिति|पर्वत-पठार-मैदान|नदियाँ|जलवायु|मिट्टी|वन-वन्यजीव|कृषि|खनिज-ऊर्जा|उद्योग|परिवहन|जनसंख्या|बिहार का भूगोल'],
  ['sci', 'भौतिकी', 'मापन|गति|बल|गुरुत्व|कार्य-ऊर्जा|दाब|ऊष्मा|ध्वनि|प्रकाश|विद्युत|चुंबकत्व|आधुनिक भौतिकी|अंतरिक्ष'],
  ['sci', 'रसायन विज्ञान', 'पदार्थ|परमाणु संरचना|आवर्त सारणी|रासायनिक बंधन|अभिक्रिया|अम्ल-क्षार-लवण|धातु-अधातु|कार्बन यौगिक|ईंधन|दैनिक रसायन'],
  ['sci', 'जीव विज्ञान', 'कोशिका|ऊतक|वर्गीकरण|पाचन-पोषण|श्वसन-रक्त|उत्सर्जन|तंत्रिका-हार्मोन|कंकाल-ज्ञानेंद्रियाँ|रोग|पौधे|जनन|आनुवंशिकी|पर्यावरण'],
  ['gk', 'स्टैटिक GK', 'महत्वपूर्ण दिवस-थीम|पुरस्कार-सम्मान|पुस्तकें-लेखक|अंतरराष्ट्रीय संगठन-मुख्यालय|खेल-खिलाड़ी-शब्दावली|कला-संस्कृति-नृत्य-त्योहार|प्रमुख संस्थान-अनुसंधान केंद्र|प्रथम-सर्वाधिक-सबसे बड़ा|कंप्यूटर-प्रौद्योगिकी|बिहार-यूपी विशेष GK'],
  ['ca', 'करेंट अफेयर्स', 'नियुक्तियाँ-चर्चित व्यक्ति|पुरस्कार-सम्मान (CA)|खेल समसामयिकी|सरकारी योजनाएँ-नीतियाँ|सूचकांक-रिपोर्ट-रैंकिंग|सैन्य अभ्यास-रक्षा|सम्मेलन-समझौते-बैठकें|विज्ञान-अंतरिक्ष-प्रौद्योगिकी|अर्थव्यवस्था-बजट-बैंकिंग|राष्ट्रीय-अंतरराष्ट्रीय घटनाक्रम|बिहार-यूपी करेंट अफेयर्स|निधन-पुस्तकें-दिवस (CA)']
];

const TAG_SUBS = ['his', 'pol', 'geo', 'sci', 'gk', 'ca', 'eco', 'env', 'math', 'reason', 'hindi', 'eng', 'sans', 'comp', 'teach', 'child', 'life'];
const FIXED = CH.flatMap(([s, sec, l]) => l.split('|').map(c => s + '|' + sec + '|' + c));
const FIXED_NAMES = new Set(FIXED.map(v => { const p = v.split('|'); return p[0] + '|' + p[2]; }));

// Gemini ke jawab se x.g aur x.m banao; galat ho to khali chhodo, tag_chapters.mjs baad mein lagayega
function tagFields(x) {
  const p = String(x.tag || '').split('|').map(v => v.trim());
  const out = {};
  const s = p[0].toLowerCase(), ch = p[p.length - 1];
  if (p.length >= 2 && TAG_SUBS.includes(s) && ch) {
    if (FIXED_NAMES.has(s + '|' + ch)) out.g = s + '|' + ch;
    else if (p.length === 3 && p[1]) out.g = s + '|' + p[1] + '|' + ch;
  }
  const m = String(x.month || '').trim();
  if (/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(m)) out.m = m;
  return out;
}

// Strict Audit Check: Kaun sa PDF dubara scan hona chahiye
function getRecheckReason(rec) {
  if (!rec || !rec.done) return null;

  // 1. Error se ruka tha -> hamesha retry karega (resume from last offset/skip)
  if (rec.stopReason === 'error_max_tries') return 'error_retry';

  // 2. Agar ek baar recheck ho chuka hai to dubara nahi (infinite loop guard)
  if (rec.recheckDone) return null;

  // 3. max_skip limit se ruka tha
  if (rec.stopReason === 'max_skip') return 'max_skip_resume';

  // 4. empty_streak (lagatar 0 fresh Qs) se band hua tha
  if (rec.stopReason === 'empty_streak') return 'empty_streak_audit';

  // 5. Low-yield (<15 Qs)
  if ((rec.q?.length || 0) < LOW_YIELD_RECHECK_THRESHOLD) return 'low_yield_audit';

  return null;
}

const isCleanDone = (rec) => !!(rec && rec.done && !getRecheckReason(rec));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const elapsedStr = () => {
  const sec = Math.floor((Date.now() - RUN_START) / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
};
const isTimeUp = () => (Date.now() - RUN_START) >= MAX_RUN_MS;

function isRetryableStatus(status, msg = '') {
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /high demand|overload|quota|rate limit|resource exhausted|temporar/i.test(msg)
  );
}

async function getAccessToken() {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: GOOGLE_REFRESH_TOKEN,
      grant_type: 'refresh_token'
    })
  });
  const j = await r.json();
  if (!r.ok) throw new Error('Token error: ' + JSON.stringify(j));
  return j.access_token;
}

async function driveApi(url, token, opt = {}) {
  const r = await fetch(url, {
    ...opt,
    headers: { ...opt.headers, Authorization: 'Bearer ' + token }
  });
  if (!r.ok) throw new Error(`Drive ${r.status}: ${await r.text()}`);
  return r;
}

async function listDrive(token, q) {
  let out = [], page = '';
  do {
    const url = `${API}?pageSize=1000&fields=nextPageToken,files(id,name,size,description,md5Checksum)&q=${encodeURIComponent(q)}${page ? '&pageToken=' + page : ''}`;
    const j = await (await driveApi(url, token)).json();
    out.push(...(j.files || []));
    page = j.nextPageToken || '';
  } while (page);
  return out;
}

async function saveQuizToDrive(token, quizFileId, byId) {
  let src = [...byId.values()];
  if (quizFileId) {
    // taaza file padho; sirf is run mein badle record milao
    const latest = await (await driveApi(`${API}/${quizFileId}?alt=media`, token)).json();
    const out = new Map(latest.src.map(r => [r.id, r]));
    const key = x => x.t + x.o.join('|');
    for (const r of src) {
      if (!(r.u >= RUN_START)) continue;
      const old = out.get(r.id);
      if (!old) { out.set(r.id, r); continue; }
      const qs = new Map(old.q.map(x => [key(x), x]));
      for (const x of r.q) if (!qs.has(key(x))) qs.set(key(x), x);
      const { done, recheckDone, recheckP1Done, stopReason, skip, pageOffset, tries, u } = r;
      out.set(r.id, { ...old, done, recheckDone, recheckP1Done, stopReason, skip, pageOffset, tries, u, q: [...qs.values()] });
    }
    src = [...out.values()];
  } else {
    const dirs = await listDrive(token, "trashed=false and appProperties has { key='bastaDir' and value='1' }");
    const meta = { name: 'basta-quiz.json', parents: dirs[0] ? [dirs[0].id] : [], appProperties: { bastaQuiz: '1' } };
    quizFileId = (await (await driveApi(API, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(meta)
    })).json()).id;
  }
  await driveApi(`https://www.googleapis.com/upload/drive/v3/files/${quizFileId}?uploadType=media`, token, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ v: 1, src })
  });
  return quizFileId;
}

// ==========================================
// PDF PAGE-CHUNKING (prevents 1M token limit errors)
// ==========================================
async function slicePdfChunk(pdfBuffer, startPage, chunkSize) {
  const srcDoc = await PDFDocument.load(pdfBuffer, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  const endPage = Math.min(startPage + chunkSize, totalPages);

  if (startPage === 0 && endPage >= totalPages) {
    return { buffer: pdfBuffer, totalPages, startPage, endPage, isFull: true };
  }

  const outDoc = await PDFDocument.create();
  const pageIndices = [];
  for (let p = startPage; p < endPage; p++) pageIndices.push(p);

  const copied = await outDoc.copyPages(srcDoc, pageIndices);
  copied.forEach((page) => outDoc.addPage(page));
  const bytes = await outDoc.save();

  return {
    buffer: Buffer.from(bytes),
    totalPages,
    startPage,
    endPage,
    isFull: false
  };
}

// ==========================================
// GEMINI FILES API UPLOAD (supports >20MB / 40MB+ PDFs)
// ==========================================
async function uploadToGeminiFiles(pdfBuffer, displayName, apiKey) {
  const size = pdfBuffer.byteLength;
  const startRes = await fetch(FILES_UPLOAD_URL, {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(size),
      'X-Goog-Upload-Header-Content-Type': 'application/pdf',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ file: { display_name: displayName } })
  });

  if (!startRes.ok) {
    throw new Error(`Files API start failed (${startRes.status}): ${await startRes.text()}`);
  }

  const uploadUrl = startRes.headers.get('x-goog-upload-url');
  if (!uploadUrl) {
    throw new Error('Files API did not return x-goog-upload-url');
  }

  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(size),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize'
    },
    body: pdfBuffer
  });

  if (!uploadRes.ok) {
    throw new Error(`Files API upload failed (${uploadRes.status}): ${await uploadRes.text()}`);
  }

  const info = await uploadRes.json();
  let file = info.file || info;

  let waits = 0;
  while (file.state === 'PROCESSING' && waits < 12) {
    await sleep(3000);
    waits++;
    const checkRes = await fetch(`${QZ_URL}${file.name}`, {
      headers: { 'x-goog-api-key': apiKey }
    });
    if (checkRes.ok) {
      file = await checkRes.json();
    }
  }
  if (file.state === 'FAILED') {
    throw new Error(`Files API processing failed for ${displayName}`);
  }

  return file;
}

async function geminiCall(body, { retries = 2, baseDelayMs = 4000, pdfContext = null } = {}) {
  const models = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
  let lastErr;

  for (let kTry = 0; kTry < API_KEYS.length; kTry++) {
    const keyIdx = (activeKeyIndex + kTry) % API_KEYS.length;
    const currentKey = API_KEYS[keyIdx];
    let keyExhausted = false;

    let requestBody = body;
    if (pdfContext) {
      if (!pdfContext.cache.has(keyIdx)) {
        console.log(` -> [${elapsedStr()}] Uploading PDF chunk to Gemini Files API (Key #${keyIdx + 1})...`);
        const file = await uploadToGeminiFiles(pdfContext.buffer, pdfContext.name, currentKey);
        pdfContext.cache.set(keyIdx, file.uri);
      }
      const fileUri = pdfContext.cache.get(keyIdx);
      requestBody = {
        ...body,
        contents: [
          {
            parts: [
              { file_data: { mime_type: 'application/pdf', file_uri: fileUri } },
              { text: pdfContext.prompt }
            ]
          }
        ]
      };
    }

    for (const m of models) {
      for (let attempt = 1; attempt <= retries; attempt++) {
        try {
          const r = await fetch(`${QZ_URL}models/${m}:generateContent`, {
            method: 'POST',
            headers: { 'x-goog-api-key': currentKey, 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody)
          });
          const j = await r.json().catch(() => ({}));
          if (r.ok) {
            activeKeyIndex = keyIdx;
            console.log(` -> [${elapsedStr()}] Used model: ${m} (Key #${keyIdx + 1})`);
            return j;
          }

          const errMsg = j.error?.message || '';

          if (r.status === 429 || r.status === 403) {
            lastErr = new Error(`${m} (Key #${keyIdx + 1}): ${r.status} ${errMsg}`);
            lastErr.isTemporary = r.status === 429;
            keyExhausted = true;
            console.warn(` -> [${elapsedStr()}] Key #${keyIdx + 1} limit/quota hit (${r.status}), switching to next key...`);
            break;
          }

          if (r.status === 404) {
            lastErr = new Error(`${m} (Key #${keyIdx + 1}): ${r.status} ${errMsg}`);
            console.warn(` -> [${elapsedStr()}] ${m} not found (404), trying next model on same key...`);
            break;
          }

          if (isRetryableStatus(r.status, errMsg)) {
            lastErr = new Error(`${m} (Key #${keyIdx + 1}): ${r.status} ${errMsg}`);
            lastErr.isTemporary = true;
            if (attempt < retries) {
              const waitMs = baseDelayMs * Math.pow(2, attempt - 1);
              console.warn(` -> [${elapsedStr()}] ${m} busy (${r.status}), retry ${attempt}/${retries} in ${waitMs / 1000}s...`);
              await sleep(waitMs);
              continue;
            }
            console.warn(` -> [${elapsedStr()}] ${m} failed (${r.status}), trying next model on same key...`);
            break;
          }

          throw new Error(`${m} (Key #${keyIdx + 1}): ${r.status} ${errMsg}`);
        } catch (e) {
          if (e.isTemporary) {
            lastErr = e;
            break;
          }
          lastErr = e;
          if (attempt < retries && !/:\s*400\b/.test(e.message)) {
            const waitMs = baseDelayMs * Math.pow(2, attempt - 1);
            console.warn(` -> [${elapsedStr()}] ${m} error (${e.message}), retry ${attempt}/${retries} in ${waitMs / 1000}s...`);
            await sleep(waitMs);
            continue;
          }
          break;
        }
      }

      if (keyExhausted) break;
    }

    if (!keyExhausted) break;
  }

  throw lastErr;
}

async function verifyQuestions(items) {
  if (!items.length) return items;

  const payload = items.map((x, idx) => ({
    idx,
    question: x.question,
    options: x.options
  }));

  const verifySchema = {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        idx: { type: 'INTEGER' },
        answer: { type: 'INTEGER' },
        explain: { type: 'STRING' }
      },
      required: ['idx', 'answer', 'explain']
    }
  };

  const verifyPrompt = `Independently solve each MCQ below using ONLY the question and options provided.
- Pick the factually correct 0-based option index.
- Do not guess blindly; carefully verify facts, dates, formulas, and Hindi wording.
- Keep explain very short (1 line, in the same language as the question).
Input JSON:
${JSON.stringify(payload)}`;

  try {
    const j = await geminiCall({
      contents: [{ parts: [{ text: verifyPrompt }] }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: verifySchema, temperature: 0 }
    });
    const checked = JSON.parse(
      j.candidates[0].content.parts
        .filter(p => p.text && !p.thought)
        .map(p => p.text)
        .join('')
    );

    let fixedCount = 0;
    for (const c of checked) {
      const target = items[c.idx];
      if (!target) continue;
      if (Number.isInteger(c.answer) && c.answer >= 0 && c.answer < target.options.length) {
        if (c.answer !== target.answer) {
          fixedCount++;
          target.answer = c.answer;
        }
        if (c.explain) target.explain = c.explain;
      }
    }
    console.log(` -> [${elapsedStr()}] Blind fact-check done on ${items.length} Qs (fixed ${fixedCount} answers)`);
  } catch (e) {
    console.warn(` -> [${elapsedStr()}] Blind fact-check skipped (${e.message}), keeping extracted answers.`);
  }
  return items;
}

const norm = t => String(t).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

async function main() {
  console.log(`Loaded ${API_KEYS.length} Gemini API key(s) [Files API + Auto Page-Chunking (${PAGES_PER_CHUNK}p) + EmptyStreak=${MAX_EMPTY_STREAK}].`);
  const token = await getAccessToken();

  const found = await listDrive(token, "trashed=false and appProperties has { key='bastaQuiz' and value='1' }");
  let quizFileId = found[0]?.id || null;
  let data = { v: 1, src: [] };
  if (quizFileId) {
    // file na padhi ja sake to run yahin ruke, warna purane sawal mit sakte hain
    data = await (await driveApi(`${API}/${quizFileId}?alt=media`, token)).json();
  }

  const byId = new Map((data.src || []).map(r => [r.id, r]));
  const byName = new Map((data.src || []).map(r => [r.n, r]));

  const pdfs = await listDrive(token, "trashed=false and appProperties has { key='basta' and value='1' }");
  const totalPdfs = pdfs.length;

  let initialDone = 0;
  let initialPending = 0;
  const qStats = { error_retry: 0, max_skip_resume: 0, empty_streak_audit: 0, low_yield_audit: 0, fresh: 0 };

  for (const f of pdfs) {
    const nm = f.name.replace(/\.pdf$/i, '');
    const qr = byName.get(nm);
    if (isCleanDone(qr)) {
      initialDone++;
    } else {
      initialPending++;
      const reason = getRecheckReason(qr);
      if (reason && qStats[reason] !== undefined) qStats[reason]++;
      else qStats.fresh++;
    }
  }

  console.log(`========================================`);
  console.log(`📊 Total PDFs on Drive : ${totalPdfs}`);
  console.log(`✅ Clean Done          : ${initialDone}`);
  console.log(`⏳ Pending Total       : ${initialPending}`);
  console.log(`   ├─ Fresh / In-prog  : ${qStats.fresh}`);
  console.log(`   ├─ Error Retry      : ${qStats.error_retry}`);
  console.log(`   ├─ Max-Skip Resume  : ${qStats.max_skip_resume}`);
  console.log(`   ├─ Empty-Streak Aud : ${qStats.empty_streak_audit}`);
  console.log(`   └─ Low-Yield (<15Q) : ${qStats.low_yield_audit}`);
  console.log(`========================================`);

  let batchesThisRun = 0;
  let completedThisRun = 0;
  let anyUpdated = false;
  let fastSkipped = 0;

  // fixed chapter + pehle se bane naye naam
  const known = new Set(FIXED);
  for (const r of byId.values()) {
    if (r.board) continue;
    for (const x of r.q || []) if (x.g?.split('|').length === 3) known.add(x.g);
  }

  const S1 = { type: 'STRING' };
  const schema = {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        question: S1,
        options: { type: 'ARRAY', items: S1 },
        answer: { type: 'INTEGER' },
        fromKey: { type: 'BOOLEAN' },
        explain: S1,
        subject: { type: 'STRING', enum: SUB_KEYS },
        topic: S1,
        tag: S1,
        month: S1
      },
      required: ['question', 'options', 'answer', 'fromKey', 'explain', 'subject', 'topic', 'tag', 'month']
    }
  };

  for (let i = 0; i < pdfs.length; i++) {
    const f = pdfs[i];
    const pdfNum = i + 1;

    if (batchesThisRun >= MAX_BATCHES_PER_RUN || isTimeUp()) {
      console.log(`[${elapsedStr()}] Stopping safely (batches: ${batchesThisRun}/${MAX_BATCHES_PER_RUN}, timeUp: ${isTimeUp()})`);
      break;
    }

    const name = f.name.replace(/\.pdf$/i, '');
    const quickRec = byName.get(name);

    // STRICT SKIP: Sirf clean done files skip hongi
    if (isCleanDone(quickRec)) {
      fastSkipped++;
      continue;
    }

    const blob = await (await driveApi(`${API}/${f.id}?alt=media`, token)).arrayBuffer();
    const pdfBuffer = Buffer.from(blob);
    const hash = crypto.createHash('sha256').update(pdfBuffer).digest('hex').slice(0, 32);
    let rec = byId.get(hash);

    if (isCleanDone(rec)) {
      console.log(`[${elapsedStr()}] [PDF ${pdfNum}/${totalPdfs}] [DUPLICATE of "${rec.n}"] Skipping: ${name}`);
      fastSkipped++;
      continue;
    }

    // Sabhi non-clean reasons (error, max_skip, empty_streak, low_yield) ko handle karein
    const recheckReason = getRecheckReason(rec);
    if (recheckReason) {
      if (recheckReason === 'error_retry' || recheckReason === 'max_skip_resume') {
        console.log(`[${elapsedStr()}] [PDF ${pdfNum}/${totalPdfs}] [AUTO-RESUME: ${recheckReason}] ${rec.n} (pageOffset: ${rec.pageOffset || 0}, skip: ${rec.skip || 0}, savedSoFar: ${rec.q.length})`);
        rec.done = false;
        rec.tries = 0;
        if (recheckReason === 'max_skip_resume') rec.recheckDone = true;
        rec.stopReason = recheckReason;
      } else {
        console.log(`[${elapsedStr()}] [PDF ${pdfNum}/${totalPdfs}] [AUTO-AUDIT: ${recheckReason}] ${rec.n} (savedSoFar: ${rec.q.length})`);
        rec.done = false;
        rec.recheckDone = true;
        rec.skip = 0;
        rec.pageOffset = 0;
        rec.tries = 0;
        rec.stopReason = recheckReason;
      }
    }

    let meta = {};
    try { meta = JSON.parse(f.description || '{}'); } catch {}
    if (!rec) {
      rec = {
        id: hash,
        n: name,
        s: meta.s || '',
        ch: meta.ch || name,
        full: meta.s === 'pyq' || QZFULL.test(f.name + ' ' + (meta.ch || '')),
        done: false,
        recheckDone: false,
        stopReason: '',
        skip: 0,
        pageOffset: 0,
        tries: 0,
        q: [],
        u: Date.now()
      };
      byId.set(hash, rec);
      byName.set(name, rec);
    }

    // One-time safety re-check for EDU TERIA pages 1-120 (hatane ki zaroorat nahi)
    if (rec.n === 'EDU TERIA NCERT All OUT Hindi 2026' && !rec.recheckP1Done) {
      console.log(`[${elapsedStr()}] [PDF ${pdfNum}/${totalPdfs}] [ONE-TIME P1 RECHECK] ${rec.n}`);
      rec.pageOffset = 0;
      rec.skip = 0;
      rec.recheckP1Done = true;
    }

    if (typeof rec.pageOffset !== 'number') rec.pageOffset = 0;
    let chunk;
    try {
      chunk = await slicePdfChunk(pdfBuffer, rec.pageOffset, PAGES_PER_CHUNK);
    } catch (e) {
      console.warn(` -> [${elapsedStr()}] pdf-lib failed on "${rec.n}" (${e.message}). Sending full PDF directly without chunking...`);
      chunk = { buffer: pdfBuffer, totalPages: 1, startPage: 0, endPage: 1, isFull: true };
    }

    const have = new Set(rec.q.map(x => norm(x.t + x.o.join(''))));
    let emptyStreak = 0;
    const pdfUriCache = new Map(); // keyIdx -> file_uri

    console.log(`[${elapsedStr()}] [PDF ${pdfNum}/${totalPdfs}] Chunk pages ${chunk.startPage + 1}-${chunk.endPage} / ${chunk.totalPages} : ${rec.n}`);

    while (!rec.done && batchesThisRun < MAX_BATCHES_PER_RUN && !isTimeUp()) {
      console.log(`[${elapsedStr()}] [PDF ${pdfNum}/${totalPdfs}] Scanning: ${rec.n} [pages ${chunk.startPage + 1}-${chunk.endPage}/${chunk.totalPages}] (skip: ${rec.skip}, empty: ${emptyStreak}/${MAX_EMPTY_STREAK}, savedSoFar: ${rec.q.length})`);

      try {
        const prompt = `STRICT RULE: copy only multiple choice questions that are already printed in this PDF, with their printed options. Never write, rephrase, translate or complete a question yourself. Never turn notes, headings or paragraphs into questions. If nothing qualifies, return an empty array. Skip the first ${rec.skip} questions and return the next 60. Keep original language. IMPORTANT FOR HINDI/DEVANAGARI: fix any broken PDF font encoding or doubled matras (e.g., fix "परियौजनाा" to "परियोजना", "हौगाा" to "होगा", "पटनाा" to "पटना") so the Hindi text is clean and properly spelled Unicode Devanagari. options: choices without letters. answer: 0-based index. fromKey: true only if PDF gives answer. explain: one short line. topic: short chapter name. subject: one of [${SUB_KEYS.join(', ')}]. tag: "subject|section|chapter" judged by the meaning of the question; copy an entry of the TAG LIST exactly if one fits, otherwise write a short broad Hindi chapter name (2-4 words) with subject from [${TAG_SUBS.join(', ')}]. month: "YYYY-MM" or "YYYY" only if the question clearly mentions it, else "".\nTAG LIST:\n${[...known].join('\n')}`;

        const j = await geminiCall(
          { generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0 } },
          { pdfContext: { buffer: chunk.buffer, name: `${rec.n}_p${chunk.startPage + 1}-${chunk.endPage}`, prompt, cache: pdfUriCache } }
        );

        const part = JSON.parse(j.candidates[0].content.parts.filter(p => p.text && !p.thought).map(p => p.text).join(''));
        const validRaw = part.filter(x => x.question && Array.isArray(x.options) && x.options.length >= 2 && x.answer >= 0 && x.answer < x.options.length);

        const toVerify = validRaw.filter(x => !x.fromKey);
        if (toVerify.length > 0) {
          await verifyQuestions(toVerify);
        }

        let fresh = 0;
        for (const x of validRaw) {
          const k = norm(x.question + x.options.join(''));
          if (have.has(k)) continue;
          have.add(k);
          fresh++;
          rec.q.push({ v: 1, t: x.question, o: x.options, a: x.answer, k: !!x.fromKey, e: x.explain || '', s: x.subject, c: x.topic || '', ...tagFields(x) });
          const g = rec.q[rec.q.length - 1].g;
          if (g?.split('|').length === 3) known.add(g);
        }

        rec.skip += part.length;
        if (fresh === 0) emptyStreak++;
        else emptyStreak = 0;

        // Current chunk khatam hone ki condition
        if (part.length === 0 || emptyStreak >= MAX_EMPTY_STREAK || rec.skip >= MAX_SKIP_PER_PDF) {
          if (chunk.endPage < chunk.totalPages) {
            rec.pageOffset = chunk.endPage;
            rec.skip = 0;
            rec.tries = 0;
            rec.stopReason = 'chunk_done';
            rec.u = Date.now();
            batchesThisRun++;
            anyUpdated = true;
            quizFileId = await saveQuizToDrive(token, quizFileId, byId);
            console.log(` -> [${elapsedStr()}] Chunk ${chunk.startPage + 1}-${chunk.endPage} finished! Next chunk starts at page ${rec.pageOffset + 1}/${chunk.totalPages} [Saved to Drive]`);
            break;
          } else {
            rec.done = true;
            rec.stopReason =
              part.length === 0 ? 'end_of_pdf'
              : emptyStreak >= MAX_EMPTY_STREAK ? 'empty_streak'
              : 'max_skip';
            completedThisRun++;
          }
        }

        rec.tries = 0;
        rec.u = Date.now();
        batchesThisRun++;
        anyUpdated = true;

        quizFileId = await saveQuizToDrive(token, quizFileId, byId);
        console.log(` -> [${elapsedStr()}] Added ${fresh} Qs (Total: ${rec.q.length}), done=${rec.done}${rec.stopReason ? ` (${rec.stopReason})` : ''} [Saved to Drive]`);
      } catch (e) {
        if (!e.isTemporary) {
          rec.tries = (rec.tries || 0) + 1;
          if (rec.tries >= 3) {
            rec.done = true;
            rec.stopReason = 'error_max_tries';
            completedThisRun++;
          }
        }
        rec.u = Date.now();
        anyUpdated = true;
        quizFileId = await saveQuizToDrive(token, quizFileId, byId);
        console.error(` -> [${elapsedStr()}] Error on ${rec.n}: ${e.message} [Progress saved]`);
        break;
      }
    }
  }

  const finalDone = initialDone + completedThisRun;
  const finalPending = Math.max(0, initialPending - completedThisRun);

  if (anyUpdated) {
    quizFileId = await saveQuizToDrive(token, quizFileId, byId);
  }

  const byReason = { end_of_pdf: 0, empty_streak: 0, max_skip: 0, error_max_tries: 0, unknown: 0 };
  for (const r of byId.values()) {
    if (!r.done) continue;
    const key = byReason[r.stopReason] !== undefined ? r.stopReason : 'unknown';
    byReason[key]++;
  }

  console.log(`========================================`);
  console.log(`🏁 Run Complete in ${elapsedStr()}`);
  console.log(`📦 Batches this run    : ${batchesThisRun}`);
  console.log(`🆕 Completed this run  : ${completedThisRun}`);
  console.log(`✅ Total Done so far   : ${finalDone} / ${totalPdfs}`);
  console.log(`⏳ Remaining Pending   : ${finalPending}`);
  console.log(`⏭️  Fast-skipped        : ${fastSkipped}`);
  console.log(`📌 Done Breakdown      : end=${byReason.end_of_pdf}, empty=${byReason.empty_streak}, maxSkip=${byReason.max_skip}, err=${byReason.error_max_tries}, old=${byReason.unknown}`);
  console.log(`========================================`);
}

main().catch(e => { console.error(e); process.exit(1); });
