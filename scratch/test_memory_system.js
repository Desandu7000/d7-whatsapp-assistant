import { loadLongTerm, saveLongTerm, retrieveLongTerm, loadSummary, saveSummary, clearAllMemory } from '../memory/memory.js';
import * as log from '../logics/logger.js';

const testChatJid = 'test_qa_chat_12345@s.whatsapp.net';

async function run() {
    console.log('--- STARTING MEMORY CORE INTEGRITY TEST ---');

    // 1. Reset memory
    clearAllMemory(testChatJid);
    console.log('1. Memory cleared for test JID.');

    // 2. Load initially (should be empty array)
    const initialLongTerm = loadLongTerm(testChatJid);
    console.log('2. Initial Long Term Memory Loaded:', initialLongTerm);
    if (!Array.isArray(initialLongTerm) || initialLongTerm.length !== 0) {
        throw new Error('Initial long-term memory is not a clean array!');
    }

    // 3. Save some facts
    const facts = [
        'Desandu is the absolute Creator and Developer of Eva.',
        'User birthday is April 20, 1889.',
        'Favorite programming language is JavaScript.'
    ];
    saveLongTerm(testChatJid, facts);
    console.log('3. Saved 3 facts to long-term memory.');

    // 4. Verify saved data
    const loadedLongTerm = loadLongTerm(testChatJid);
    console.log('4. Loaded facts back:', loadedLongTerm);
    if (loadedLongTerm.length !== 3) {
        throw new Error('Stored facts count does not match!');
    }

    // 5. Query matching retrieval
    const query = 'Who is the Creator of Eva?';
    console.log(`5. Retrieving memories matching query: "${query}"`);
    const matches = retrieveLongTerm(testChatJid, query);
    console.log('Matches found:', matches);
    if (matches.length === 0 || !matches[0].includes('Creator')) {
        throw new Error('Failed to retrieve the correct fact matching "Creator"!');
    }

    // 6. Test Summary
    console.log('6. Testing summaries...');
    const testSummaryText = 'We talked about coding and the creator of this assistant.';
    saveSummary(testChatJid, testSummaryText);
    const summary = loadSummary(testChatJid);
    console.log('Loaded Summary:', summary);
    if (summary.summary !== testSummaryText) {
        throw new Error('Summary text does not match!');
    }

    // 7. Cleanup
    clearAllMemory(testChatJid);
    console.log('7. Cleanup complete.');
    console.log('--- ALL MEMORY INTEGRITY TESTS PASSED SUCCESSFULLY! ---');
}

run().catch(err => {
    console.error('--- MEMORY CORE INTEGRITY TEST FAILED ---');
    console.error(err);
    process.exit(1);
});
