// ==UserScript==
// @name        Gemini Save Conversations
// @namespace   Cappiebara
// @description Save Gemini conversations to PDF
// @match       https://gemini.google.com/*
// @version     0.1.0
// @author      Cappie
// @grant       none
// @license     CAL-1.0
// @run-at      document-idle
// ==/UserScript==
(() => {
    'use strict';

    async function scrollToTopAndWait(opts = {}) {
        const {
            loadWaitTimeout = 2e3,
            maxTotalTime = 3e4,
            maxScrollAttempts = 100
        } = opts;

        return new Promise(async (resolve, reject) => {
            let scroller;
            try {
                scroller = getScrollHost();
                if (!scroller) {
                    throw new Error('Scroll container returned null.');
                }

                const scrollElement = scroller === document.documentElement ? document.body : scroller;
                if (scrollElement.scrollHeight <= scrollElement.clientHeight) {
                    resolve();
                    return;
                }
            } catch (error) {
                reject(new Error('Scroll container lookup failed. Cannot scroll.'));
                return;
            }

            const startTime = Date.now();
            let attempts = 0;
            const wait = (ms) => new Promise(r => setTimeout(r, ms));
            const scrollTarget = scroller === document.documentElement ? window : scroller;

            while (attempts < maxScrollAttempts) {
                if (Date.now() - startTime > maxTotalTime) {
                    reject(new Error(`Scroll process timed out after ${maxTotalTime}ms.`));
                    return;
                }

                const initialMessageCount = scroller.querySelectorAll('div.conversation-container').length;
                const initialScrollTop = scrollTarget === window ? window.scrollY : scrollTarget.scrollTop;

                if (initialScrollTop === 0 && attempts > 0) {
                    await wait(loadWaitTimeout);
                    const finalMessageCount = scroller.querySelectorAll('div.conversation-container').length;
                    if (finalMessageCount === initialMessageCount) {
                        resolve();
                        return;
                    }
                }

                if (scrollTarget === window) {
                    window.scrollTo(0, 0);
                } else {
                    scrollTarget.scrollTop = 0;
                    scrollTarget.dispatchEvent(new Event('scroll'));
                }

                let newMessagesLoaded = false;
                const waitStartTime = Date.now();

                while (Date.now() - waitStartTime < loadWaitTimeout) {
                    const currentMessageCount = scroller.querySelectorAll('div.conversation-container').length;
                    if (currentMessageCount > initialMessageCount) {
                        newMessagesLoaded = true;
                        break;
                    }
                    await wait(100);
                }

                if (!newMessagesLoaded) {
                    const currentScrollTop = scrollTarget === window ? window.scrollY : scrollTarget.scrollTop;
                    if (currentScrollTop === 0) {
                        resolve();
                        return;
                    }
                }

                attempts++;
                await wait(50);
            }
            resolve();
        });
    }

    function getScrollHost() {
        let scroller = document.querySelector('#chat-history[data-test-id="chat-history-container"]');
        if (scroller) return scroller;

        scroller = document.querySelector('infinite-scroller.chat-history');
        if (scroller) return scroller;

        scroller = document.querySelector('.chat-history-scroll-container');
        if (scroller) return scroller;

        const mainArea = document.querySelector('main .conversation-area');
        if (mainArea) {
            const potentialScrollers = mainArea.querySelectorAll('div');
            for (const div of potentialScrollers) {
                const style = window.getComputedStyle(div);
                if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && div.clientHeight > 300) {
                    return div;
                }
            }
        }

        scroller = document.querySelector('infinite-scroller');
        return scroller || document.documentElement;
    }

    function extractConversationElements() {
        const conversation = [];
        let scroller;

        try {
            scroller = getScrollHost();
            if (!scroller) throw new Error('Scroller element not found.');
        } catch (error) {
            return conversation;
        }

        const conversationContainers = scroller.querySelectorAll('div.conversation-container');

        conversationContainers.forEach(container => {
            const userQueryContent = container.querySelector('user-query, user-query-content');
            const messageContent = container.querySelector('message-content');

            let questionHTML = '';
            const userTextElements = userQueryContent?.querySelectorAll('.query-text-line');

            if (userTextElements && userTextElements.length > 0) {
                questionHTML = Array.from(userTextElements).map(el => el.innerHTML.trim()).join(' ');
            } else if (userQueryContent) {
                const clone = userQueryContent.cloneNode(true);
                clone.querySelectorAll('mat-icon, .icon-button').forEach(el => el.remove());
                questionHTML = clone.innerHTML.trim();
            }

            let answerHTML = '';
            const geminiOutputElement = messageContent?.querySelector('.markdown-main-panel, .output-content .markdown, .output-content');

            if (geminiOutputElement) {
                answerHTML = geminiOutputElement.innerHTML.trim();
            } else if (messageContent) {
                const clone = messageContent.cloneNode(true);
                clone.querySelectorAll('message-actions, mat-icon-button, .icon-button, response-actions').forEach(el => el.remove());
                answerHTML = clone.innerHTML.trim();
            }

            if (questionHTML || answerHTML) {
                const tempDivQ = document.createElement('div');
                tempDivQ.innerHTML = questionHTML;

                const tempDivA = document.createElement('div');
                tempDivA.innerHTML = answerHTML;

                conversation.push({
                    question: tempDivQ.innerHTML || null,
                    answer: tempDivA.innerHTML || null
                });
            }
        });

        return conversation;
    }

    function generatePDFViaPrint(conversationData) {
        return new Promise((resolve, reject) => {
            try {
                const theme = document.body.classList.contains('dark-theme') ? 'dark' : 'light';
                fallbackPrintOverlay(conversationData, theme).then(resolve).catch(reject);
            } catch (e) {
                reject(e);
            }
        });
    }

    function fallbackPrintOverlay(conversationData, theme) {
        return new Promise((resolve, reject) => {
            try {
                const isDarkMode = theme === 'dark';
                const overlayId = 'gemini-print-overlay';
                const existing = document.getElementById(overlayId);

                if (existing) {
                    existing.remove();
                }

                const overlay = document.createElement('div');
                overlay.id = overlayId;
                Object.assign(overlay.style, {
                    position: 'fixed',
                    left: '0',
                    top: '0',
                    right: '0',
                    bottom: '0',
                    zIndex: '2147483647',
                    background: isDarkMode ? '#131314' : '#ffffff',
                    color: isDarkMode ? '#e8eaed' : '#1f1f1f',
                    overflow: 'auto'
                });

                const style = document.createElement('style');
                style.textContent = `
                    /* Print isolation: show only our overlay when printing */
                    @media print {
                        html, body {
                            height: auto !important;
                            overflow: visible !important;
                            -webkit-print-color-adjust: exact;
                            print-color-adjust: exact;
                        }
                        /* Remove other elements from flow entirely so overlay starts at top and paginates */
                        body > *:not(#${overlayId}) {
                            display: none !important;
                        }
                        #${overlayId} {
                            position: static !important;
                            overflow: visible !important;
                            height: auto !important;
                            width: auto !important;
                            display: block !important;
                        }
                        #${overlayId} .wrapper {
                            overflow: visible !important;
                        }
                    }
                    #${overlayId} .wrapper {
                        max-width: 800px;
                        margin: 0 auto;
                        padding: 20px;
                        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
                        line-height: 1.4;
                    }
                    #${overlayId} .export-header h1 {
                        font-size: 16pt;
                        font-weight: 500;
                        margin: 0 0 4px 0;
                    }
                    #${overlayId} .export-header .timestamp {
                        font-size: 8pt;
                        font-style: italic;
                        opacity: 0.85;
                        margin-bottom: 16px;
                    }
                    #${overlayId} .export-header hr {
                        border: none;
                        border-top: 1px solid ${isDarkMode ? '#282829' : 'rgba(0,0,0,0.15)'};
                        margin-bottom: 16px;
                    }
                    #${overlayId} .message-pair {
                        border: 1px solid ${isDarkMode ? '#282829' : 'rgba(0,0,0,0.15)'};
                        border-radius: 8px;
                        overflow: hidden;
                        margin-bottom: 16px;
                        page-break-inside: avoid;
                        break-inside: avoid-page;
                    }
                    #${overlayId} .message-part {
                        padding: 8px;
                        page-break-inside: auto;
                    }
                    #${overlayId} .message-part.question {
                        background: ${isDarkMode ? 'rgba(255,255,255,0.03)' : '#f7f7f7'};
                    }
                    #${overlayId} .message-part.answer {
                        background: ${isDarkMode ? '#131314' : '#ffffff'};
                    }
                    #${overlayId} .speaker-label {
                        font-size: 10pt;
                        font-weight: bold;
                        margin: 0 0 4px 0;
                    }
                    #${overlayId} .content {
                        font-size: 10pt;
                        word-wrap: break-word;
                    }
                    #${overlayId} .content * {
                        max-width: 100%;
                        box-sizing: border-box;
                    }
                    #${overlayId} .content p {
                        margin: 0.5em 0;
                    }
                    #${overlayId} .content ul, #${overlayId} .content ol {
                        padding-left: 25px;
                        margin: 0.5em 0;
                    }
                    #${overlayId} .content li {
                        margin-bottom: 5px;
                    }
                    #${overlayId} .content code {
                        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, 'Roboto Mono', monospace;
                        font-size: 0.9em;
                        background: ${isDarkMode ? '#202124' : 'rgba(0,0,0,0.06)'};
                        padding: 2px 4px;
                        border-radius: 3px;
                    }
                    #${overlayId} .content pre {
                        background: ${isDarkMode ? '#202124' : 'rgba(0,0,0,0.06)'};
                        padding: 10px 12px;
                        overflow-x: auto;
                        border-radius: 6px;
                    }
                    #${overlayId} a {
                        color: ${isDarkMode ? '#8ab4f8' : '#1a73e8'};
                        text-decoration: none;
                    }
                    #${overlayId} a:hover {
                        text-decoration: underline;
                    }
                    #${overlayId} table {
                        width: 100%;
                        border-collapse: collapse;
                        margin: 1em 0;
                    }
                    #${overlayId} th, #${overlayId} td {
                        border: 1px solid ${isDarkMode ? '#282829' : 'rgba(0,0,0,0.15)'};
                        padding: 8px 10px;
                        text-align: left;
                    }
                    #${overlayId} th {
                        background: ${isDarkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'};
                    }
                    /* KaTeX adjustments if CSS is present */
                    #${overlayId} .katex-display {
                        display: block;
                        text-align: center;
                        margin: 1em 0;
                        page-break-inside: avoid;
                        break-inside: avoid-page;
                    }
                    #${overlayId} .katex {
                        font-size: 1.1em;
                        color: inherit;
                    }
                    #${overlayId} .content pre,
                    #${overlayId} table,
                    #${overlayId} tr {
                        page-break-inside: avoid;
                        break-inside: avoid-page;
                    }
                    #${overlayId} .enable-luminous-code-block .code-block {
                        margin: 16px -16px 16px 0 !important;
                    }
                `;
                overlay.appendChild(style);

                const wrapper = document.createElement('div');
                wrapper.className = 'wrapper';

                const header = document.createElement('div');
                header.className = 'export-header';

                const h1 = document.createElement('h1');
                h1.textContent = 'Gemini Conversation';

                const ts = document.createElement('p');
                ts.className = 'timestamp';
                ts.textContent = `Exported on: ${new Date().toLocaleString()}`;

                const hr = document.createElement('hr');

                header.appendChild(h1);
                header.appendChild(ts);
                header.appendChild(hr);
                wrapper.appendChild(header);

                const cleanAndProcess = (html) => {
                    if (!html) return '';
                    try {
                        let processed = html;
                        if (window.mathProcessor && window.mathProcessor.isKaTeXAvailable()) {
                            processed = window.mathProcessor.processMathContent(processed);
                        }
                        const temp = document.createElement('div');
                        temp.innerHTML = processed;

                        temp.querySelectorAll('sources-carousel-inline, sources-carousel, source-footnote').forEach(el => el.remove());
                        temp.querySelectorAll('[jslog]').forEach(el => el.removeAttribute('jslog'));

                        return temp.innerHTML;
                    } catch (e) {
                        return html;
                    }
                };

                (conversationData || []).forEach(item => {
                    const pair = document.createElement('div');
                    pair.className = 'message-pair';

                    if (item.question) {
                        const q = document.createElement('div');
                        q.className = 'message-part question';

                        const l = document.createElement('p');
                        l.className = 'speaker-label';
                        l.innerHTML = '<strong>User</strong>';

                        const c = document.createElement('div');
                        c.className = 'content';
                        c.innerHTML = cleanAndProcess(item.question);

                        q.appendChild(l);
                        q.appendChild(c);
                        pair.appendChild(q);
                    }

                    if (item.answer) {
                        const a = document.createElement('div');
                        a.className = 'message-part answer';
                        if (item.question) {
                            a.style.borderTop = `1px solid ${isDarkMode ? '#282829' : 'rgba(0,0,0,0.15)'}`;
                        }

                        const l = document.createElement('p');
                        l.className = 'speaker-label';
                        l.innerHTML = '<strong>Gemini</strong>';

                        const c = document.createElement('div');
                        c.className = 'content';
                        c.innerHTML = cleanAndProcess(item.answer);

                        a.appendChild(l);
                        a.appendChild(c);
                        pair.appendChild(a);
                    }

                    wrapper.appendChild(pair);
                });

                overlay.appendChild(wrapper);
                document.body.appendChild(overlay);

                const afterPrint = () => {
                    window.removeEventListener('afterprint', afterPrint);
                    try {
                        overlay.remove();
                    } catch (_) { }
                    resolve();
                };

                window.addEventListener('afterprint', afterPrint, { once: true });
            } catch (e) {
                reject(e);
            }
        });
    }

    async function generatePDF(event) {
        event.preventDefault();

        try {
            await scrollToTopAndWait();
            const conversationData = extractConversationElements();

            if (!conversationData || conversationData.length === 0) {
                return;
            }

            await generatePDFViaPrint(conversationData);
        } catch (error) {
            console.error('Error exporting conversation:', error);
        }
    }

    function setupObserver() {
        const config = { childList: true, subtree: true };

        function handleMutations(_mutationsList, observerInstance) {
            if (document.title !== 'Google Gemini') {
                document.title = 'Google Gemini';
            }

            const button = document.querySelector('a[data-test-id="desktop-bard-activity-control"]');

            if (button && button.onclick !== generatePDF) {
                observer.disconnect();

                const newButton = button.cloneNode(true);
                newButton.onclick = generatePDF;
                newButton.querySelector('.gem-menu-item-label').innerText = 'Save as PDF';
                newButton.querySelector('mat-icon').setAttribute('fonticon', 'guided_learning');
                button.parentNode.replaceChild(newButton, button);

                observer.observe(document.body, config);
            }
        }

        const observer = new MutationObserver(handleMutations);
        observer.observe(document.body, config);

        handleMutations();
    }

    setupObserver();
})();
