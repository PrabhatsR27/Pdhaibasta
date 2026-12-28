import fs from 'fs';
import crypto from 'crypto';
import * as cheerio from 'cheerio';

const HOME_URL = 'https://www.evidyarthi.in/';
const OUT_FILE = 'basta-quiz.json';
const norm = t => String(t).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function detectBoard(text, url) {
  const s = (text + ' ' + url).toLowerCase();
  if (/bihar|bseb|बिहार/i.test(s)) return 'Bihar';
  if (/up[-_ ]?board|यूपी|उत्तर प्रदेश/i.test(s)) return 'UP';
  if (/hindi[-_ ]?medium|cbse.*hindi|हिंदी माध्यम/i.test(s)) return 'NCERT';
  return null;
}

function detectSubject(text, url) {
  const s = (text + ' ' + url).toLowerCase();
  if (/vigyan|science|विज्ञान|bhautik|rasayan|jiv/i.test(s) && !/samajik|social|sst/i.test(s)) return 'sci';
  if (/itihas|history|इतिहास|hamara-itihaas/i.test(s)) return 'history';
  if (/bhugol|geography|भूगोल|hamari-duniya/i.test(s)) return 'geo';
  if (/nagrik|polity|civics|rajniti|नागरिक|राजनीति|samajik-evam-rajnitik/i.test(s)) return 'polity';
  return null;
}

function detectClass(text, url) {
  const m = (text + ' ' + url).match(/(?:class|kaksha)[-_ ]*(6|7|8|9|10)\b/i);
  return m ? Number(m[1]) : null;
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
      const full = new URL(href, baseUrl).href;
      if (full.includes('evidyarthi.in')) out.push({ url: full, text });
    } catch {}
  });
  return out;
}

function parseQuestions(html) {
  const $ = cheerio.load(html);
  const questions = [];
  const text = $('article, .entry-content, main').text();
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
  return questions;
}

async function main() {
  let data = { v: 1, src: [] };
  if (fs.existsSync(OUT_FILE)) {
    try { data = JSON.parse(fs.readFileSync(OUT_FILE, 'utf8')); } catch {}
  }
  const byId = new Map((data.src || []).map(r => [r.id, r]));
  const visited = new Set();

  console.log('Reading homepage menu...');
  const homeHtml = await fetchHtml(HOME_URL);
  const homeLinks = extractLinks(homeHtml, HOME_URL);

  // Level 1: Class 6-10 pages for Bihar, UP, NCERT Hindi Medium
  const classPages = [];
  for (const l of homeLinks) {
    const board = detectBoard(l.text, l.url);
    const cls = detectClass(l.text, l.url);
    if (board && cls && !visited.has(l.url)) {
      visited.add(l.url);
      classPages.push({ board, cls, url: l.url, label: l.text });
    }
  }
  console.log(`Found ${classPages.length} Class 6-10 board pages`);

  // Level 2: Har Class page se History, Polity, Geo, Science MCQ index pages dhoondhein
  const subjectIndexes = [];
  for (const cp of classPages) {
    console.log(`Checking [${cp.board} Class ${cp.cls}]: ${cp.url}`);
    try {
      const cHtml = await fetchHtml(cp.url);
      await sleep(250);
      const links = extractLinks(cHtml, cp.url);
      for (const l of links) {
        const subj = detectSubject(l.text, l.url);
        if (subj && /mcq/i.test(l.text + ' ' + l.url) && !visited.has(l.url)) {
          visited.add(l.url);
          subjectIndexes.push({ board: cp.board, cls: cp.cls, subj, url: l.url, label: l.text });
        }
      }
    } catch (e) {
      console.warn(` -> Skipped ${cp.url} (${e.message})`);
    }
  }

  console.log(`\nFound ${subjectIndexes.length} Subject MCQ Index pages!`);

  // Level 3: Har Subject MCQ page se chapters aur questions nikalna
  for (const si of subjectIndexes) {
    console.log(` -> [${si.board} Class ${si.cls} ${si.subj}] ${si.label}`);
    let idxHtml;
    try {
      idxHtml = await fetchHtml(si.url);
      await sleep(250);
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
        if (href && /mcq/i.test(text) && !/MCQ For All Chapters/i.test(text)) {
          try {
            const full = new URL(href, si.url).href;
            if (full !== si.url && !visited.has(full)) {
              visited.add(full);
              chapterLinks.push({ url: full, chapter: currentChapter });
            }
          } catch {}
        }
      }
    });

    for (const ch of chapterLinks) {
      try {
        const qHtml = await fetchHtml(ch.url);
        await sleep(200);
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
          console.log(`    +${added} Qs | ${ch.chapter}`);
        }
      } catch {}
    }
  }

  fs.writeFileSync(OUT_FILE, JSON.stringify({ v: 1, src: [...byId.values()] }, null, 2));
  console.log(`\nComplete! Total sources saved: ${byId.size}`);
}

main();
