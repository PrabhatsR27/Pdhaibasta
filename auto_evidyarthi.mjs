import fs from 'fs';
import * as cheerio from 'cheerio';

const FILE = 'basta-quiz.json';

// Real CBSE Hindi Medium index URLs (Class 7 & 9 focus — Class 6 excluded)
const CLASS_INDEX_PAGES = [
  { url: 'https://www.evidyarthi.in/cbse/class-7-hindi-state-board', cls: '7' },
  { url: 'https://www.evidyarthi.in/cbse/class9/class-9-hindi-state-board', cls: '9' },
  { url: 'https://www.evidyarthi.in/cbse/class-8-hindi-medium', cls: '8' },
  { url: 'https://www.evidyarthi.in/cbse/class-10-hindi-medium', cls: '10' }
];

// Direct MCQ index pages jo hamesha scan honge
const DIRECT_MCQ_INDEXES = [
  {
    url: 'https://www.evidyarthi.in/cbse/class-7-hindi-state-board/science-class-7-hindi/mcq-class-7-vigyan-jigyasa-cbse-board',
    cls: '7'
  },
  {
    url: 'https://www.evidyarthi.in/cbse/class9/class-9-hindi-state-board/science-class-9-hindi/%e0%a4%b5%e0%a4%bf%e0%a4%9c%e0%a5%8d%e0%a4%9e%e0%a4%be%e0%a4%a8-class-9-science-hindi-medium-mcqs',
    cls: '9'
  }
];

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function normText(s) {
  return (s || '')
    .toLowerCase()
    .replace(/^(?:प्र\.?\s*\d+|q\.?\s*\d+|\d+)[\.\)\-:]\s*/i, '')
    .replace(/[^\u0900-\u097Fa-z0-9]/g, '')
    .trim();
}

function detectSubject(url) {
  const u = (url || '').toLowerCase();
  if (/evs|environment|paryavaran/.test(u)) return 'Environment';
  if (/history|itihas/.test(u)) return 'History';
  if (/geography|bhugol/.test(u)) return 'Geography';
  if (/polity|civics|political|rajniti|nagrik/.test(u)) return 'Polity';
  if (/economics|arthshastra/.test(u)) return 'Economics';
  if (/social|sst|samajik/.test(u)) return 'SST';
  if (/science|vigyan|jigyasa/.test(u)) return 'Science';
  if (/math|ganit/.test(u)) return 'Maths';
  return 'General';
}

async function fetchHtml(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'hi-IN,hi;q=0.9,en;q=0.8' }
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

function getLinks(html) {
  const $ = cheerio.load(html);
  const links = new Set();
  $('a[href]').each((_, el) => {
    let href = $(el).attr('href');
    if (!href) return;
    if (href.startsWith('/')) href = 'https://www.evidyarthi.in' + href;
    if (!href.startsWith('https://www.evidyarthi.in')) return;
    href = href.split('#')[0].split('?')[0];
    links.add(href);
  });
  return [...links];
}

// WatuPRO quiz ko auto-submit karke sahi answer indices ka Map nikalta hai
async function submitWatuQuiz(html, refererUrl) {
  const $ = cheerio.load(html);
  const form = $('form.quiz-form, form[id^="quiz-"]').first();
  if (!form.length) return new Map();

  const quizId = form.find('input[name="quiz_id"]').val();
  const startTime = form.find('input[name="start_time"]').val() || '';
  const startTimestamp = form.find('input[name="start_timestamp"]').val() || '';
  const watuQuestions = form.find('input[name="watupro_questions"]').val() || '';
  if (!quizId || !watuQuestions) return new Map();

  const params = new URLSearchParams();
  params.append('action', 'watupro_submit');
  params.append('quiz_id', quizId);
  params.append('start_time', startTime);
  params.append('start_timestamp', startTimestamp);
  params.append('watupro_questions', watuQuestions);
  params.append('no_ajax', '0');
  params.append('question_ids', '');

  form.find('input[name="question_id[]"]').each((_, el) => {
    const qid = $(el).val();
    if (qid) params.append('question_id[]', qid);
  });

  form.find('input[type="radio"]').each((_, el) => {
    const name = $(el).attr('name');
    const val = $(el).val();
    if (name && val && !params.has(name)) {
      params.append(name, val);
    }
  });

  try {
    const res = await fetch('https://www.evidyarthi.in/wp-admin/admin-ajax.php', {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': refererUrl,
        'Origin': 'https://www.evidyarthi.in'
      },
      body: params.toString()
    });
    if (!res.ok) return new Map();
    const resHtml = await res.text();
    const $r = cheerio.load(resHtml);
    const ansMap = new Map();

    $r('.show-question, .watu-question, li, div[class*="question"]').each((_, el) => {
      const block = $r(el);
      const qTxt = block.find('.show-question-content, .question-content').first().text();
      const key = normText(qTxt);
      if (!key) return;

      const correctEl = block.find('.correct-answer, .watupro-correct-answer, li.correct, span.correct').first();
      if (correctEl.length) {
        const ansTxt = normText(correctEl.text());
        if (ansTxt) ansMap.set(key, ansTxt);
      }
    });

    return ansMap;
  } catch {
    return new Map();
  }
}

async function parseMcqs(html, pageUrl) {
  const $ = cheerio.load(html);
  const questions = [];

  // 1) WatuPRO Plugin Parser
  const watuBlocks = $('.watu-question, .watupro-question-area, div[id^="question-"]');
  if (watuBlocks.length > 0) {
    const ansMap = await submitWatuQuiz(html, pageUrl);

    watuBlocks.each((_, el) => {
      const block = $(el);
      const qEl = block.find('.show-question-content, .question-content, .watupro-question-content').first();
      let qText = (qEl.length ? qEl.text() : block.find('p').first().text())
        .replace(/\s+/g, ' ')
        .replace(/^(?:प्र\.?\s*\d+|q\.?\s*\d+|\d+)[\.\)\-:]\s*/i, '')
        .trim();

      const opts = [];
      block.find('.question-choices label, .watupro-answer-option label, .show-question-choices label, ul li label').each((_, lbl) => {
        const t = $(lbl).text().replace(/\s+/g, ' ').trim();
        if (t && !opts.includes(t)) opts.push(t);
      });

      if (opts.length < 4) {
        block.find('input[type="radio"]').each((_, inp) => {
          const id = $(inp).attr('id');
          let txt = '';
          if (id) txt = block.find(`label[for="${id}"]`).text();
          if (!txt) txt = $(inp).parent().text();
          txt = txt.replace(/\s+/g, ' ').trim();
          if (txt && !opts.includes(txt)) opts.push(txt);
        });
      }

      if (qText && qText.length >= 6 && opts.length >= 4) {
        const finalOpts = opts.slice(0, 4);
        const qKey = normText(qText);
        const correctNorm = ansMap.get(qKey);
        let ansIdx = -1;

        if (correctNorm) {
          ansIdx = finalOpts.findIndex(o => {
            const on = normText(o);
            return on === correctNorm || on.includes(correctNorm) || correctNorm.includes(on);
          });
        }

        const hasKey = ansIdx >= 0 && ansIdx < 4;
        questions.push({
          v: 1,
          t: qText,
          o: finalOpts,
          a: hasKey ? ansIdx : 0,
          k: hasKey,
          e: ''
        });
      }
    });
  }

  if (questions.length > 0) return questions;

  // 2) Fallback: Normal <p>/<li> static HTML parser
  const container = $('.entry-content, article, main').first();
  const root = container.length ? container : $('body');
  const lines = [];
  root.find('p, li, h4, h3').each((_, el) => {
    const t = $(el).text().replace(/\s+/g, ' ').trim();
    if (t) lines.push(t);
  });

  let curQ = null;
  let opts = [];

  const pushCurrent = (ansIdx = -1, exp = '') => {
    if (curQ && opts.length >= 4) {
      const valid = ansIdx >= 0 && ansIdx < 4;
      questions.push({
        v: 1,
        t: curQ.replace(/^(?:प्र\.?\s*\d+|q\.?\s*\d+|\d+)[\.\)\-:]\s*/i, '').trim(),
        o: opts.slice(0, 4),
        a: valid ? ansIdx : 0,
        k: valid,
        e: exp
      });
    }
    curQ = null;
    opts = [];
  };

  for (const line of lines) {
    if (/^(?:प्रश्न|प्र\.?|Q\.?)\s*\d+[\.\):]|\d+[\.\)]\s+.{10,}/.test(line) && !/^[(\[]?[a-dक-घअ-घ][)\].]/.test(line)) {
      if (curQ && opts.length >= 4) pushCurrent(-1, '');
      curQ = line;
      opts = [];
      continue;
    }

    const optMatch = line.match(/^(?:[\(\[]?([a-dA-Dकखगघअआइई])[)\].]\s*)(.+)/);
    if (curQ && optMatch && opts.length < 4) {
      opts.push(optMatch[2].trim());
      continue;
    }

    const ansMatch = line.match(/^(?:सही\s*)?(?:उत्तर|Ans(?:wer)?)\s*[:\-–]\s*[\(\[]?([a-dA-Dकखगघ])/i);
    if (curQ && ansMatch && opts.length >= 4) {
      const map = { a: 0, b: 1, c: 2, d: 3, 'क': 0, 'ख': 1, 'ग': 2, 'घ': 3 };
      const idx = map[ansMatch[1].toLowerCase()] ?? -1;
      pushCurrent(idx, '');
      continue;
    }
  }
  if (curQ && opts.length >= 4) pushCurrent(-1, '');

  return questions;
}

async function processMcqIndex(mcqUrl, cls, data, globalSeen, visitedMcqPages) {
  if (visitedMcqPages.has(mcqUrl)) return 0;
  visitedMcqPages.add(mcqUrl);

  let addedTotal = 0;
  try {
    const html = await fetchHtml(mcqUrl);
    const allInner = getLinks(html).filter(l =>
      l !== mcqUrl &&
      (/mcq/i.test(l) || /chapter/i.test(l) || /part-/i.test(l)) &&
      !/english-medium|class-\d+-english|math|ganit|class[-_ ]?6\b/i.test(l)
    );
    const targets = allInner.length > 0 ? allInner : [mcqUrl];
    console.log(`  [INDEX] ${mcqUrl.split('/').pop()} -> found ${allInner.length} chapter links`);

    for (const tUrl of targets) {
      if (visitedMcqPages.has(tUrl) && tUrl !== mcqUrl) continue;
      visitedMcqPages.add(tUrl);

      const tHtml = tUrl === mcqUrl ? html : await fetchHtml(tUrl);
      const parsed = await parseMcqs(tHtml, tUrl);
      let added = 0;
      let withKey = 0;
      let dup = 0;

      if (parsed.length > 0) {
        const subjectTag = detectSubject(tUrl);
        let srcObj = (data.src || []).find(s => s.url === tUrl);
        if (!srcObj) {
          srcObj = {
            board: 'CBSE',
            medium: 'Hindi',
            cls,
            subject: subjectTag,
            chapter: tUrl.split('/').pop() || 'chapter',
            url: tUrl,
            q: []
          };
          data.src.push(srcObj);
        } else {
          srcObj.subject = subjectTag;
        }

        for (const q of parsed) {
          const key = normText(q.t);
          if (!key || globalSeen.has(key)) { dup++; continue; }
          globalSeen.add(key);
          srcObj.q.push(q);
          added++;
          if (q.k) withKey++;
        }
      }

      addedTotal += added;
      if (parsed.length > 0 || added > 0) {
        console.log(`    -> [${detectSubject(tUrl)}] ${tUrl.split('/').pop()}: parsed=${parsed.length}, new=${added}, withKey=${withKey}, dup=${dup}`);
      }
      await sleep(600);
    }
  } catch (e) {
    console.warn(`  -> Failed ${mcqUrl}: ${e.message}`);
  }
  return addedTotal;
}

async function main() {
  const data = fs.existsSync(FILE)
    ? JSON.parse(fs.readFileSync(FILE, 'utf8'))
    : { src: [] };

  // Duplicate check sirf CBSE / NCERT Hindi Medium sawalon ke beech hoga
  const globalSeen = new Set();
  for (const s of data.src || []) {
    const b = (s.board || '').toLowerCase();
    const u = (s.url || '').toLowerCase();
    const isNcert = b.includes('cbse') || b.includes('ncert') || u.includes('cbse');
    if (!isNcert) continue;

    for (const q of s.q || []) {
      const key = normText(q.t);
      if (key) globalSeen.add(key);
    }
  }
  console.log(`Loaded ${globalSeen.size} unique existing NCERT/CBSE questions (UP/Bihar excluded from dup check).`);

  const visitedMcqPages = new Set();
  let totalAdded = 0;

  // 1) Pehle direct Class 7 & Class 9 Science MCQ index pages scan karein
  console.log('\nScanning direct Science MCQ index pages...');
  for (const d of DIRECT_MCQ_INDEXES) {
    totalAdded += await processMcqIndex(d.url, d.cls, data, globalSeen, visitedMcqPages);
  }

  // 2) Phir Class 7, 8, 9, 10 category roots se baaki saare subjects (Maths aur Class 6 chhod kar)
  for (const item of CLASS_INDEX_PAGES) {
    console.log(`\nScanning Class ${item.cls}: ${item.url}`);
    let subjectLinks = [];
    try {
      const classHtml = await fetchHtml(item.url);
      subjectLinks = getLinks(classHtml).filter(l =>
        /hindi/i.test(l) &&
        !/math|maths|ganit|class[-_ ]?6\b/i.test(l) &&
        /evs|environment|paryavaran|science|social|sst|samajik|vigyan|jigyasa|history|itihas|geography|bhugol|polity|civics|political|rajniti|nagrik|economics|arthshastra/i.test(l) &&
        l !== item.url
      );
      console.log(`  Found ${subjectLinks.length} subject pages (Maths excluded)`);
    } catch (e) {
      console.warn(`  Class page failed (${e.message})`);
      continue;
    }

    const mcqLinks = new Set();
    for (const subUrl of subjectLinks) {
      try {
        const subHtml = await fetchHtml(subUrl);
        for (const l of getLinks(subHtml)) {
          if (/mcq/i.test(l) && !/english-medium|math|ganit|class[-_ ]?6\b/i.test(l)) {
            mcqLinks.add(l);
          }
        }
        await sleep(500);
      } catch (e) {
        console.warn(`  Subject failed ${subUrl}: ${e.message}`);
      }
    }

    console.log(`  Found ${mcqLinks.size} MCQ links for Class ${item.cls}`);
    for (const mcqUrl of mcqLinks) {
      totalAdded += await processMcqIndex(mcqUrl, item.cls, data, globalSeen, visitedMcqPages);
    }
  }

  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  console.log(`\nDone! Total brand new CBSE Hindi Medium Qs added: ${totalAdded}`);
}

main().catch(e => { console.error(e); process.exit(1); });
