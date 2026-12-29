import fs from 'fs';
import * as cheerio from 'cheerio';

const FILE = 'basta-quiz.json';

// Real CBSE Hindi Medium index URLs (Class 6 to 10)
const CLASS_INDEX_PAGES = [
  { url: 'https://www.evidyarthi.in/cbse/class-6-hindi-medium', cls: '6' },
  { url: 'https://www.evidyarthi.in/cbse/class-7-hindi-medium', cls: '7' },
  { url: 'https://www.evidyarthi.in/cbse/class-8-hindi-medium', cls: '8' },
  { url: 'https://www.evidyarthi.in/cbse/class-9-hindi-medium', cls: '9' },
  { url: 'https://www.evidyarthi.in/cbse/class-10-hindi-medium', cls: '10' }
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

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

  const globalSeen = new Set();
  for (const s of data.src || []) {
    for (const q of s.q || []) {
      const key = normText(q.t);
      if (key) globalSeen.add(key);
    }
  }
  console.log(`Loaded ${globalSeen.size} unique existing questions (duplicates skipped).`);

  const visitedMcqPages = new Set();
  let totalAdded = 0;

  for (const item of CLASS_INDEX_PAGES) {
    console.log(`\nScanning Class ${item.cls}: ${item.url}`);
    let subjectLinks = [];
    try {
      const classHtml = await fetchHtml(item.url);
      subjectLinks = getLinks(classHtml).filter(l =>
        /hindi/i.test(l) && /science|social|maths|math|sst|vigyan|ganit/i.test(l) && l !== item.url
      );
      console.log(`  Found ${subjectLinks.length} subject pages`);
    } catch (e) {
      console.warn(`  Class page failed (${e.message})`);
      continue;
    }

    // Subject pages se MCQ index / chapter links nikalna
    const mcqLinks = new Set();
    for (const subUrl of subjectLinks) {
      try {
        const subHtml = await fetchHtml(subUrl);
        for (const l of getLinks(subHtml)) {
          if (/mcq/i.test(l) && /hindi/i.test(l)) {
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
      if (visitedMcqPages.has(mcqUrl)) continue;
      visitedMcqPages.add(mcqUrl);

      try {
        const html = await fetchHtml(mcqUrl);
        // Agar ye MCQ index page hai to iske andar ke chapter links bhi check karein
        const innerLinks = getLinks(html).filter(l => /mcq-chapter/i.test(l));
        const targets = innerLinks.length > 0 ? innerLinks : [mcqUrl];

        for (const tUrl of targets) {
          if (visitedMcqPages.has(tUrl) && tUrl !== mcqUrl) continue;
          visitedMcqPages.add(tUrl);

          const tHtml = tUrl === mcqUrl ? html : await fetchHtml(tUrl);
          const parsed = parseMcqs(tHtml);
          if (parsed.length === 0) continue;

          let srcObj = (data.src || []).find(s => s.url === tUrl);
          if (!srcObj) {
            srcObj = {
              board: 'CBSE',
              medium: 'Hindi',
              cls: item.cls,
              subject: tUrl.includes('science') && !tUrl.includes('social') ? 'Science' :
                       tUrl.includes('social') || tUrl.includes('sst') ? 'SST' :
                       tUrl.includes('math') ? 'Maths' : 'General',
              chapter: tUrl.split('/').pop() || 'chapter',
              url: tUrl,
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
            console.log(`  -> Added ${added} NEW Qs from ${tUrl.split('/').pop()}`);
          }
          await sleep(800);
        }
      } catch (e) {
        console.warn(`  -> Failed ${mcqUrl}: ${e.message}`);
      }
    }
  }

  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  console.log(`\nDone! Total brand new CBSE Hindi Medium Qs added: ${totalAdded}`);
}

main().catch(e => { console.error(e); process.exit(1); });
