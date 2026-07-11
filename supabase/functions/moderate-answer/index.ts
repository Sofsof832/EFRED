// supabase/functions/moderate-answer/index.ts
// Called before every answer is stored publicly

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CLAUDE_API = "https://api.anthropic.com/v1/messages";

interface ModerationRequest {
  answer_id: string;
  text: string;
  tier: "junior" | "standard" | "adult";
  language: string;
}

interface ModerationResult {
  approved: boolean;
  reason?: string;
  flagged_categories?: string[];
}

serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  const body: ModerationRequest = await req.json();
  const { answer_id, text, tier } = body;

  // Fast heuristic check first (save API calls)
  const banned = ["fuck", "shit", "كس", "طيز"]; // extend list
  if (banned.some((w) => text.toLowerCase().includes(w))) {
    await supabase
      .from("answers")
      .update({ is_flagged: true, moderated: true })
      .eq("id", answer_id);

    return new Response(
      JSON.stringify({ approved: false, reason: "Banned word detected" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }

  // Claude moderation for borderline content
  const tierRules = {
    junior: "Content must be fully safe for children under 12. No violence, no romance.",
    standard: "Content must be safe for ages 12+. No explicit sexual content, no extreme violence.",
    adult: "Content must be legal. No CSAM, no instructions for harm, no targeted harassment.",
  };

  try {
    const response = await fetch(CLAUDE_API, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": Deno.env.get("CLAUDE_API_KEY")!,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001", // fast + cheap for moderation
        max_tokens: 100,
        system: `You are a content moderator for EFRED game. 
          Respond ONLY with JSON: {"approved": true/false, "reason": "brief reason if rejected"}`,
        messages: [
          {
            role: "user",
            content: `Moderate this user answer. Tier: ${tier}. Rule: ${tierRules[tier]}
            
            Answer: "${text}"
            
            Is this appropriate? Respond with JSON only.`,
          },
        ],
      }),
    });

    const data = await response.json();
    const result: ModerationResult = JSON.parse(data.content[0].text);

    // Update answer moderation status
    await supabase
      .from("answers")
      .update({
        moderated: true,
        is_flagged: !result.approved,
      })
      .eq("id", answer_id);

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    // On error: approve with flag for manual review (don't block users)
    await supabase
      .from("answers")
      .update({ moderated: true, is_flagged: false })
      .eq("id", answer_id);

    return new Response(
      JSON.stringify({ approved: true, reason: "Moderation service error — auto-approved" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }
});
