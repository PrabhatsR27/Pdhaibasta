import fs from 'fs';
import crypto from 'crypto';
import * as cheerio from 'cheerio';

const HOME_URL = 'https://www.evidyarthi.in/';
const OUT_FILE = 'basta-quiz.json';
const norm = t => String(t).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function detectSubject(text, url) {
  const s = (text + ' ' + url).toLowerCase();
  if (/vigyan|science|विज्ञान|bhautik|rasayan|jiv/i.test(s) && !/samajik|social|sst|सामाजिक/i.test(s)) return 'sci';
  if (/itihas|history|इतिहास|hamara-itihaas/i.test(s)) return 'history';
  if (/bhugol|geography|भूगोल|hamari-duniya/i.test(s)) return 'geo';
  if (/nagrik|polity|civics|rajniti|नागरिक|राजनीति|samajik-evam-rajnitik/i.test(s)) return 'polity';
  if (/samajik|social|sst|सामाजिक/i.test(s)) return 'sst';
  return null;
}

function detectClass(text, url) {
  const m = (text + ' ' + url).match(/(?:class|kaksha)[-_ ]*(6|7|8|9|10)\b/i);
  return m ? Number(m[1]) : null;
}

function isJunkLink(text, url) {
  const s = (text + ' ' + url).toLowerCase();
  if (s.includes('#')) return true;
  if (/(notes|book|solution|pdf[-_ ]?download|syllabus|sample[-_ ]?paper|question[-_ ]?paper|grammar|vyakaran|video)/i.test(s)) return true;
  return false;
}

async function fetchHtml(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

function extractLinks(html, baseUrl) {
  const $ = cheerio.load(html);
  const out = [];
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
    try {
      const full = new URL(href, baseUrl).href.split('#')[0];
      if (full.includes('evidyarthi.in')) out.push({ url: full, text });
    } catch {}
  });
  return out;
}

function parseQuestions(html) {
  const $ = cheerio.load(html);
  const questions = [];

  $('.hdq_question, .wpProQuiz_listItem, .quiz-question, .mcq-question').each((_, el) => {
    const qText = $(el).find('.hdq_question_heading, .wpProQuiz_question_text, h3, h4, p').first().text().replace(/^\d+[\.\)]\s*/, '').trim();
    const opts = [];
    let ans = 0;
    let fromKey = false;

    $(el).find('label, .hdq_label_answer, .wpProQuiz_questionListItem').each((idx, optEl) => {
      const txt = $(optEl).text().replace(/\s+/g, ' ').trim();
      if (txt) {
        opts.push(txt);
        if ($(optEl).find('input[value="1"], input[data-correct="true"], input[checked]').length > 0 || $(optEl).hasClass('correct')) {
          ans = opts.length - 1;
          fromKey = true;
        }
      }
    });

    if (qText && opts.length >= 2) {
      questions.push({ v: 1, t: qText, o: opts, a: ans, k: fromKey, e: '' });
    }
  });

  if (questions.length === 0) {
    const raw = $('article, .entry-content, main').html() || '';
    const text = cheerio.load(raw.replace(/<(br|\/p|\/div|\/li|\/h[1-6])[^>]*>/gi, '\n')).text();
    const chunks = text.split(/Question\s+\d+\s+of\s+\d+/i);

    for (const chunk of chunks) {
      const lines = chunk.split('\n').map(l => l.trim()).filter(Boolean);
      const qIdx = lines.findIndex(l => /^\d+[\.\)]\s+/.test(l));
      if (qIdx === -1) continue;

      const qText = lines[qIdx].replace(/^\d+[\.\)]\s+/, '').trim();
      const opts = lines.slice(qIdx + 1, qIdx + 5).filter(l => l && !/^Advertisement$/i.test(l));

      if (qText && opts.length >= 2) {
        questions.push({ v: 1, t: qText, o: opts, a: 0, k: false, e: '' });
      }
    }
  }

  return questions;
}

async function main() {
  let data = { v: 1, src: [] };
  if (fs.existsSync(OUT_FILE)) {
    try { data = JSON.parse(fs.readFileSync(OUT_FILE, 'utf8')); } catch {}
  }
  const byId = new Map((data.src || []).map(r => [r.id, r]));
  const visited = new Set();

  console.log('Reading homepage board cards...');
  const homeHtml = await fetchHtml(HOME_URL);

  // Level 1: Homepage se Bihar, NCERT (CBSE Hindi), UP ke Class 6-10 pages
  const classPages = [];
  const $home = cheerio.load(homeHtml);
  $home('section, div').each((_, box) => {
    const heading = $home(box).find('h1, h2, h3, h4').first().text().trim();
    let board = null;
    if (/बिहार बोर्ड|bseb/i.test(heading)) board = 'Bihar';
    else if (/cbse board.*हिंदी|cbse.*hindi medium/i.test(heading)) board = 'NCERT';
    else if (/उत्तर प्रदेश बोर्ड|up board/i.test(heading)) board = 'UP';
    if (!board) return;

    $home(box).find('a[href]').each((_, a) => {
      const text = $home(a).text().replace(/\s+/g, ' ').trim();
      const href = $home(a).attr('href');
      if (!href || isJunkLink(text, href)) return;
      const cls = detectClass(text, href);
      if (cls && cls >= 6 && cls <= 10) {
        try {
          const full = new URL(href, HOME_URL).href.split('#')[0];
          if (full.includes('evidyarthi.in') && !visited.has(full)) {
            visited.add(full);
            classPages.push({ board, cls, url: full, label: text });
          }
        } catch {}
      }
    });
  });

  console.log(`Found ${classPages.length} Class 6-10 board pages`);

  // Level 2A: Class page se pehle Subject buttons (Vigyan, Bhugol, itihas, Nagrik Shastra)
  const subjectIndexes = [];
  const subjectPages = [];
  for (const cp of classPages) {
    console.log(`Checking [${cp.board} Class ${cp.cls}]: ${cp.url}`);
    try {
      const cHtml = await fetchHtml(cp.url);
      await sleep(150);
      const links = extractLinks(cHtml, cp.url);
      for (const l of links) {
        if (isJunkLink(l.text, l.url)) continue;
        const subj = detectSubject(l.text, l.url);
        if (!subj || visited.has(l.url)) continue;
        visited.add(l.url);
        if (/mcq/i.test(l.text + ' ' + l.url)) {
          subjectIndexes.push({ board: cp.board, cls: cp.cls, subj, url: l.url, label: l.text });
        } else {
          subjectPages.push({ board: cp.board, cls: cp.cls, subj, url: l.url, label: l.text });
        }
      }
    } catch (e) {
      console.warn(` -> Skipped ${cp.url} (${e.message})`);
    }
  }

  console.log(`Found ${subjectPages.length} Subject pages to check for MCQ buttons...`);

  // Level 2B: Har Subject page ke andar se "MCQ Bhugol Class 6..." button dhoondhein
  for (const sp of subjectPages) {
    try {
      const sHtml = await fetchHtml(sp.url);
      await sleep(150);
      const links = extractLinks(sHtml, sp.url);
      for (const l of links) {
        if (l.url.includes('#')) continue;
        if (/mcq/i.test(l.text) && !visited.has(l.url)) {
          visited.add(l.url);
          subjectIndexes.push({ board: sp.board, cls: sp.cls, subj: sp.subj, url: l.url, label: l.text });
        }
      }
    } catch {}
  }

  console.log(`\nFound ${subjectIndexes.length} Subject MCQ Index pages!`);

  // Level 3: Har Subject MCQ index page se chapters aur questions nikalna
  for (const si of subjectIndexes) {
    console.log(`\n-> [${si.board} Class ${si.cls} ${si.subj}] ${si.label}`);
    let idxHtml;
    try {
      idxHtml = await fetchHtml(si.url);
      await sleep(150);
    } catch { continue; }

    const $ = cheerio.load(idxHtml);
    let currentChapter = 'General';
    const chapterLinks = [];

    $('article, .entry-content, main').find('h2, h3, h4, p, a').each((_, el) => {
      const tag = el.tagName.toLowerCase();
      const text = $(el).text().replace(/\s+/g, ' ').trim();
      if (/^(अध्याय|पाठ|Chapter)\s*\d+/i.test(text) && tag !== 'a') {
        currentChapter = text;
      } else if (tag === 'a') {
        const href = $(el).attr('href');
        if (href && /mcq/i.test(text + ' ' + href) && !/MCQ For All Chapters/i.test(text)) {
          try {
            const full = new URL(href, si.url).href;
            if (full.includes('#')) return;
            if (full !== si.url && full.includes('evidyarthi.in') && !visited.has(full)) {
              visited.add(full);
              chapterLinks.push({ url: full, chapter: currentChapter });
            }
          } catch {}
        }
      }
    });

    console.log(`   Found ${chapterLinks.length} chapter MCQ links`);

    for (const ch of chapterLinks) {
      try {
        const qHtml = await fetchHtml(ch.url);
        await sleep(150);
        const qs = parseQuestions(qHtml);
        if (!qs.length) continue;

        const chKey = `${si.board}_${si.cls}_${si.subj}_${ch.chapter}`;
        const id = crypto.createHash('sha256').update(chKey).digest('hex').slice(0, 32);
        const rec = byId.get(id) || {
          id,
          n: `${si.board} Class ${si.cls} ${si.subj} - ${ch.chapter}`,
          board: si.board,
          med: 'hi',
          cls: si.cls,
          s: si.subj,
          ch: ch.chapter,
          full: false,
          done: true,
          skip: 0,
          tries: 0,
          q: [],
          u: Date.now()
        };

        const have = new Set(rec.q.map(x => norm(x.t + x.o.join(''))));
        let added = 0;
        for (const x of qs) {
          const k = norm(x.t + x.o.join(''));
          if (have.has(k)) continue;
          have.add(k);
          rec.q.push({ ...x, s: si.subj, c: ch.chapter });
          added++;
        }
        if (added > 0) {
          rec.u = Date.now();
          byId.set(id, rec);
          console.log(`   +${added} Qs | ${ch.chapter}`);
        }
      } catch {}
    }
  }

  fs.writeFileSync(OUT_FILE, JSON.stringify({ v: 1, src: [...byId.values()] }, null, 2));
  console.log(`\nComplete! Total sources saved: ${byId.size}`);
}

main();
