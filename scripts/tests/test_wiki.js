import axios from 'axios';
import * as cheerio from 'cheerio';
async function run() {
    try {
        const query = 'GitHub Copilot';
        const url = `https://search.yahoo.com/search?p=${encodeURIComponent(query)}`;
        const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' } });
        const $ = cheerio.load(res.data);
        const results = [];
        $('.algo-sr').each((i, el) => {
            const title = $(el).find('.title a').text().trim();
            const link = $(el).find('.title a').attr('href');
            const snippet = $(el).find('.compTitle').next().text().trim() || $(el).find('.compText').text().trim();
            if (title && link) results.push({ title, link, snippet });
        });
        console.log(results.slice(0, 3));
    } catch(e) { console.error('Error:', e.message); }
}
run();
