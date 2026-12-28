import fs from 'fs';
import * as cheerio from 'cheerio';

const FILE = 'basta-quiz.json';

// Yahan apne pasand ke Drishti IAS Hindi Quiz / PYQ page URLs add karein
const SOURCES = [
  {
    url: 'https://www.drishtiias.com/hindi/quiz/quizlist/bpsc-prelims-previous-year-questions',
    board: 'BPSC',
    medium: 'Hindi',
    cls: 'PYQ',
    subject: 'GS',
    chapter: 'BPSC Prelims PYQ'
  },
  // Aur bhi specific quiz page URLs yahan add kar sakte hain:
  // {
  //   url: 'https://www.drishtiias.com/hindi/quiz/...',
  //   board: 'UPPSC',
  //   medium: 'Hindi',
  //   cls: 'PYQ',
  //   subject: 'RO/ARO',
  //   chapter: 'RO/ARO Prelims PYQ'
  // }
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function fetchHtml(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept-Language': 'hi-IN,hi;q=0.9,en;q=0.8'
    }
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
  return await res.text();
}

function parseQuizPage(html) {
  const $ = cheerio.load(html);
  const questions = [];

  // Drishti IAS standard quiz blocks
  $('.question, .quiz-question, .mcq-question, article .card').each((_, el) => {
    const block = $(el);
    const qText = block.find('h3, h4, .question-text, p').first().text().replace(/\s+/g, ' ').trim();
    if (!qText || qText.length < 10) return;

    const options = [];
    let correctIdx = -1;

    block.find('ul li, .options li, .option').each((idx, opt) => {
      const optEl = $(opt);
      let optText = optEl.text().replace(/^[A-Dअ-घa-d][\).]\s*/, '').replace(/\s+/g, ' ').trim();
      if (!optText) return;
      if (optEl.hasClass('correct') || optEl.attr('data-correct') === 'true' || optEl.find('input[value="1"]').length) {
        correctIdx = options.length;
      }
      options.push(optText);
    });

    // Agar answer option class mein na ho, to explanation box se pakdein
    const expText = block.find('.explanation, .ans, .answer-explanation, .show-answer').text().replace(/\s+/g, ' ').trim();
    if (correctIdx === -1 && expText) {
      const m = expText.match(/(?:उत्तर|सही उत्तर|Ans(?:wer)?)\s*[:\-]?\s*\(?([a-dA-D])\)?/i);
      if (m) {
        correctIdx = m[1].toLowerCase().charCodeAt(0) - 97;
      }
    }

    if (options.length >= 4) {
      const isValidAns = correctIdx >= 0 && correctIdx < options.length;
      questions.push({
        v: 1,
        t: qText.replace(/^प्र\s*\d+[\.\)]\s*|^\d+[\.\)]\s*/, '').trim(),
        o: options.slice(0, 4),
        a: isValidAns ? correctIdx : 0,
        k: isValidAns,
        e: expText.replace(/^(?:व्याख्या|Explanation|उत्तर|Ans(?:wer)?)\s*[:\-]?\s*/i, '').trim()
      });
    }
  });

  return questions;
}

async function main() {
  const data = fs.existsSync(FILE)
    ? JSON.parse(fs.readFileSync(FILE, 'utf8'))
    : { src: [] };

  let totalAdded = 0;

  for (const src of SOURCES) {
    console.log(`Fetching: ${src.url}`);
    try {
      const html = await fetchHtml(src.url);
      const parsed = parseQuizPage(html);
      console.log(`  -> Found ${parsed.length} Qs (verified k=true: ${parsed.filter(q => q.k).length})`);

      if (parsed.length === 0) continue;

      let existing = (data.src || []).find(s => s.url === src.url);
      if (!existing) {
        existing = {
          board: src.board,
          medium: src.medium,
          cls: src.cls,
          subject: src.subject,
          chapter: src.chapter,
          url: src.url,
          q: []
        };
        data.src.push(existing);
      }

      const seen = new Set(existing.q.map(x => x.t));
      let added = 0;
      for (const q of parsed) {
        if (!seen.has(q.t)) {
          existing.q.push(q);
          seen.add(q.t);
          added++;
        }
      }

      totalAdded += added;
      console.log(`  -> Added ${added} new Qs`);
      await sleep(2000);
    } catch (err) {
      console.warn(`  -> Failed: ${err.message}`);
    }
  }

  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  console.log(`Done! Total new Drishti IAS questions added: ${totalAdded}`);
}

main().catch(e => { console.error(e); process.exit(1); });
