import { performWebSearch } from '../../logics/search.js';
async function test() {
    console.log('Testing performWebSearch...');
    const result = await performWebSearch('GitHub Copilot');
    console.log(result);
}
test();
