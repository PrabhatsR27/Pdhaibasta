import fs from 'fs';

const GEMINI_API_KEY = process.env.GEMINI_API_KEY_FILL || process.env.GEMINI_API_KEY;
const QZ_URL = 'https://generativelanguage.googleapis.com/v1beta/';
const FILE = 'basta-quiz.json';

const BATCH_SIZE = 40;
const MAX_BATCHES_PER_RUN = 40;
const SAVE_EVERY = 5;

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function verifyWithGemini(questions) {
  const payload = questions.map((q, idx) => ({
    i: idx,
    q: q.t,
    o: q.o,
    cur_a: q.a
  }));

  const prompt = `You are an expert fact-checker and teacher for Indian competitive exams (BPSC, UPPSC, NCERT Hindi Medium).
For each MCQ below, check if the given answer index "cur_a" (0-based) is factually CORRECT.
- If "cur_a" is correct, return it as "a".
- If "cur_a" is wrong, return the TRUE correct 0-based index as "a".
- Also provide a very concise 1-line explanation in Hindi in "e".
Return strictly a JSON array: [{"i": number, "a": number, "e": "string"}].

Questions:
${JSON.stringify(payload)}`;

  const models = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
  let sawDailyQuota = false;

  for (const m of models) {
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

        if (r.status === 429 && /per day|quota exceeded|limit: 500|limit: 20/i.test(msg)) {
          sawDailyQuota = true;
          break;
        }
        if (r.status === 503 && attempt < maxAttempts) {
          await sleep(8000);
          continue;
        }
        break;
      } catch (e) {
        console.warn(`Error on ${m}: ${e.message}`);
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

  // Saare k:true sawal jo abhi tak AI se verify (v_ai) nahi hue hain
  const pending = [];
  
  for (const src of data.src || []) {
    const u = (src.url || '').toLowerCase();
    // eVidyarthi ko chhod kar baaki (PDF/Drishti) sawal check karein
    if (u.includes('evidyarthi')) continue;
    for (const q of src.q || []) {
      if (q.k && !q.v_ai) {
        pending.push(q);
      }
    }
  }

  console.log(`Total questions pending AI verification: ${pending.length}`);
  let batchesDone = 0;
  let verifiedCount = 0;
  let fixedCount = 0;
  let consecutiveQuotaFails = 0;

  for (let i = 0; i < pending.length && batchesDone < MAX_BATCHES_PER_RUN; i += BATCH_SIZE) {
    const batch = pending.slice(i, i + BATCH_SIZE);
    console.log(`Verifying batch ${batchesDone + 1}/${MAX_BATCHES_PER_RUN} (${batch.length} Qs)...`);
    const { data: res, dailyQuotaHit } = await verifyWithGemini(batch);

    if (Array.isArray(res)) {
      consecutiveQuotaFails = 0;
      for (const item of res) {
        const q = batch[item.i];
        if (!q || typeof item.a !== 'number' || item.a < 0 || item.a >= q.o.length) continue;

        if (q.a !== item.a) {
          console.log(`  [FIXED] "${q.t.slice(0, 40)}..." (${q.a} -> ${item.a})`);
          q.a = item.a;
          fixedCount++;
        }
        if (item.e && (!q.e || q.e.trim().length < 5)) {
          q.e = item.e;
        }
        q.k = true;
        q.v_ai = true;
        verifiedCount++;
      }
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
      console.log(`  [Auto-saved] Verified: ${verifiedCount}, Fixed: ${fixedCount}`);
    }
    await sleep(1500);
  }

  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  console.log(`Done! Verified: ${verifiedCount}, Fixed wrong answers: ${fixedCount}, Remaining: ${pending.length - verifiedCount}`);
}

main().catch(e => { console.error(e); process.exit(1); });
