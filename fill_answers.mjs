import fs from 'fs';

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const QZ_URL = 'https://generativelanguage.googleapis.com/v1beta/';
const FILE = 'basta-quiz.json';
const BATCH_SIZE = 10;
const MAX_BATCHES_PER_RUN = 200; // Ek run mein 2,000 sawal tak
const SAVE_EVERY = 10; // Har 10 batch (100 sawal) ke baad auto-save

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
        const txt = j.candidates[0].content.parts
          .filter(p => p.text && !p.thought)
          .map(p => p.text)
          .join('');
        return JSON.parse(txt);
      }
      console.warn(`API ${m} HTTP ${r.status}: ${j.error?.message || 'Unknown error'}`);
      if (r.status === 429 || r.status === 503 || r.status === 404) {
        await sleep(2500);
        continue;
      }
      return null;
    } catch (e) {
      console.warn(`Error on ${m}: ${e.message}`);
      await sleep(1500);
    }
  }
  return null;
}

async function main() {
  if (!fs.existsSync(FILE)) throw new Error(`${FILE} not found!`);
  const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));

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
    console.log(`Processing batch ${batchesDone + 1}/${MAX_BATCHES_PER_RUN} (${batch.length} Qs)...`);
    const res = await askGemini(batch);

    if (Array.isArray(res)) {
      let batchFilled = 0;
      for (const item of res) {
        const q = batch[item.i];
        if (!q || typeof item.a !== 'number' || item.a < 0 || item.a >= q.o.length) continue;
        q.a = item.a;
        q.e = item.e || '';
        q.k = true;
        filledCount++;
        batchFilled++;
      }
      console.log(`  -> Filled ${batchFilled}/${batch.length} Qs`);
    } else {
      console.warn(`  -> Batch ${batchesDone + 1} skipped (invalid/empty response)`);
    }

    batchesDone++;

    // Har 10 batch ke baad save taaki run beech mein kate to kaam loss na ho
    if (batchesDone % SAVE_EVERY === 0) {
      fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
      console.log(`  [Auto-saved] Total filled so far: ${filledCount}`);
    }

    await sleep(1200);
  }

  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  console.log(`Done! Filled ${filledCount} answers. Remaining: ${pending.length - filledCount}`);
}

main().catch(e => { console.error(e); process.exit(1); });
