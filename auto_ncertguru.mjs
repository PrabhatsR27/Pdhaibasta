import fs from 'fs';
import * as cheerio from 'cheerio';

const FILE = 'basta-quiz.json';
const ROOT_INDEX = 'https://www.ncertbooks.guru/mcq-questions/';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function normText(s) {
  return (s || '')
    .toLowerCase()
    .replace(/^(?:question|q\.?|प्र\.?)\s*\d+[\.\)\-:]\s*/i, '')
    .replace(/[^a-z0-9\u0900-\u097F]/g, '')
    .trim();
}

function detectClass(url) {
  const m = (url || '').match(/class[-_ ]?(6|7|8|9|10)\b/i);
  return m ? m[1] : null;
}

function detectSubject(url, title = '') {
  const s = `${url} ${title}`.toLowerCase();
  if (/math|ganit|english|hindi|sanskrit/.test(s)) return null; // Skip
  if (/history|our-pasts|india-and-the-contemporary/.test(s)) return 'History';
  if (/geography|resources|contemporary-india|the-earth/.test(s)) return 'Geography';
  if (/civics|polity|political|democratic-politics|social-and-political/.test(s)) return 'Polity';
  if (/economics|understanding-economic/.test(s)) return 'Economics';
  if (/social-science|sst/.test(s)) return 'SST';
  if (/science|physics|chemistry|biology|curiosity/.test(s)) return 'Science';
  return null;
}

async function fetchHtml(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

function getLinks(html, base = 'https://www.ncertbooks.guru') {
  const $ = cheerio.load(html);
  const out = new Set();
  $('a[href]').each((_, el) => {
    let href = $(el).attr('href') || '';
    if (href.startsWith('/')) href = base + href;
    if (!href.startsWith(base)) return;

    // Hash aur query params hatayein
    href = href.split('#')[0].split('?')[0];

    // /amp/ skip karne ke bajay strip karke clean desktop URL banayein
    href = href.replace(/\/amp\/?$/i, '/');

    if (/mcq/i.test(href)) out.add(href);
  });
  return [...out];
}

// Universal Line-Splitting MCQ Parser (<p>, <li>, <br>, aur inline options sab handle karta hai)
function parseGuruMcqs(html) {
  const $ = cheerio.load(html);
  const title = $('h1').first().text().replace(/\s+/g, ' ').trim();
  const root = $('.entry-content, article, main').first();
  const container = root.length ? root : $('body');

  // Script/style hatayein taaki garbage text na aaye
  container.find('script, style, nav, .sharedaddy, .jp-relatedposts').remove();

  // <br> aur block closing tags ko newline (\n) mein convert karein
  const rawHtml = container.html() || '';
  const textWithLines = cheerio.load(
    rawHtml
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6]|details|summary)>/gi, '\n')
  ).root().text();

  const lines = textWithLines
    .split('\n')
    .map(l => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const questions = [];
  let curQ = null;
  let opts = [];

  const pushCurrent = (ansIdx = -1) => {
    if (curQ && opts.length >= 4) {
      const valid = ansIdx >= 0 && ansIdx < 4;
      questions.push({
        v: 1,
        t: curQ.replace(/^(?:Question|Q\.?)\s*\d+[\.\)\-:]\s*|^\d+[\.\)]\s+/i, '').trim(),
        o: opts.slice(0, 4),
        a: valid ? ansIdx : 0,
        k: valid,
        e: ''
      });
    }
    curQ = null;
    opts = [];
  };

  for (const line of lines) {
    const isAnswer = /^(?:Show\s*|Correct\s*|View\s*)?(?:Answer|Ans)\s*[:\-–]/i.test(line);
    const isOption = /^[\(\[]?[a-dA-D][)\].]\s*/.test(line);
    const isQuestion = /^(?:Question|Q\.?)\s*\d+[\.\):]|\d+[\.\)]\s+.{8,}/i.test(line);

    if (isQuestion && !isOption && !isAnswer) {
      if (curQ && opts.length >= 4) pushCurrent(-1);
      curQ = line;
      opts = [];
      continue;
    }

    // Ek hi line mein saare options? e.g. "(a) ... (b) ... (c) ... (d) ..."
    if (curQ && !isAnswer && /\(a\).*\(b\).*\(c\).*\(d\)/i.test(line)) {
      const parts = line
        .split(/(?=\([a-dA-D]\))/i)
        .map(p => p.replace(/^\([a-dA-D]\)\s*/i, '').trim())
        .filter(Boolean);
      if (parts.length >= 4) {
        opts = parts.slice(0, 4);
        continue;
      }
    }

    // Normal single option line: (a) ..., a) ..., A. ...
    const optMatch = line.match(/^[\(\[]?([a-dA-D])[)\].]\s*(.+)/);
    if (curQ && optMatch && opts.length < 4 && !isAnswer) {
      opts.push(optMatch[2].trim());
      continue;
    }

    // Answer line: "Answer: (b)", "Ans: b", "Correct Answer: (c)"
    const ansMatch = line.match(/^(?:Show\s*|Correct\s*|View\s*)?(?:Answer|Ans)\s*[:\-–]\s*[\(\[]?([a-dA-D])/i);
    if (curQ && ansMatch && opts.length >= 4) {
      const map = { a: 0, b: 1, c: 2, d: 3 };
      pushCurrent(map[ansMatch[1].toLowerCase()] ?? -1);
      continue;
    }
  }
  if (curQ && opts.length >= 4) pushCurrent(-1);

  // Agar phir bhi 0 aaye to pehli sample lines debug ke liye wapas bhejein
  const sample = questions.length ? '' : lines.slice(0, 8).join(' | ').slice(0, 220);
  return { title, questions, sample };
}

async function main() {
  const data = fs.existsSync(FILE)
    ? JSON.parse(fs.readFileSync(FILE, 'utf8'))
    : { src: [] };

  const globalSeen = new Set();
  for (const s of data.src || []) {
    for (const q of s.q || []) {
      const k = normText(q.t);
      if (k) globalSeen.add(k);
    }
  }
  console.log(`Loaded ${globalSeen.size} existing questions for dedup.`);

  const rootHtml = await fetchHtml(ROOT_INDEX);
  const subjectIndexes = getLinks(rootHtml).filter(u => {
    const cls = detectClass(u);
    const subj = detectSubject(u);
    return cls && subj;
  });
  console.log(`Found ${subjectIndexes.length} cleaned Class 6-10 Science/SST index links.`);

  const visited = new Set();
  let totalAdded = 0;
  let zeroParsedCount = 0;

  for (const idxUrl of subjectIndexes) {
    try {
      const idxHtml = await fetchHtml(idxUrl);
      const chapterLinks = getLinks(idxHtml).filter(u =>
        u !== idxUrl && detectClass(u) && detectSubject(u)
      );
      const targets = chapterLinks.length ? chapterLinks : [idxUrl];
      const slug = idxUrl.split('/').filter(Boolean).pop();
      console.log(`\n[INDEX] ${slug} -> ${targets.length} pages`);

      for (const chUrl of targets) {
        if (visited.has(chUrl)) continue;
        visited.add(chUrl);

        try {
          const chHtml = chUrl === idxUrl ? idxHtml : await fetchHtml(chUrl);
          const { title, questions, sample } = parseGuruMcqs(chHtml);
          if (!questions.length) {
            zeroParsedCount++;
            console.log(`  -> [0 parsed] ${chUrl} | sample: ${sample}`);
            continue;
          }

          const cls = detectClass(chUrl) || detectClass(idxUrl);
          const subj = detectSubject(chUrl, title) || detectSubject(idxUrl);
          const chapterName = title || chUrl.split('/').filter(Boolean).pop();

          let srcObj = (data.src || []).find(s => s.url === chUrl);
          if (!srcObj) {
            srcObj = {
              board: 'NCERT',
              medium: 'English',
              cls,
              subject: subj,
              chapter: chapterName,
              url: chUrl,
              q: []
            };
            data.src.push(srcObj);
          }

          let added = 0, withKey = 0, dup = 0;
          for (const q of questions) {
            const key = normText(q.t);
            if (!key || globalSeen.has(key)) { dup++; continue; }
            globalSeen.add(key);
            srcObj.q.push(q);
            added++;
            if (q.k) withKey++;
          }

          totalAdded += added;
          console.log(`  -> [Class ${cls} ${subj}] ${chapterName}: parsed=${questions.length}, new=${added}, withKey=${withKey}, dup=${dup}`);
          await sleep(400);
        } catch (e) {
          console.warn(`  -> Failed ${chUrl}: ${e.message}`);
        }
      }
    } catch (e) {
      console.warn(`Index failed ${idxUrl}: ${e.message}`);
    }
  }

  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  console.log(`\nDone! Total brand new NCERTBooks.guru Qs added: ${totalAdded} (0-parsed pages: ${zeroParsedCount})`);
}

main().catch(e => { console.error(e); process.exit(1); });
