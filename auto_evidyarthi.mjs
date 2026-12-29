import crypto from 'crypto';

const {
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  GOOGLE_REFRESH_TOKEN
} = process.env;

const API = 'https://www.googleapis.com/drive/v3/files';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. Parent category pages jahan se baaki saare Hindi Medium subjects auto-discover honge
const CATEGORY_ROOTS = [
  'https://www.evidyarthi.in/cbse/class-7-hindi-state-board',
  'https://www.evidyarthi.in/cbse/class9/class-9-hindi-state-board'
];

// 2. Direct seed URLs
const SEED_URLS = [
  {
    name: 'Class 7 Science (Vigyan Jigyasa) Hindi',
    subject: 'sci',
    url: 'https://www.evidyarthi.in/cbse/class-7-hindi-state-board/science-class-7-hindi/mcq-class-7-vigyan-jigyasa-cbse-board'
  },
  {
    name: 'Class 9 Science (Hindi Medium)',
    subject: 'sci',
    url: 'https://www.evidyarthi.in/cbse/class9/class-9-hindi-state-board/science-class-9-hindi/%e0%a4%b5%e0%a4%bf%e0%a4%9c%e0%a5%8d%e0%a4%9e%e0%a4%be%e0%a4%a8-class-9-science-hindi-medium-mcqs'
  }
];

function detectSubject(url = '', title = '') {
  const s = (url + ' ' + title).toLowerCase();
  // Class 6 aur Maths ko skip karein
  if (/class[-_ ]?6\b/.test(s)) return null;
  if (/math|ganit/.test(s)) return null;

  if (/science|vigyan|jigyasa/.test(s)) return 'sci';
  if (/history|itihas|hamare[-_ ]?ateet/.test(s)) return 'history';
  if (/geography|bhugol|hamara[-_ ]?paryavaran/.test(s)) return 'geo';
  if (/polity|civics|nagrik|samajik[-_ ]?rajneetik|loktantrik/.test(s)) return 'polity';
  if (/economic|arthshastra/.test(s)) return 'eco';
  if (/environment|paryavaran/.test(s)) return 'env';
  if (/social|sst|samajik/.test(s)) return 'sst';
  return null;
}

const decodeHtml = (str = '') =>
  str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&#39;/gi, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const norm = (t) => String(t).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

async function fetchHtml(url) {
  const r = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    }
  });
  if (!r.ok) throw new Error(`HTTP ${r.status} on ${url}`);
  return r.text();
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
    const url = `${API}?pageSize=1000&fields=nextPageToken,files(id,name)&q=${encodeURIComponent(q)}${page ? '&pageToken=' + page : ''}`;
    const j = await (await driveApi(url, token)).json();
    out.push(...(j.files || []));
    page = j.nextPageToken || '';
  } while (page);
  return out;
}

async function saveQuizToDrive(token, quizFileId, byId) {
  const body = JSON.stringify({ v: 1, src: [...byId.values()] });
  if (!quizFileId) {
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
    body
  });
  return quizFileId;
}

// Category / Index pages se saare chapter MCQ links collect karta hai
async function discoverLinks(rootUrl, forcedSubject = null) {
  const html = await fetchHtml(rootUrl);
  const regex = /href="(https:\/\/www\.evidyarthi\.in\/[^"]+)"/gi;
  const links = new Map();
  let m;
  while ((m = regex.exec(html)) !== null) {
    const u = m[1].split('#')[0];
    if (!/mcq|quiz|chapter/i.test(u)) continue;
    const subj = forcedSubject || detectSubject(u);
    if (!subj) continue;
    links.set(u, subj);
  }
  return links;
}

// WatuPRO quiz page ko auto-submit karke withKey (k: true) questions extract karta hai
async function scrapeWatuProQuiz(pageUrl, subject) {
  const html = await fetchHtml(pageUrl);
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const pageTitle = decodeHtml(titleMatch ? titleMatch[1] : pageUrl.split('/').pop()).replace(/\s*[-|].*$/, '');

  // WatuPRO form quiz_id aur question_ids nikalna
  const quizIdMatch = html.match(/name="quiz_id"\s+value="(\d+)"/i) || html.match(/watupro-quiz-(\d+)/i);
  if (!quizIdMatch) return { pageTitle, questions: [] };
  const quizId = quizIdMatch[1];

  const qIds = [...new Set([...html.matchAll(/name="question_id\[\]"\s+value="(\d+)"/gi)].map(m => m[1]))];
  if (!qIds.length) return { pageTitle, questions: [] };

  const form = new URLSearchParams();
  form.append('action', 'watupro_submit');
  form.append('quiz_id', quizId);
  form.append('watupro_questions', qIds.join(','));
  for (const qid of qIds) {
    form.append('question_id[]', qid);
    // Har question ke liye pehla option submit karke correct answer key reveal karwayein
    const optMatch = html.match(new RegExp(`name="answer-${qid}\\[\\]"\\s+value="(\\d+)"`, 'i'));
    if (optMatch) form.append(`answer-${qid}[]`, optMatch[1]);
  }

  const res = await fetch('https://www.evidyarthi.in/wp-admin/admin-ajax.php', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'Mozilla/5.0',
      'Referer': pageUrl
    },
    body: form
  });
  if (!res.ok) return { pageTitle, questions: [] };
  const resultHtml = await res.text();

  // Graded HTML blocks se sawal, options aur correct answer nikalna
  const questions = [];
  const blocks = resultHtml.split(/class="[^"]*show-question[^"]*"/i).slice(1);
  for (const b of blocks) {
    const qMatch = b.match(/class="[^"]*show-question-content[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    if (!qMatch) continue;
    const qText = decodeHtml(qMatch[1]);
    if (!qText) continue;

    const options = [];
    let answer = -1;
    const liMatches = [...b.matchAll(/<li[^>]*class="([^"]*)"[^>]*>([\s\S]*?)<\/li>/gi)];
    for (let i = 0; i < liMatches.length; i++) {
      const cls = liMatches[i][1];
      const txt = decodeHtml(liMatches[i][2]);
      if (!txt) continue;
      if (/correct-answer/i.test(cls)) answer = options.length;
      options.push(txt);
    }

    if (options.length >= 2 && answer >= 0) {
      questions.push({
        v: 1,
        t: qText,
        o: options,
        a: answer,
        k: true, // Official WatuPRO answer key
        e: '',
        s: subject,
        c: pageTitle
      });
    }
  }
  return { pageTitle, questions };
}

async function main() {
  const token = await getAccessToken();
  const found = await listDrive(token, "trashed=false and appProperties has { key='bastaQuiz' and value='1' }");
  let quizFileId = found[0]?.id || null;
  let data = { v: 1, src: [] };
  if (quizFileId) {
    data = await (await driveApi(`${API}/${quizFileId}?alt=media`, token)).json().catch(() => ({ v: 1, src: [] }));
  }
  const byId = new Map((data.src || []).map(r => [r.id, r]));

  // Saare target MCQ URLs collect karein
  const targetUrls = new Map();
  for (const seed of SEED_URLS) {
    console.log(`Discovering seed: ${seed.name}`);
    try {
      const subLinks = await discoverLinks(seed.url, seed.subject);
      for (const [u, s] of subLinks) targetUrls.set(u, s);
      targetUrls.set(seed.url, seed.subject);
    } catch (e) {
      console.warn(` -> Seed error (${seed.url}): ${e.message}`);
    }
  }

  for (const root of CATEGORY_ROOTS) {
    console.log(`Discovering category root: ${root}`);
    try {
      const subLinks = await discoverLinks(root, null);
      for (const [u, s] of subLinks) targetUrls.set(u, s);
    } catch (e) {
      console.warn(` -> Root error (${root}): ${e.message}`);
    }
  }

  console.log(`Total unique MCQ/Quiz URLs to scan: ${targetUrls.size}`);

  let totalAdded = 0;
  for (const [url, subject] of targetUrls) {
    const id = 'ev_' + crypto.createHash('sha256').update(url).digest('hex').slice(0, 24);
    if (byId.has(id) && byId.get(id).done) continue;

    console.log(`Scraping [${subject}]: ${url}`);
    try {
      const { pageTitle, questions } = await scrapeWatuProQuiz(url, subject);
      if (!questions.length) {
        console.log(' -> No WatuPRO quiz found, skipping.');
        continue;
      }

      const have = new Set();
      const uniqueQs = [];
      for (const q of questions) {
        const k = norm(q.t + q.o.join(''));
        if (have.has(k)) continue;
        have.add(k);
        uniqueQs.push(q);
      }

      byId.set(id, {
        id,
        n: pageTitle,
        s: subject,
        ch: pageTitle,
        full: false,
        done: true,
        skip: uniqueQs.length,
        tries: 0,
        q: uniqueQs,
        u: Date.now()
      });

      totalAdded += uniqueQs.length;
      quizFileId = await saveQuizToDrive(token, quizFileId, byId);
      console.log(` -> Added ${uniqueQs.length} Qs (k:true) from "${pageTitle}" [Saved to Drive]`);
      await sleep(1500); // Rate-limit safe delay
    } catch (e) {
      console.warn(` -> Error on ${url}: ${e.message}`);
    }
  }

  console.log(`Done! Total new eVidyarthi questions added: ${totalAdded}`);
}

main().catch(e => { console.error(e); process.exit(1); });
