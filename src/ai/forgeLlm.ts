/**
 * Forge LLMs client (`@forge/llm`, manifest module `llm` with model family
 * `claude`). Requests stay on Atlassian's platform; no egress is declared.
 */
import { EXPLAIN_MODEL, type LlmClient } from './explain';

export function forgeLlm(model = EXPLAIN_MODEL): LlmClient {
  return {
    model,
    async complete(system, user) {
      // No temperature/top_p: newer models reject them.
      // Loaded on first use: the SDK reads the Forge runtime when imported. Eager = same bundle, no extra chunk.
      const { chat } = await import(/* webpackMode: "eager" */ '@forge/llm');
      const res = await chat({
        model,
        max_completion_tokens: 400,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      });
      const content = res.choices?.[0]?.message?.content;
      if (typeof content === 'string') return content;
      return (content ?? []).map((p) => p.text).join('');
    },
  };
}
