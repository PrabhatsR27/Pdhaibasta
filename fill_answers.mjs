import fs from 'fs';

const GEMINI_API_KEY = process.env.GEMINI_API_KEY_FILL || process.env.GEMINI_API_KEY;
const QZ_URL = 'https://generativelanguage.googleapis.com/v1beta/';
const FILE = 'basta-quiz.json';

const BATCH_SIZE = 100;           // 50/50 cleanly fill ho raha hai
const MAX_BATCHES_PER_RUN = 40;  // Ek run mein max 2,000 sawal (~10-12 min) taaki jaldi push/save ho
const SAVE_EVERY = 5;            // Har 5 batch (250 sawal) ke baad local auto-save

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function askGemini(questions) {
  const payload = questions.map((q, idx) => ({
    i: idx,
    q: q.t,
    o: q.o
  }));

  const prompt = `You are an expert teacher for NCERT/SCERT (Bihar, UP, CBSE Hindi Medium).
For each MCQ below, determine the exact correct option index (0-based) and write a very concise 1-line explanation in Hindi (or the question's language).
Return strictly a JSON array of objects: [{"i": number, "a": number, "e": "string"}].

Questions:
${JSON.stringify(payload)}`;

  const models = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
  let sawDailyQuota = false;

  for (const m of models) {
    // 503 (temporary spike) par same model ko 3 baar retry karega fallback par jaane se pehle
    const maxAttempts = m === 'gemini-3.5-flash-lite' ? 3 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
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
          return { data: JSON.parse(txt), dailyQuotaHit: false };
        }

        const msg = j.error?.message || 'Unknown error';
        console.warn(`API ${m} HTTP ${r.status} (try ${attempt}/${maxAttempts}): ${msg}`);

        // Daily quota khatam hone par retry mat karo, agle model par jao
        if (r.status === 429 && /per day|quota exceeded|limit: 500|limit: 20/i.test(msg)) {
          sawDailyQuota = true;
          break;
        }

        // Temporary 503 busy hone par wait karke retry karo
        if (r.status === 503) {
          if (attempt < maxAttempts) {
            await sleep(8000);
            continue;
          }
          break; // 3 try fail ho gaye to fallback model try karo
        }

        if (r.status === 429 || r.status === 404) {
          await sleep(3000);
          break;
        }

        return { data: null, dailyQuotaHit: false };
      } catch (e) {
        console.warn(`Error on ${m} (try ${attempt}/${maxAttempts}): ${e.message}`);
        await sleep(3000);
      }
    }
  }

  return { data: null, dailyQuotaHit: sawDailyQuota };
}

async function main() {
  if (!GEMINI_API_KEY) throw new Error('GEMINI_API_KEY_FILL secret is missing!');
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
  let consecutiveQuotaFails = 0;

  for (let i = 0; i < pending.length && batchesDone < MAX_BATCHES_PER_RUN; i += BATCH_SIZE) {
    const batch = pending.slice(i, i + BATCH_SIZE);
    console.log(`Processing batch ${batchesDone + 1}/${MAX_BATCHES_PER_RUN} (${batch.length} Qs)...`);
    const { data: res, dailyQuotaHit } = await askGemini(batch);

    if (Array.isArray(res)) {
      consecutiveQuotaFails = 0;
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
      console.warn(`  -> Batch ${batchesDone + 1} skipped`);
      if (dailyQuotaHit) {
        consecutiveQuotaFails++;
        if (consecutiveQuotaFails >= 5) {
          console.log('Daily quota hit repeatedly. Saving progress and stopping cleanly...');
          break;
        }
      }
    }

    batchesDone++;

    if (batchesDone % SAVE_EVERY === 0) {
      fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
      console.log(`  [Auto-saved] Total filled so far: ${filledCount}`);
    }

    await sleep(1500);
  }

  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  console.log(`Done! Filled ${filledCount} answers. Remaining: ${pending.length - filledCount}`);
}

main().catch(e => { console.error(e); process.exit(1); });
