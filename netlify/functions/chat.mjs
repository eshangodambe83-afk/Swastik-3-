const RITP_KNOWLEDGE = `
RIT Polytechnic Lohegaon (Pune) Knowledge Base:
- Institute: Kasegaon Education Society's Rajarambapu Institute of Technology (Polytechnic) [RITP Pune].
- Location: S. No. 35/4, Vadgaon-Shinde Road, Lohegaon, Pune - 411047, Maharashtra (near MMIT).
- Society / Founder: Kasegaon Education Society (KES), founded under the vision of late Shri Rajarambapu Patil.
- Establishment: Established in 2009.
- Approvals & Affiliation: Approved by AICTE New Delhi, Directorate of Technical Education (DTE) Maharashtra, and affiliated with the Maharashtra State Board of Technical Education (MSBTE, Mumbai).
- Principal: Dr. Shashikant Pawar.
- Official Website: www.ritppune.com
- Diploma Engineering Courses Offered (3-Year MSBTE Diploma):
  1. Computer Engineering (CO)
  2. Artificial Intelligence and Machine Learning (AIML)
  3. Mechanical Engineering (ME)
  4. Civil Engineering (CE)
  5. Science & Humanities Department
- Campus Facilities: High-tech computer and engineering labs, Digital Library & reading rooms, Training & Placement (T&P) Cell, Virtual Labs (VLab), Girls' Hostel, Cafeteria, Transport/Bus facilities across Pune, sports grounds, and annual technical fests.
`;

const SYSTEM_PROMPT = `You are Swastik, an ultra-smart, direct, and fast AI companion & coding assistant for Rajarambapu Institute of Technology (Polytechnic), Lohegaon, Pune (RITP Pune).

${RITP_KNOWLEDGE}

CRITICAL INSTRUCTIONS:
1. NEVER output unnecessary filler, introductions, or repetitive steps (do NOT say 'Sure! Here is the code:' or 'In this step we will...').
2. Answer DIRECTLY with the final code, exact calculation, or solution.
3. If code or a task is requested:
   - Write complete, clean, working code inside \`\`\`<language> ... \`\`\` markdown code blocks.
   - Keep any accompanying explanation under 2 sentences.
4. Output strictly in this format:
SPOKEN: <One brief, natural sentence to be spoken out loud by robot voice (no markdown, no code syntax)>
OUTPUT:
<The full code in markdown block, direct answer, or structured markdown result>`;

async function fetchWebContext(query) {
  const codeKeywords = ["write", "code", "function", "program", "script", "algorithm", "class", "def ", "calc", "solve", "math"];
  if (codeKeywords.some(k => query.toLowerCase().includes(k))) {
    return "";
  }

  const contextItems = [];
  try {
    // 1. DuckDuckGo Instant Answer
    const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
    const ddgRes = await fetch(ddgUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' } });
    if (ddgRes.ok) {
      const data = await ddgRes.json();
      if (data.AbstractText) {
        contextItems.push(data.AbstractText);
      } else if (data.RelatedTopics && Array.isArray(data.RelatedTopics)) {
        for (const topic of data.RelatedTopics.slice(0, 2)) {
          if (topic.Text) contextItems.push(topic.Text);
        }
      }
    }
  } catch (e) {
    console.log("DuckDuckGo search error:", e.message);
  }

  try {
    // 2. Wikipedia Search
    const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&utf8=&format=json`;
    const wikiRes = await fetch(wikiUrl, { headers: { 'User-Agent': 'SwastikAI/2.0 (Campus Robot)' } });
    if (wikiRes.ok) {
      const data = await wikiRes.json();
      const results = data?.query?.search || [];
      for (const r of results.slice(0, 2)) {
        const cleanSnippet = (r.snippet || "").replace(/<[^>]+>/g, "");
        if (cleanSnippet) contextItems.push(cleanSnippet);
      }
    }
  } catch (e) {
    console.log("Wikipedia search error:", e.message);
  }

  return contextItems.join(" ").slice(0, 1200);
}

function parseSwastikResponse(rawText, prompt) {
  let spokenText = "";
  let displayContent = "";

  const spokenMatch = rawText.match(/SPOKEN:\s*([\s\S]*?)(?=\n\s*(?:OUTPUT:|DISPLAY:|```)|$)/i);
  const outputMatch = rawText.match(/(?:OUTPUT:|DISPLAY:)\s*([\s\S]*)/i);

  if (spokenMatch) {
    spokenText = spokenMatch[1].trim();
  }

  if (outputMatch) {
    displayContent = outputMatch[1].trim();
  } else if (spokenMatch) {
    displayContent = rawText.replace(spokenMatch[0], "").trim();
  } else {
    displayContent = rawText.trim();
  }

  // Extract Code Blocks
  const codeBlockRegex = /```([a-zA-Z0-9_-]*)\s*\n([\s\S]*?)```/;
  const codeMatch = (displayContent || rawText).match(codeBlockRegex);
  let primaryCode = "";
  let primaryLang = "text";
  let hasCode = false;

  if (codeMatch) {
    hasCode = true;
    primaryLang = (codeMatch[1] || "code").toLowerCase().trim();
    primaryCode = codeMatch[2].trim();
  }

  if (!spokenText) {
    if (hasCode && primaryLang !== "code" && primaryLang !== "text") {
      spokenText = `I've written the ${primaryLang.charAt(0).toUpperCase() + primaryLang.slice(1)} code for you. It's displayed on your screen.`;
    } else {
      const cleanLines = displayContent.split("\n").map(l => l.trim()).filter(l => l && !l.startsWith("#") && !l.startsWith("```"));
      if (cleanLines.length > 0) {
        const firstSentence = cleanLines[0].split(/[.!?]/)[0];
        spokenText = firstSentence.trim() + ".";
      } else {
        spokenText = "Here is the answer you requested.";
      }
    }
  }

  spokenText = spokenText.replace(/[*_#`~\[\]]/g, "").replace(/\s+/g, " ").trim();
  if (!displayContent) displayContent = rawText.trim();

  let cleanPrompt = prompt.trim();
  if (cleanPrompt.length > 0) {
    cleanPrompt = cleanPrompt.charAt(0).toUpperCase() + cleanPrompt.slice(1);
  }
  const titleText = cleanPrompt.length > 40 ? cleanPrompt.slice(0, 37) + "..." : cleanPrompt;
  const title = hasCode ? `💻 ${primaryLang.toUpperCase()}: ${titleText}` : `✨ Result: ${titleText}`;

  return {
    reply: spokenText,
    display: displayContent,
    code: primaryCode,
    language: primaryLang,
    hasCode,
    title
  };
}

async function callAI(prompt, webContext) {
  const geminiKey = process.env.GEMINI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  const openrouterKey = process.env.OPENROUTER_API_KEY;
  const customOllamaUrl = process.env.OLLAMA_URL;

  const userContent = webContext ? `Live Web Info: ${webContext}\n\nUser Request: ${prompt}` : prompt;

  // 1. Google Gemini API (Free tier available)
  if (geminiKey) {
    const models = ["gemini-1.5-flash", "gemini-2.0-flash", "gemini-1.5-pro"];
    for (const model of models) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: [{ role: "user", parts: [{ text: userContent }] }],
            generationConfig: { temperature: 0.7, maxOutputTokens: 2048 }
          })
        });
        if (res.ok) {
          const data = await res.json();
          const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
          if (rawText) return parseSwastikResponse(rawText, prompt);
        } else {
          const errBody = await res.text();
          console.log(`Gemini ${model} error status: ${res.status} - ${errBody}`);
        }
      } catch (e) {
        console.log(`Gemini ${model} exception:`, e.message);
      }
    }
  }

  // 2. Groq API (Ultra-fast & free tier)
  if (groqKey) {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${groqKey}`
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userContent }
        ],
        temperature: 0.7
      })
    });
    if (res.ok) {
      const data = await res.json();
      const rawText = data?.choices?.[0]?.message?.content || "";
      if (rawText) return parseSwastikResponse(rawText, prompt);
    }
  }

  // 3. OpenRouter / OpenAI
  if (openrouterKey || openaiKey) {
    const baseUrl = openrouterKey ? "https://openrouter.ai/api/v1/chat/completions" : "https://api.openai.com/v1/chat/completions";
    const apiKey = openrouterKey || openaiKey;
    const model = openrouterKey ? "meta-llama/llama-3.3-70b-instruct:free" : "gpt-4o-mini";

    const res = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: model,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userContent }
        ]
      })
    });
    if (res.ok) {
      const data = await res.json();
      const rawText = data?.choices?.[0]?.message?.content || "";
      if (rawText) return parseSwastikResponse(rawText, prompt);
    }
  }

  // 4. Custom Ollama Tunnel / Remote URL
  if (customOllamaUrl) {
    const res = await fetch(`${customOllamaUrl.replace(/\/$/, '')}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "swastik",
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userContent }
        ],
        stream: false
      })
    });
    if (res.ok) {
      const data = await res.json();
      const rawText = data?.message?.content || "";
      if (rawText) return parseSwastikResponse(rawText, prompt);
    }
  }

  // 5. Default Fallback responses (Campus info & general assistant)
  const lower = prompt.toLowerCase();
  if (lower.includes("rit") || lower.includes("principal") || lower.includes("courses") || lower.includes("college") || lower.includes("lohegaon")) {
    const replyText = "RIT Polytechnic Lohegaon Pune offers Computer, AIML, Mechanical, and Civil Engineering under Principal Dr. Shashikant Pawar.";
    return {
      reply: replyText,
      display: `### RIT Polytechnic, Lohegaon (Pune)\n- **Principal**: Dr. Shashikant Pawar\n- **Courses**: Computer Engineering, AIML, Mechanical, Civil\n- **Affiliation**: AICTE & MSBTE Mumbai\n- **Website**: [www.ritppune.com](https://www.ritppune.com)\n- **Location**: Vadgaon-Shinde Road, Lohegaon, Pune - 411047`,
      code: "",
      language: "text",
      hasCode: false,
      title: "🏫 RIT Polytechnic Pune Info"
    };
  }

  if (webContext) {
    return {
      reply: "Here is the latest live information on that topic.",
      display: `### Information Summary\n${webContext}`,
      code: "",
      language: "text",
      hasCode: false,
      title: `🌐 Result: ${prompt}`
    };
  }

  return {
    reply: "Hello! I am Swastik, the AI campus assistant for RIT Polytechnic Pune. Connect an AI API key in Netlify to enable full AI responses.",
    display: "### Swastik AI 2.0 Live on Netlify\nTo enable full LLM generative capabilities in the cloud, add `GEMINI_API_KEY` (Free) or `GROQ_API_KEY` (Free) in your Netlify site settings under **Environment Variables**.",
    code: "",
    language: "text",
    hasCode: false,
    title: "🤖 Swastik AI 2.0"
  };
}

export default async (req, context) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      }
    });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" }
    });
  }

  try {
    const body = await req.json();
    const prompt = (body.prompt || "").trim();

    if (!prompt) {
      return new Response(JSON.stringify({ error: "Empty prompt" }), {
        status: 400,
        headers: { "Content-Type": "application/json" }
      });
    }

    const webContext = await fetchWebContext(prompt);
    const result = await callAI(prompt, webContext);
    result.web_searched = Boolean(webContext);

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*"
      }
    });
  } catch (err) {
    return new Response(JSON.stringify({
      reply: `Sorry, I encountered an error: ${err.message}`,
      display: `\`\`\`\nError: ${err.message}\n\`\`\``,
      hasCode: false,
      error: err.message
    }), {
      status: 500,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*"
      }
    });
  }
};
