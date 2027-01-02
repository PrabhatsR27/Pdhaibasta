// Har sawal par chapter/topic (x.g), Current Affairs month (x.m), aur NCERT/Board link (x.nc) likhta hai.
const E = process.env;
const KEYS = ['', '_2', '_3', '_4', '_5', '_6'].map(x => E['GEMINI_API_KEY' + x]).filter(Boolean);
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
const API = 'https://www.googleapis.com/drive/v3/files';
const SUBS = ['his', 'pol', 'geo', 'sci', 'gk', 'ca', 'eco', 'env', 'math', 'reason', 'hindi', 'eng', 'sans', 'comp', 'teach', 'child', 'life'];

// [subject, section, chapters] : naam index.html se hu-b-hu milne chahiye
const CH = [
  ['his', 'प्राचीन भारत', 'इतिहास के स्रोत|पाषाण काल|सिंधु सभ्यता|ऋग्वैदिक काल|उत्तर वैदिक काल|महाजनपद|बौद्ध धर्म|जैन धर्म|मौर्य साम्राज्य|मौर्योत्तर काल|गुप्त साम्राज्य|हर्ष और बाद का काल|संगम काल'],
  ['his', 'मध्यकालीन भारत', 'राजपूत|चोल और दक्षिण भारत|अरब-तुर्क आक्रमण|गुलाम और खिलजी वंश|तुगलक से लोदी|विजयनगर-बहमनी|भक्ति-सूफी|बाबर से शेरशाह|अकबर से औरंगजेब|मराठा'],
  ['his', 'आधुनिक भारत', 'यूरोपीय आगमन|कंपनी का विस्तार|भूमि और आर्थिक नीति|गवर्नर-वायसराय|1857 का विद्रोह|किसान-जनजातीय विद्रोह|समाज सुधार|प्रेस-शिक्षा|कांग्रेस और उदारवादी|स्वदेशी और गरम दल|गांधी: असहयोग|सविनय अवज्ञा|भारत छोड़ो से आज़ादी|क्रांतिकारी|बिहार का इतिहास|विश्व इतिहास'],
  ['pol', 'राजव्यवस्था', 'संविधान निर्माण|प्रस्तावना-अनुसूची|संघ और नागरिकता|मौलिक अधिकार|नीति निदेशक-कर्तव्य|राष्ट्रपति-उपराष्ट्रपति|प्रधानमंत्री-मंत्रिपरिषद|संसद|राज्य सरकार|सर्वोच्च न्यायालय|उच्च-अधीनस्थ न्यायालय|पंचायत-नगरपालिका|चुनाव-दल|आयोग|केंद्र-राज्य संबंध|आपातकाल|संविधान संशोधन'],
  ['geo', 'भूगोल', 'सौरमंडल|पृथ्वी की गतियाँ|भू-आकृतियाँ|वायुमंडल|महासागर|महाद्वीप|भारत की स्थिति|पर्वत-पठार-मैदान|नदियाँ|जलवायु|मिट्टी|वन-वन्यजीव|कृषि|खनिज-ऊर्जा|उद्योग|परिवहन|जनसंख्या|बिहार का भूगोल'],
  ['sci', 'भौतिकी', 'मापन|गति|बल|गुरुत्व|कार्य-ऊर्जा|दाब|ऊष्मा|ध्वनि|प्रकाश|विद्युत|चुंबकत्व|आधुनिक भौतिकी|अंतरिक्ष'],
  ['sci', 'रसायन विज्ञान', 'पदार्थ|परमाणु संरचना|आवर्त सारणी|रासायनिक बंधन|अभिक्रिया|अम्ल-क्षार-लवण|धातु-अधातु|कार्बन यौगिक|ईंधन|दैनिक रसायन'],
  ['sci', 'जीव विज्ञान', 'कोशिका|ऊतक|वर्गीकरण|पाचन-पोषण|श्वसन-रक्त|उत्सर्जन|तंत्रिका-हार्मोन|कंकाल-ज्ञानेंद्रियाँ|रोग|पौधे|जनन|आनुवंशिकी|पर्यावरण'],
  ['gk', 'स्टैटिक GK', 'महत्वपूर्ण दिवस-थीम|पुरस्कार-सम्मान|पुस्तकें-लेखक|अंतरराष्ट्रीय संगठन-मुख्यालय|खेल-खिलाड़ी-शब्दावली|कला-संस्कृति-नृत्य-त्योहार|प्रमुख संस्थान-अनुसंधान केंद्र|प्रथम-सर्वाधिक-सबसे बड़ा|कंप्यूटर-प्रौद्योगिकी|बिहार-यूपी विशेष GK'],
  ['ca', 'करेंट अफेयर्स', 'नियुक्तियाँ-चर्चित व्यक्ति|पुरस्कार-सम्मान (CA)|खेल समसामयिकी|सरकारी योजनाएँ-नीतियाँ|सूचकांक-रिपोर्ट-रैंकिंग|सैन्य अभ्यास-रक्षा|सम्मेलन-समझौते-बैठकें|विज्ञान-अंतरिक्ष-प्रौद्योगिकी|अर्थव्यवस्था-बजट-बैंकिंग|राष्ट्रीय-अंतरराष्ट्रीय घटनाक्रम|बिहार-यूपी करेंट अफेयर्स|निधन-पुस्तकें-दिवस (CA)']
];

// Tag ka version: sabko dobara tag karwana ho to yeh number badha dein
const VER = 2;

// Bade chapter -> alag-alag topic. Tag banega: subject|bada chapter|topic
const SPLIT = {
  his: {
    'विश्व इतिहास': 'प्राचीन विश्व सभ्यताएँ|मध्यकालीन विश्व और सामंतवाद|पुनर्जागरण|धर्म सुधार आंदोलन|भौगोलिक खोजें|इंग्लैंड की क्रांति|अमेरिकी क्रांति|फ्रांसीसी क्रांति|नेपोलियन|औद्योगिक क्रांति|इटली का एकीकरण|जर्मनी का एकीकरण|साम्राज्यवाद-उपनिवेशवाद|चीन का इतिहास|जापान का इतिहास|प्रथम विश्व युद्ध|रूसी क्रांति|विश्व आर्थिक महामंदी|फासीवाद-नाज़ीवाद|द्वितीय विश्व युद्ध|शीत युद्ध|एशिया-अफ्रीका में स्वतंत्रता आंदोलन',
    'बिहार का इतिहास': 'प्राचीन बिहार|मध्यकालीन बिहार|बिहार में 1857|बिहार के किसान-जनजातीय आंदोलन|चंपारण सत्याग्रह|बिहार में राष्ट्रीय आंदोलन|आधुनिक बिहार का गठन'
  },
  geo: {
    'महाद्वीप': 'एशिया|यूरोप|अफ्रीका|उत्तरी अमेरिका|दक्षिणी अमेरिका|ऑस्ट्रेलिया-ओशिनिया|अंटार्कटिका',
    'बिहार का भूगोल': 'बिहार: स्थिति और भौतिक स्वरूप|बिहार की नदियाँ|बिहार की जलवायु-मिट्टी|बिहार की कृषि-सिंचाई|बिहार के वन-वन्यजीव|बिहार के खनिज-उद्योग|बिहार की जनसंख्या|बिहार का परिवहन'
  },
  gk: {
    'कला-संस्कृति-नृत्य-त्योहार': 'शास्त्रीय नृत्य|लोक नृत्य|संगीत और वाद्य यंत्र|चित्रकला|स्थापत्य और स्मारक|त्योहार और मेले',
    'खेल-खिलाड़ी-शब्दावली': 'क्रिकेट|हॉकी-फुटबॉल|ओलंपिक और एशियाई खेल|अन्य खेल|खेल शब्दावली और ट्रॉफी'
  }
};

// Jin vishayon ki fixed list nahi thi: subject -> section -> topic
const EXTRA = {
  eco: { 'अर्थशास्त्र': 'बुनियादी अवधारणाएँ|राष्ट्रीय आय|मुद्रा और बैंकिंग|मुद्रास्फीति|बजट और कर|पंचवर्षीय योजनाएँ-नीति आयोग|गरीबी-बेरोज़गारी|कृषि अर्थव्यवस्था|उद्योग और व्यापार|अंतरराष्ट्रीय आर्थिक संस्थाएँ' },
  env: { 'पर्यावरण अध्ययन': 'पारिस्थितिकी तंत्र|जैव विविधता|राष्ट्रीय उद्यान-अभयारण्य|प्रदूषण|जलवायु परिवर्तन|प्राकृतिक संसाधन-संरक्षण|पर्यावरण कानून-सम्मेलन|आपदा प्रबंधन' },
  math: {
    'अंकगणित': 'संख्या पद्धति|लघुत्तम-महत्तम|भिन्न-दशमलव|सरलीकरण|घात-करणी|प्रतिशत|लाभ-हानि|साधारण ब्याज|चक्रवृद्धि ब्याज|अनुपात-समानुपात|औसत|समय-कार्य|चाल-समय-दूरी|मिश्रण|आयु',
    'उच्च गणित': 'बीजगणित|ज्यामिति|क्षेत्रमिति|त्रिकोणमिति|निर्देशांक ज्यामिति|सांख्यिकी|प्रायिकता'
  },
  reason: { 'तर्कशक्ति': 'श्रृंखला|सादृश्यता|वर्गीकरण|कोडिंग-डिकोडिंग|रक्त संबंध|दिशा ज्ञान|क्रम-व्यवस्था|घड़ी-कैलेंडर|वेन आरेख|न्याय निगमन|पहेली|आकृति आधारित' },
  hindi: {
    'हिंदी व्याकरण': 'वर्ण-वर्तनी|संधि|समास|उपसर्ग-प्रत्यय|संज्ञा-सर्वनाम-विशेषण|क्रिया-काल|कारक|लिंग-वचन|पर्यायवाची|विलोम|मुहावरे-लोकोक्तियाँ|वाक्य शुद्धि|रस-छंद-अलंकार',
    'हिंदी साहित्य': 'साहित्य का इतिहास|कवि-लेखक और रचनाएँ|अपठित गद्यांश-पद्यांश'
  },
  eng: { 'अंग्रेज़ी': 'Parts of Speech|Tenses|Articles|Prepositions|Voice|Narration|Synonyms-Antonyms|Idioms-Phrases|One Word Substitution|Spelling|Error Correction|Comprehension|Literature' },
  sans: { 'संस्कृत': 'संस्कृत संधि|संस्कृत समास|शब्द रूप|धातु रूप|संस्कृत कारक-विभक्ति|संस्कृत प्रत्यय|अनुवाद|संस्कृत साहित्य' },
  comp: { 'कंप्यूटर': 'कंप्यूटर का इतिहास|हार्डवेयर|मेमोरी-स्टोरेज|सॉफ्टवेयर-ऑपरेटिंग सिस्टम|MS Office|इंटरनेट-नेटवर्क|साइबर सुरक्षा|संख्या प्रणाली-प्रोग्रामिंग' },
  teach: { 'शिक्षण अभिरुचि': 'शिक्षण विधियाँ|शिक्षण सिद्धांत-सूत्र|पाठ योजना|मूल्यांकन|शिक्षा नीतियाँ-आयोग|शिक्षक और कक्षा प्रबंधन' },
  child: { 'बाल विकास': 'वृद्धि और विकास|पियाजे-कोहलबर्ग-वाइगोत्स्की|अधिगम के सिद्धांत|बुद्धि|व्यक्तित्व|अभिप्रेरणा|समावेशी शिक्षा' },
  life: { 'जीवन कौशल': 'स्वास्थ्य और स्वच्छता|प्राथमिक उपचार|संचार कौशल|नैतिक मूल्य|सड़क और घरेलू सुरक्षा' }
};

const TOPICS = [
  ...CH.flatMap(([s, sec, l]) => l.split('|').filter(c => !SPLIT[s]?.[c]).map(c => s + '|' + sec + '|' + c)),
  ...[SPLIT, EXTRA].flatMap(o => Object.entries(o).flatMap(([s, secs]) =>
    Object.entries(secs).flatMap(([sec, l]) => l.split('|').map(c => s + '|' + sec + '|' + c))))
];

const BATCH = 40, END = Date.now() + 45 * 60 * 1000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sig = q => q.t + q.o.join('|');

const tok = await (await fetch('https://oauth2.googleapis.com/token', {
  method: 'POST',
  body: new URLSearchParams({
    client_id: E.GOOGLE_CLIENT_ID,
    client_secret: E.GOOGLE_CLIENT_SECRET,
    refresh_token: E.GOOGLE_REFRESH_TOKEN,
    grant_type: 'refresh_token'
  })
})).json();
if (!tok.access_token) throw new Error('Token error: ' + JSON.stringify(tok));

const drive = async (url, opt = {}) => {
  const r = await fetch(url, { ...opt, headers: { ...opt.headers, Authorization: 'Bearer ' + tok.access_token } });
  if (!r.ok) throw new Error('Drive ' + r.status + ': ' + await r.text());
  return r.json();
};

const q = encodeURIComponent("trashed=false and appProperties has { key='bastaQuiz' and value='1' }");
const file = (await drive(API + '?q=' + q)).files[0];
if (!file) { console.log('basta-quiz.json nahi mili'); process.exit(0); }
const load = () => drive(API + '/' + file.id + '?alt=media');
const upload = data => drive('https://www.googleapis.com/upload/drive/v3/files/' + file.id + '?uploadType=media', {
  method: 'PATCH',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data)
});

const done = new Map(); // sig -> { g, m }
async function save() {
  const data = await load(); // taaza file, taaki beech ke badlav na mitein
  let n = 0;
  for (const r of data.src) {
    if (r.board) continue;
    for (const x of r.q) {
      const val = done.get(sig(x));
      if (!val || x.gv === VER) continue;
      x.g = val.g;
      x.gv = VER;
      if (val.m) x.m = val.m;
      r.u = Date.now();
      n++;
    }
  }
  if (n) await upload(data);
  console.log('Saved (naya tag): ' + n);
}

let k = 0;
async function ask(text, schema) {
  for (let t = 0; t < KEYS.length * MODELS.length; t++, k++) {
    const model = MODELS[Math.floor(t / KEYS.length)];
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'POST',
      headers: { 'x-goog-api-key': KEYS[k % KEYS.length], 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0, responseSchema: schema }
      })
    });
    if (r.ok) {
      const json = await r.json();
      const txt = json.candidates?.[0]?.content?.parts
        ?.filter(p => p.text && !p.thought)
        .map(p => p.text)
        .join('') || '[]';
      k++; // har request agli key se, taaki ek key par bojh na pade
      return JSON.parse(txt);
    }
    console.warn('Key ' + (k % KEYS.length + 1) + ' (' + model + '): ' + r.status);
    await sleep(3000);
  }
  throw new Error('Sabhi keys ki limit khatam');
}

const STR = { type: 'STRING' }, INT = { type: 'INTEGER' };
const arr = properties => ({ type: 'ARRAY', items: { type: 'OBJECT', properties, required: Object.keys(properties) } });
const schemaPass1 = arr({ i: INT, s: { type: 'STRING', enum: SUBS }, sec: STR, ch: STR, m: STR });
const schemaPass2 = arr({ i: INT, c: INT });

// ===== PASS 1: Smart chapter tag (x.g) + month (x.m) =====
const first = (await load()).src;

// topic list: fixed + is version mein bane naye naam (purane chaude naam shamil nahi)
const known = new Set(TOPICS);
// index.html wale chapter 2-part tag rehte hain; toote hue bade chapter isme nahi
const fixedNames = new Set(CH.flatMap(([s, , l]) => l.split('|').filter(c => !SPLIT[s]?.[c]).map(c => s + '|' + c)));
for (const r of first) {
  if (r.board) continue;
  for (const x of r.q) if (x.gv === VER && x.g?.split('|').length === 3) known.add(x.g);
}

const todo = new Map();
for (const r of first) {
  if (r.board) continue;
  for (const x of r.q) {
    if (x.gv !== VER) todo.set(sig(x), { x, from: (x.c || '') + (r.ch ? ' | ' + r.ch : '') + (r.n ? ' | ' + r.n : '') });
  }
}

const all = [...todo];
// ginti: ek jaisa sawal ek hi baar gino
function stats(src, title) {
  const total = new Set(), tagged = new Set();
  for (const r of src) {
    if (r.board) continue;
    for (const x of r.q) {
      total.add(sig(x));
      if (x.gv === VER) tagged.add(sig(x));
    }
  }
  console.log('===== ' + title + ' =====');
  console.log('Total sawal   : ' + total.size);
  console.log('Naya tag laga : ' + tagged.size);
  console.log('Tag baaki     : ' + (total.size - tagged.size));
}
stats(first, 'Shuru mein');
console.log('Is run mein lagane ki koshish: ' + all.length);
const clean = v => String(v || '').replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();

let fails = 0;
  for (let a = 0, b = 1; a < all.length && Date.now() < END; a += BATCH, b++) {
    try {
    const part = all.slice(a, a + BATCH);
    const out = await ask(
      'Classify each exam question into one subject (s), section (sec) and chapter (ch), judging by its meaning.\n' +
      'If an entry in the list below (subject|section|chapter) fits, copy it exactly.\n' +
      'Always pick the most specific topic. Never use a catch-all name such as a whole subject or विश्व इतिहास.\n' +
      'Only if none fits, create a short, specific, standard Hindi topic name (2-4 words) under the closest section. Reuse the same new name for similar questions.\n' +
      'm is "YYYY-MM" only if the question or "from" clearly mentions a month and year, "YYYY" if only a year is clear, otherwise "".\n' +
      'List:\n' + [...known].join('\n') +
      '\nQuestions:\n' +
      JSON.stringify(part.map(([, v], i) => ({
        i,
        q: v.x.t.slice(0, 400),
        o: v.x.o.join(' | ').slice(0, 200),
        from: v.from.slice(0, 120)
      }))),
      schemaPass1
    );
    for (const y of out) {
      if (!part[y.i]) continue;
      const s = clean(y.s).toLowerCase(), sec = clean(y.sec), ch = clean(y.ch);
      if (!SUBS.includes(s) || !ch || SPLIT[s]?.[ch]) continue; // bada naam aaya to agli run mein dobara
      // fixed chapter: 2-part, naya chapter: 3-part
      const g = fixedNames.has(s + '|' + ch) ? s + '|' + ch : sec ? s + '|' + sec + '|' + ch : s + '|' + ch;
      if (!fixedNames.has(s + '|' + ch) && sec) known.add(g);
      const m = /^\d{4}(-(0[1-9]|1[0-2]))?$/.test(clean(y.m)) ? clean(y.m) : '';
      done.set(part[y.i][0], { g, m });
    }
    console.log('Jaanche: ' + Math.min(a + BATCH, all.length) + ' / ' + all.length);
    if (b % 10 === 0) await save();
    await sleep(2000);
      fails = 0;
    } catch (e) {
      console.error('Pass 1 batch ' + b + ' chhoda:', e.message);
      if (e.message.includes('limit khatam') || ++fails >= 5) break;
    }
  }
await save();
stats((await load()).src, 'Tag ke baad');

// ===== Har topic mein kitne sawal =====
const perTag = new Map();
for (const r of (await load()).src) {
  if (r.board) continue;
  for (const x of r.q) {
    if (x.gv !== VER) continue;
    if (!perTag.has(x.g)) perTag.set(x.g, new Set());
    perTag.get(x.g).add(sig(x));
  }
}
console.log('===== Topic-wise ginti =====');
for (const [g, s] of [...perTag].sort((a, b) => b[1].size - a[1].size)) console.log(s.size + '  ' + g.replace(/\|/g, ' > '));

// ===== PASS 2: NCERT / Bihar / UP chapter links (x.nc) =====
const ghRes = await fetch('https://raw.githubusercontent.com/PrabhatsR27/Pdhaibasta/main/basta-quiz.json');
if (!ghRes.ok) {
  console.warn('GitHub basta-quiz.json nahi mili (' + ghRes.status + '), NCERT link pass skip.');
  process.exit(0);
}
const src = (await ghRes.json()).src || [];

const boardOf = b => /bihar|bseb/i.test(b) ? 'Bihar' : /^up\b|uttar|\bup$/i.test(b) ? 'UP' : 'NCERT';
const subKey = s => /^sci|विज्ञान$/i.test(s) && !/soc|सामाजिक/i.test(s) ? 'sci' : /^his|इतिहास/i.test(s) ? 'his' : /^geo|भूगोल/i.test(s) ? 'geo' : /^(pol|civ)|राजनीति/i.test(s) ? 'pol' : /^(sst|soc)|सामाजिक/i.test(s) ? 'sst' : s;

const NC = new Map();
for (const r of src) {
  if (!r.board || !r.cls) continue;
  for (const x of r.q || []) {
    if (x.k !== true) continue;
    const name = r.ch || x.c || r.n;
    const cls = +String(r.cls).match(/\d+/)?.[0] || 0;
    const key = boardOf(r.board) + '|' + cls + '|' + name;
    if (!NC.has(key)) NC.set(key, { key, sub: subKey(r.s || x.s || 'gk'), name, eg: [] });
    const c = NC.get(key);
    if (c.eg.length < 2) c.eg.push(x.t.slice(0, 70));
  }
}

const links = new Map();
async function saveLinks() {
  const data = await load();
  let n = 0;
  for (const r of data.src) {
    if (r.board) continue;
    for (const x of r.q) {
      if (x.nc === undefined && links.has(sig(x))) {
        x.nc = links.get(sig(x));
        r.u = Date.now();
        n++;
      }
    }
  }
  if (n) await upload(data);
  console.log('NCERT jode (x.nc): ' + n);
}

const now = (await load()).src;
try {
  let fails = 0;
  for (const s of ['his', 'pol', 'geo', 'sci']) {
    const chs = [...NC.values()].filter(c => c.sub === s || (s !== 'sci' && c.sub === 'sst'));
    if (!chs.length) continue;

    const m = new Map();
    for (const r of now) {
      if (r.board) continue;
      for (const x of r.q) {
        if (x.nc === undefined && x.g?.startsWith(s + '|')) m.set(sig(x), { x, from: r.ch });
      }
    }

    const l = [...m];
    const names = chs.map((c, i) => i + ' = ' + c.key + ' (e.g. ' + c.eg.join(' / ') + ')').join('\n');
    for (let a = 0, b = 1; a < l.length && Date.now() < END + 5 * 60 * 1000; a += BATCH, b++) {
      try {
      const part = l.slice(a, a + BATCH);
      const out = await ask(
        'For each question pick the textbook chapters that teach it, at most one per board (NCERT, Bihar, UP), judging by meaning. ' +
        'Use the class or chapter hint in "from" if present. Return c = -1 once for each question with no match; otherwise return one item per matching chapter.\n' +
        'Chapters:\n' + names +
        '\nQuestions:\n' +
        JSON.stringify(part.map(([, v], i) => ({ i, q: v.x.t.slice(0, 400), o: v.x.o.join(' | ').slice(0, 200), from: v.from }))),
        schemaPass2
      );
      for (const y of out) {
        if (!part[y.i]) continue;
        const key = part[y.i][0];
        const got = links.get(key) || [];
        if (chs[y.c] && !got.includes(chs[y.c].key)) got.push(chs[y.c].key);
        links.set(key, got);
      }
      if (b % 10 === 0) await saveLinks();
      await sleep(2000);
        fails = 0;
      } catch (e) {
        console.error('Pass 2 batch ' + b + ' chhoda:', e.message);
        if (e.message.includes('limit khatam') || ++fails >= 5) throw e;
      }
    }
  }
} catch (e) {
  console.error('Pass 2 error:', e.message);
}
await saveLinks();
