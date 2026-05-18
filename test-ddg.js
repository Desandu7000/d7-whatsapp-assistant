import axios from 'axios';
import * as cheerio from 'cheerio';

async function test() {
    const res = await axios.post('https://lite.duckduckgo.com/lite/', 'q=weather+colombo', {headers:{'Content-Type':'application/x-www-form-urlencoded', 'User-Agent': 'Mozilla/5.0'}});
    const $ = cheerio.load(res.data);
    $('.result-snippet').each((i, el) => console.log($(el).text().trim()));
    $('.result-title').each((i, el) => console.log($(el).text().trim()));
}
test();
