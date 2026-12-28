import fs from 'fs';

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const QZ_URL = 'https://generativelanguage.googleapis.com/v1beta/';
const FILE = 'basta-quiz.json';
const BATCH_SIZE = 25;
const MAX_BATCHES_PER_RUN = 40; // Ek run mein 1000 sawal tak (rate limit se bachne ke liye)

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function askGemini(questions) {
  const payload = questions.map((q, idx) => ({
    i: idx,
    q: q.t,
    o: q.o
  }));

  const prompt = `You are an expert teacher for NCERT/SCERT (Bihar, UP, CBSE Hindi Medium).
For each MCQ below, determine the exact correct option index (0-based) and write a concise 1-line explanation in Hindi (or the question's language).
Return strictly a JSON array of objects: [{"i": number, "a": number, "e": "string"}].

Questions:
${JSON.stringify(payload)}`;

  const models = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
  for (const m of models) {
    try {
      const r = await fetch(`${QZ_URL}models/${m}:generateContent`, {
        method: 'POST',
        headers: { 'x-goog-api-key': GEMINI_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0 }
        })
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        const txt = j.candidates[0].content.parts.filter(p => p.text && !p.thought).map(p => p.text).join('');
        return JSON.parse(txt);
      }
      if (r.status === 429 || r.status === 503 || r.status === 404) {
        await sleep(1500);
        continue;
      }
      throw new Error(`${m}: ${r.status} ${j.error?.message}`);
    } catch (e) {
      console.warn(`Retry/fallback after error on ${m}: ${e.message}`);
    }
  }
  return null;
}

async function main() {
  if (!fs.existsSync(FILE)) throw new Error(`${FILE} not found!`);
  const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));

  // Sirf wahi questions jinka answer abhi nahi bhara hai (k === false)
  const pending = [];
  for (const src of data.src || []) {
    for (const q of src.q || []) {
      if (!q.k) pending.push(q);
    }
  }

  console.log(`Total pending questions (k=false): ${pending.length}`);
  let batchesDone = 0;
  let filledCount = 0;

  for (let i = 0; i < pending.length && batchesDone < MAX_BATCHES_PER_RUN; i += BATCH_SIZE) {
    const batch = pending.slice(i, i + BATCH_SIZE);
    console.log(`Processing batch ${batchesDone + 1} (${batch.length} Qs)...`);
    const res = await askGemini(batch);
    if (Array.isArray(res)) {
      for (const item of res) {
        const q = batch[item.i];
        if (!q || typeof item.a !== 'number' || item.a < 0 || item.a >= q.o.length) continue;
        q.a = item.a;
        q.e = item.e || '';
        q.k = true;
        filledCount++;
      }
    }
    batchesDone++;
    await sleep(600);
  }

  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  console.log(`Done! Filled ${filledCount} answers. Remaining: ${pending.length - filledCount}`);
}

main().catch(e => { console.error(e); process.exit(1); });
