import fs from 'fs';
import * as cheerio from 'cheerio';

const FILE = 'basta-quiz.json';

// UP, Bihar aur CBSE Hindi Medium (Class 6-10) ke starting pages
const SEED_PAGES = [
  // CBSE Hindi Medium (New)
  { url: 'https://www.evidyarthi.in/socialscienceclass6hindi/mcq-chapter-1class-6-samajik-vigyan-sst-i', board: 'CBSE', cls: '6', subject: 'SST' },
  { url: 'https://www.evidyarthi.in/scienceclass6hindi/', board: 'CBSE', cls: '6', subject: 'Science' },
  { url: 'https://www.evidyarthi.in/mathsclass6hindi/', board: 'CBSE', cls: '6', subject: 'Maths' },
  { url: 'https://www.evidyarthi.in/socialscienceclass7hindi/', board: 'CBSE', cls: '7', subject: 'SST' },
  { url: 'https://www.evidyarthi.in/scienceclass7hindi/', board: 'CBSE', cls: '7', subject: 'Science' },
  { url: 'https://www.evidyarthi.in/mathsclass7hindi/', board: 'CBSE', cls: '7', subject: 'Maths' },
  { url: 'https://www.evidyarthi.in/socialscienceclass8hindi/', board: 'CBSE', cls: '8', subject: 'SST' },
  { url: 'https://www.evidyarthi.in/scienceclass8hindi/', board: 'CBSE', cls: '8', subject: 'Science' },
  { url: 'https://www.evidyarthi.in/mathsclass8hindi/', board: 'CBSE', cls: '8', subject: 'Maths' },
  { url: 'https://www.evidyarthi.in/socialscienceclass9hindi/', board: 'CBSE', cls: '9', subject: 'SST' },
  { url: 'https://www.evidyarthi.in/scienceclass9hindi/', board: 'CBSE', cls: '9', subject: 'Science' },
  { url: 'https://www.evidyarthi.in/mathsclass9hindi/', board: 'CBSE', cls: '9', subject: 'Maths' },
  { url: 'https://www.evidyarthi.in/socialscienceclass10hindi/', board: 'CBSE', cls: '10', subject: 'SST' },
  { url: 'https://www.evidyarthi.in/scienceclass10hindi/', board: 'CBSE', cls: '10', subject: 'Science' },
  { url: 'https://www.evidyarthi.in/mathsclass10hindi/', board: 'CBSE', cls: '10', subject: 'Maths' }
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Sawal ko normalize karke duplicate pakadne ke liye
function normText(s) {
  return (s || '')
    .toLowerCase()
    .replace(/^(?:प्र\.?\s*\d+|q\.?\s*\d+|\d+)[\.\)\-:]\s*/i, '')
    .replace(/[^\u0900-\u097Fa-z0-9]/g, '')
    .trim();
}

async function fetchHtml(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept-Language': 'hi-IN,hi;q=0.9,en;q=0.8'
    }
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

function discoverMcqLinks(html, baseUrl) {
  const $ = cheerio.load(html);
  const links = new Set();

  if (/mcq/i.test(baseUrl)) links.add(baseUrl);

  $('a[href]').each((_, el) => {
    let href = $(el).attr('href');
    if (!href) return;
    if (href.startsWith('/')) href = 'https://www.evidyarthi.in' + href;
    if (!href.startsWith('https://www.evidyarthi.in')) return;
    href = href.split('#')[0].split('?')[0];

    if (/mcq/i.test(href) && (/hindi/i.test(href) || /samajik|vigyan|ganit/i.test(href))) {
      links.add(href);
    }
  });

  return [...links];
}

function parseMcqs(html) {
  const $ = cheerio.load(html);
  const questions = [];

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

async function main() {
  const data = fs.existsSync(FILE)
    ? JSON.parse(fs.readFileSync(FILE, 'utf8'))
    : { src: [] };

  // Global duplicate set: purane SAARE sawal load honge taaki kuch repeat na ho
  const globalSeen = new Set();
  for (const s of data.src || []) {
    for (const q of s.q || []) {
      const key = normText(q.t);
      if (key) globalSeen.add(key);
    }
  }
  console.log(`Loaded ${globalSeen.size} existing questions (skipping duplicates).`);

  const visitedUrls = new Set();
  let totalAdded = 0;

  for (const seed of SEED_PAGES) {
    console.log(`\nChecking: ${seed.board} Class ${seed.cls} ${seed.subject} -> ${seed.url}`);
    let chapterLinks = [];
    try {
      const seedHtml = await fetchHtml(seed.url);
      chapterLinks = discoverMcqLinks(seedHtml, seed.url);
      console.log(`  Found ${chapterLinks.length} MCQ links`);
    } catch (e) {
      console.warn(`  Seed failed (${e.message}), skipping...`);
      continue;
    }

    for (const url of chapterLinks) {
      if (visitedUrls.has(url)) continue;
      visitedUrls.add(url);

      try {
        const html = await fetchHtml(url);
        const parsed = parseMcqs(html);
        if (parsed.length === 0) continue;

        let srcObj = (data.src || []).find(s => s.url === url);
        if (!srcObj) {
          srcObj = {
            board: seed.board,
            medium: 'Hindi',
            cls: seed.cls,
            subject: seed.subject,
            chapter: url.split('/').pop() || seed.subject,
            url,
            q: []
          };
          data.src.push(srcObj);
        }

        let added = 0;
        for (const q of parsed) {
          const key = normText(q.t);
          if (!key || globalSeen.has(key)) continue;
          globalSeen.add(key);
          srcObj.q.push(q);
          added++;
        }

        totalAdded += added;
        if (added > 0) {
          console.log(`  -> Added ${added} NEW Qs from ${url.split('/').pop()}`);
        }
        await sleep(1000);
      } catch (e) {
        console.warn(`  -> Failed ${url}: ${e.message}`);
      }
    }
  }

  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  console.log(`\nDone! Total brand new questions added: ${totalAdded}`);
}

main().catch(e => { console.error(e); process.exit(1); });
