import Anthropic from "@anthropic-ai/sdk";
export class ClaudeRecommendationService {
    anthropic = null;
    model;
    timeoutMs;
    constructor() {
        const apiKey = process.env.ANTHROPIC_API_KEY;
        this.model = process.env.ANTHROPIC_MODEL || "claude-opus-5-5";
        this.timeoutMs = parseInt(process.env.CLAUDE_TIMEOUT_MS || "10000", 10);
        if (apiKey && apiKey.trim().length > 0) {
            this.anthropic = new Anthropic({ apiKey });
            console.log("Claude API client initialized for AI recommendations.");
        }
        else {
            console.log("No ANTHROPIC_API_KEY found — system defaulting to deterministic recommendations.");
        }
    }
    /**
     * Generates task schedule explanation & recommendations.
     * Uses Anthropic Claude if key is provided and request succeeds within timeout;
     * otherwise falls back seamlessly to deterministic rule-based advice.
     */
    async getRecommendation(band, score, topTasks, sessionMinutes) {
        if (!this.anthropic) {
            return this.getDeterministicFallback(band, score, topTasks, sessionMinutes);
        }
        try {
            const prompt = `You are BioSync Planner, an intelligent academic productivity coach for an embedded biosensor student project.
You must NEVER claim to measure cognition, diagnose fatigue, or provide medical advice.
Your task is to explain the current task ranking based on experimental HRV/HR indicators.

Current State:
- Energy Band: ${band}
- Focus Score: ${score !== null ? `${score}/100` : "Unavailable"}
- Active Session Duration: ${Math.round(sessionMinutes)} minutes
- Top Ranked Tasks:
${topTasks.map((t) => `  * [Rank ${t.rank}] ${t.title} (Diff: ${t.difficulty}/5, Est: ${t.estimatedMinutes}m, Deadline: ${t.deadline}) -> Reason: ${t.reason}`).join("\n")}

Respond ONLY with a valid JSON object matching this schema:
{
  "advice": "Clear 2-sentence explanation of why the top task fits the current energy state",
  "suggestedAction": "1 concise action step for the student",
  "confidence": 0.95
}`;
            // Enforce timeout via Promise.race
            // Current models always think before answering, and thinking tokens count
            // toward max_tokens, so leave headroom beyond the short JSON reply.
            // Low effort keeps latency down for this small, time-boxed request.
            // output_config is cast because the pinned SDK predates its types.
            const apiCall = this.anthropic.messages.create({
                model: this.model,
                max_tokens: 2000,
                messages: [{ role: "user", content: prompt }],
                output_config: { effort: "low" },
            });
            const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error("Claude API request timed out")), this.timeoutMs));
            const response = await Promise.race([apiCall, timeoutPromise]);
            // The response may start with a thinking block, so read the text block.
            const textBlock = (response.content ?? []).find((b) => b.type === "text");
            const contentText = textBlock?.text || "";
            // Validate JSON response (tolerate a ```json fence around the object)
            const jsonStart = contentText.indexOf("{");
            const jsonEnd = contentText.lastIndexOf("}");
            const parsed = JSON.parse(jsonStart >= 0 && jsonEnd > jsonStart ? contentText.slice(jsonStart, jsonEnd + 1) : contentText);
            if (parsed.advice && parsed.suggestedAction) {
                return {
                    source: "ai",
                    advice: parsed.advice,
                    suggestedAction: parsed.suggestedAction,
                    confidence: typeof parsed.confidence === "number" ? parsed.confidence : 0.9,
                    timestamp: new Date().toISOString(),
                };
            }
            throw new Error("Invalid schema returned by Claude API");
        }
        catch (err) {
            console.warn(`[Claude Fallback] ${err.message}. Falling back to deterministic rules.`);
            return this.getDeterministicFallback(band, score, topTasks, sessionMinutes);
        }
    }
    /**
     * Deterministic rule-based fallback recommendation generator.
     */
    getDeterministicFallback(band, score, topTasks, sessionMinutes) {
        const topTask = topTasks[0];
        let advice = "";
        let suggestedAction = "";
        if (band === "HIGH") {
            advice = `Your experimental biometric indicators reflect strong baseline stability (${score ?? 75}/100). High energy bands are ideal for tackling demanding, high-difficulty technical tasks.`;
            suggestedAction = topTask
                ? `Begin working on "${topTask.title}" (${topTask.estimatedMinutes}m estimate).`
                : "Add a high-difficulty task to your planner.";
        }
        else if (band === "MEDIUM") {
            advice = `Biometric indicators show steady baseline energy (${score ?? 55}/100). Balanced for steady-state workflow and moderate technical tasks.`;
            suggestedAction = topTask
                ? `Focus on "${topTask.title}" for the next ${topTask.estimatedMinutes} minutes.`
                : "Select a medium-difficulty task to maintain progress.";
        }
        else if (band === "LOW") {
            advice = `Biometric indicators indicate lower HRV/HR baseline (${score ?? 40}/100). Prioritize lighter administrative or quick easy tasks to reduce fatigue build-up.`;
            suggestedAction = topTask
                ? `Complete light task "${topTask.title}" or take a short pause.`
                : "Switch to easy difficulty tasks.";
        }
        else if (band === "BREAK_SUGGESTED") {
            advice = `Continuous study effort (${Math.round(sessionMinutes)}m) or low experimental score (<35) suggests diminished returns. Rest recovers focus.`;
            suggestedAction = "Step away for a 10-15 minute physical break, stretch, and hydrate.";
        }
        else {
            advice = "Biometric signal unavailable or warming up. Tasks are currently ranked strictly by deadline urgency.";
            suggestedAction = topTask
                ? `Focus on nearest deadline: "${topTask.title}".`
                : "Create your first study task in the planner.";
        }
        return {
            source: "deterministic",
            advice,
            suggestedAction,
            confidence: 1.0,
            timestamp: new Date().toISOString(),
        };
    }
}
