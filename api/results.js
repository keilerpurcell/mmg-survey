// api/results.js
// Fetches all rows from the MMG Survey Responses Notion database
// and returns aggregated counts for each select field.

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const token = process.env.NOTION_TOKEN;
  const dbId  = process.env.NOTION_DATABASE_ID;

  if (!token || !dbId) {
    return res.status(500).json({ error: 'Missing Notion credentials' });
  }

  // ── Fetch all pages with pagination ──────────────────────────────────────

  const pages = [];
  let cursor  = undefined;

  try {
    do {
      const body = cursor ? { start_cursor: cursor } : {};
      const r = await fetch(`https://api.notion.com/v1/databases/${dbId}/query`, {
        method:  'POST',
        headers: {
          Authorization:    `Bearer ${token}`,
          'Content-Type':   'application/json',
          'Notion-Version': '2022-06-28',
        },
        body: JSON.stringify(body),
      });

      if (!r.ok) {
        const err = await r.json();
        return res.status(500).json({ error: 'Notion query failed', details: err });
      }

      const data = await r.json();
      pages.push(...data.results);
      cursor = data.has_more ? data.next_cursor : undefined;
    } while (cursor);
  } catch (err) {
    return res.status(500).json({ error: 'Server error', message: err.message });
  }

  // ── Helper: count select field values ────────────────────────────────────

  const countSelect = (propName) => {
    const counts = {};
    for (const page of pages) {
      const prop = page.properties[propName];
      const val  = prop?.select?.name;
      if (val) counts[val] = (counts[val] || 0) + 1;
    }
    return counts;
  };

  // ── Aggregate ─────────────────────────────────────────────────────────────

  const ratingCounts = countSelect('Concept Rating');
  const demoCounts   = countSelect('Demo Interest');

  // Hero stat: % who rated 4 or 5
  const totalWithRating = Object.values(ratingCounts).reduce((a, b) => a + b, 0);
  const positive = (ratingCounts['4'] || 0) + (ratingCounts['5 - Would book'] || 0);
  const pctPositive = totalWithRating > 0 ? Math.round((positive / totalWithRating) * 100) : 0;

  // Hero stat: % keen on demo
  const totalWithDemo = Object.values(demoCounts).reduce((a, b) => a + b, 0);
  const keen = demoCounts['Yes - keen'] || 0;
  const pctKeen = totalWithDemo > 0 ? Math.round((keen / totalWithDemo) * 100) : 0;

  return res.status(200).json({
    total:           pages.length,
    pctPositiveRating: pctPositive,
    pctDemoKeen:     pctKeen,
    conceptRating:   ratingCounts,
    biggestPain:     countSelect('Biggest Pain'),
    packageInterest: countSelect('Package Interest'),
    priceFeel:       countSelect('Price Feel'),
    whoTheyAre:      countSelect('Who They Are'),
    eventFrequency:  countSelect('Event Frequency'),
    budgetRange:     countSelect('Budget Range'),
    demoInterest:    demoCounts,
  });
}
