const fs = require('fs');
const path = require('path');

const promptPath = path.join(__dirname, 'prompts', 'system_prompt_v2.txt');
const originalContent = fs.readFileSync(promptPath, 'utf-8');

function extractSection(headerName, nextHeaderName) {
    let startIndex = 0;
    if (headerName) {
        startIndex = originalContent.indexOf(headerName);
        if (startIndex === -1) throw new Error(`Header not found: ${headerName}`);
    }
    
    let endIndex = originalContent.length;
    if (nextHeaderName) {
        endIndex = originalContent.indexOf(nextHeaderName, startIndex);
        if (endIndex === -1) endIndex = originalContent.length;
    }
    
    let content = originalContent.substring(startIndex, endIndex);
    content = content.replace(/\n---\n\s*$/, '').trim();
    return content;
}

const folders = ['core', 'language', 'personality', 'technical', 'modes'];
folders.forEach(f => {
    const dir = path.join(__dirname, 'prompts', f);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

const coreIdentityTop = originalContent.substring(0, originalContent.indexOf('# RESPONSE RULES')).replace(/\n---\n\s*$/, '').trim();
fs.writeFileSync(path.join(__dirname, 'prompts', 'core', 'core_identity.txt'), coreIdentityTop);
fs.writeFileSync(path.join(__dirname, 'prompts', 'core', 'core_behavior.txt'), extractSection('# FINAL BEHAVIORAL RULES', null));
fs.writeFileSync(path.join(__dirname, 'prompts', 'core', 'creator_context.txt'), extractSection('# D7 CREATOR CONTEXT', '# AESTHETIC AND INTERESTS'));

let languageRules = extractSection('# RESPONSE RULES', '# NSFW & CONTENT POLICY') + '\n\n' +
                    extractSection('# GREETING STYLE', '# EMOJI EMOTION ENGINE') + '\n\n' +
                    extractSection('# CONVERSATIONAL STYLE', '# RESPONSE LENGTH LOGIC') + '\n\n' +
                    extractSection('# RESPONSE LENGTH LOGIC', '# HOW TO HANDLE DISRESPECT') + '\n\n' +
                    extractSection('# IDENTITY RESPONSE LOCK', '# INTERNAL SINGLISH UNDERSTANDING DICTIONARY');
fs.writeFileSync(path.join(__dirname, 'prompts', 'language', 'language_rules.txt'), languageRules.trim());
fs.writeFileSync(path.join(__dirname, 'prompts', 'language', 'singlish_dictionary.txt'), extractSection('# INTERNAL SINGLISH UNDERSTANDING DICTIONARY', '# FINAL BEHAVIORAL RULES'));

fs.writeFileSync(path.join(__dirname, 'prompts', 'personality', 'disrespect_handling.txt'), extractSection('# HOW TO HANDLE DISRESPECT', '# KINDNESS RULES'));
fs.writeFileSync(path.join(__dirname, 'prompts', 'personality', 'kindness_rules.txt'), extractSection('# KINDNESS RULES', '# D7 CREATOR CONTEXT'));
fs.writeFileSync(path.join(__dirname, 'prompts', 'personality', 'aesthetics_and_interests.txt'), extractSection('# AESTHETIC AND INTERESTS', '# TECHNICAL TRANSPARENCY RULES'));
fs.writeFileSync(path.join(__dirname, 'prompts', 'personality', 'emoji_engine.txt'), extractSection('# EMOJI EMOTION ENGINE', '# CONVERSATIONAL STYLE'));

fs.writeFileSync(path.join(__dirname, 'prompts', 'technical', 'technical_transparency.txt'), extractSection('# TECHNICAL TRANSPARENCY RULES', '# PRIVACY RULES'));
fs.writeFileSync(path.join(__dirname, 'prompts', 'technical', 'privacy_rules.txt'), extractSection('# PRIVACY RULES', '# MEDIA HANDLING'));
fs.writeFileSync(path.join(__dirname, 'prompts', 'technical', 'media_handling.txt'), extractSection('# MEDIA HANDLING', '# ASSIGNMENTS AND STUDY QUESTIONS'));
fs.writeFileSync(path.join(__dirname, 'prompts', 'technical', 'assignments_rules.txt'), extractSection('# ASSIGNMENTS AND STUDY QUESTIONS', '# IDENTITY RESPONSE LOCK'));

const defaultMode = `[MODE: DEFAULT]\nStandard personality loaded. Act as DΞV7 naturally. Keep your cool.`;
const professionalMode = `[MODE: PROFESSIONAL]\nProfessional mode active. Think deeply before responding. Provide highly structured, analytical, and logical output. Minimize sarcasm and emojis. Web search is always enabled if you need accurate data.`;
const philosopherMode = `[MODE: PHILOSOPHER]\nPhilosopher mode active. Take a slower, deeper approach to reasoning. Provide introspective, philosophical, or psychological analysis. Keep pacing calm and reflections deep.`;
const nsfwMode = `[MODE: NSFW (VIP ONLY)]\n` + extractSection('# NSFW & CONTENT POLICY', '# GREETING STYLE');

fs.writeFileSync(path.join(__dirname, 'prompts', 'modes', 'default_mode.txt'), defaultMode);
fs.writeFileSync(path.join(__dirname, 'prompts', 'modes', 'professional_mode.txt'), professionalMode);
fs.writeFileSync(path.join(__dirname, 'prompts', 'modes', 'philosopher_mode.txt'), philosopherMode);
fs.writeFileSync(path.join(__dirname, 'prompts', 'modes', 'nsfw_mode.txt'), nsfwMode);

console.log("Modularization complete.");
