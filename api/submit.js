// api/submit.js
// Vercel serverless function — receives MMG survey submissions and writes to Notion.
// Required env vars (set in Vercel dashboard):
//   NOTION_TOKEN       — your Notion integration secret
//   NOTION_DATABASE_ID — 1b17db4926c149948b58d64c1d9608dc

export default async function handler(req, res) {
  // CORS — survey is served from Vercel but allow other origins too
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const d = req.body;

  // ── Value maps: survey payload values → Notion select option names ────────

  const whoMap = {
    'Business / HR / Office Admin': 'Business / HR / Admin',
    'Event / Party Planner':        'Event Planner',
    'Bar / Restaurant / Venue':     'Bar / Restaurant / Venue',
    'Other':                        'Other',
  };

  const dmMap = {
    'I make the final call':       'I decide',
    'I recommend, need approval':  'Need approval',
    'Client makes the call':       'Client decides',
    'Group decision':              'Group decision',
    'Someone else':                'Someone else',
  };

  const freqMap = {
    'Rarely / never':    'Rarely / never',
    'Once a year':       'Once a year',
    '2-4 times a year':  '2-4x a year',
    'Monthly or more':   'Monthly+',
  };

  const painMap = {
    ideas:     'Fresh ideas',
    logistics: 'Logistics',
    budget:    'Budget',
    crowd:     'Crowd pleaser',
    vendors:   'Reliable vendors',
    none:      'Not hard for me',
  };

  const ratingMap = {
    '1 - Not for me':        '1 - Not for me',
    '2':                     '2',
    '3 - Neutral':           '3 - Neutral',
    '4':                     '4',
    '5 - I would book this': '5 - Would book',
  };

  const packageMap = {
    venue:   'Venue Night $275',
    standard:'Standard $425',
    premium: 'Premium $750',
    unsure:  'Not sure',
  };

  const priceFeelMap = {
    fair:     'Fair',
    high:     'A bit high',
    too_high: 'Too high',
    low:      'Seems low',
  };

  const demoMap = {
    yes_keen:  'Yes - keen',
    yes_maybe: 'Maybe',
    no:        'No',
  };

  // ── Helpers ───────────────────────────────────────────────────────────────

  const EMPTY = ['Not answered', 'None', 'Not provided', '', null, undefined];
  const clean = (v) => EMPTY.includes(v) ? '' : String(v);

  const txt = (v) => ({
    rich_text: [{ text: { content: clean(v).slice(0, 2000) } }],
  });

  const sel = (map, v) => {
    const name = map[v] ?? v;
    if (!name || EMPTY.includes(name)) return null;
    return { select: { name } };
  };

  // ── Build Notion properties ───────────────────────────────────────────────

  const props = {};

  // Identity
  props['Name'] = { title: [{ text: { content: clean(d['01_Name']) || 'Anonymous' } }] };
  const email = clean(d['02_Email']);
  if (email) props['Email'] = { email };
  props['Company']    = txt(d['03_Company']);
  props['Role / Title'] = txt(d['04_Role_Title']);

  // Select fields
  const whoVal    = sel(whoMap,      d['05_Who_They_Are']);   if (whoVal)    props['Who They Are']   = whoVal;
  const dmVal     = sel(dmMap,       d['06_Decision_Maker']); if (dmVal)     props['Decision Maker'] = dmVal;
  const freqVal   = sel(freqMap,     d['07_Event_Frequency']);if (freqVal)   props['Event Frequency']= freqVal;
  const sizeRaw   = clean(d['08_Group_Size']);                if (sizeRaw)   props['Group Size']     = { select: { name: sizeRaw } };
  const ratingVal = sel(ratingMap,   d['14_Concept_Rating']); if (ratingVal) props['Concept Rating'] = ratingVal;
  const budgetRaw = clean(d['13_Budget_Range']);              if (budgetRaw) props['Budget Range']   = { select: { name: budgetRaw } };
  const painVal   = sel(painMap,     d['10_Biggest_Pain']);   if (painVal)   props['Biggest Pain']   = painVal;
  const pkgVal    = sel(packageMap,  d['17g_Package_Interest']);if (pkgVal)  props['Package Interest']= pkgVal;
  const pfVal     = sel(priceFeelMap,d['17h_Price_Feel']);    if (pfVal)     props['Price Feel']     = pfVal;
  const demoVal   = sel(demoMap,     d['17i_Demo_Interest']); if (demoVal)   props['Demo Interest']  = demoVal;

  // Checkbox
  props['Wants Discount'] = { checkbox: d['18_Wants_Discount'] !== 'No - anonymous' };

  // Text fields
  props['Seasons']              = txt(d['09_Seasons']);
  props['How They Find Vendors']= txt(d['11_How_Find_Vendors']);
  props['Competitors Used']     = txt(d['12_Competitors_Used']);
  props['Booking Barriers']     = txt(d['16_Booking_Barriers']);
  props['First Reaction']       = txt(d['17b_First_Reaction']);
  props['Price in Own Words']   = txt(d['17c_Price_Own_Words']);
  props['Pain Story']           = txt(d['17d_Pain_Story']);
  props['Yes Conditions']       = txt(d['17e_Yes_Conditions']);
  props['Open Feedback']        = txt(d['17_Open_Feedback']);
  props['Referral']             = txt(d['17f_Referral']);

  // Date
  const submittedAt = clean(d['19_Submitted_At']);
  if (submittedAt) props['Submitted At'] = { date: { start: submittedAt } };

  // ── POST to Notion API ────────────────────────────────────────────────────

  try {
    const notionRes = await fetch('https://api.notion.com/v1/pages', {
      method: 'POST',
      headers: {
        Authorization:    `Bearer ${process.env.NOTION_TOKEN}`,
        'Content-Type':   'application/json',
        'Notion-Version': '2022-06-28',
      },
      body: JSON.stringify({
        parent:     { database_id: process.env.NOTION_DATABASE_ID },
        properties: props,
      }),
    });

    if (!notionRes.ok) {
      const err = await notionRes.json();
      console.error('Notion API error:', JSON.stringify(err));
      return res.status(500).json({ error: 'Notion write failed', details: err });
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('Server error:', err.message);
    return res.status(500).json({ error: 'Server error' });
  }
}
