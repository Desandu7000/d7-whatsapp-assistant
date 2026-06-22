import { performWebSearch } from '../logics/search.js';

console.log("Starting web search test...");
performWebSearch("Sri Lanka news June 2026")
    .then(result => {
        console.log("Search Result:");
        console.log(result);
        process.exit(0);
    })
    .catch(err => {
        console.error("Search Error:");
        console.error(err);
        process.exit(1);
    });
