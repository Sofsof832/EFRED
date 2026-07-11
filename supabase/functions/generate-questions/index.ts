// supabase/functions/generate-questions/index.ts
// Edge Function: Generate EFRED questions via Claude API
// Called by cron job daily at 00:00 UAE time

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CLAUDE_API = "https://api.anthropic.com/v1/messages";

const SYSTEM_PROMPT = `You are a creative question writer for EFRED (إفرض), 
a mobile game inspired by the Arabic song "Efred Masalan" by Hakim.
You write "Was wäre wenn?" (What if?) questions that trigger real emotions:
humor, sadness, joy, and empathy.

Rules:
- Max 15 words per question
- Never offensive, illegal, or harmful
- Culturally sensitive for Arab and German audiences  
- Each question must work in both cultures
- Output ONLY valid JSON, no markdown`;

interface QuestionOutput {
  text_de: string;
  text_ar: string;
  category: string;
  tier: "junior" | "standard" | "adult";
}

serve(async (req: Request) => {
  // Verify internal cron secret
  const authHeader = req.headers.get("Authorization");
  if (authHeader !== `Bearer ${Deno.env.get("CRON_SECRET")}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  try {
    // Generate questions for each tier
    const tiers: Array<{ tier: string; count: number; prompt: string }> = [
      {
        tier: "junior",
        count: 5,
        prompt: `Generate ${5} questions for children (6-12 years). 
          Topics: animals, superpowers, fantasy, nature.
          Example: "Was wäre wenn du fliegen könntest?"`,
      },
      {
        tier: "standard",
        count: 10,
        prompt: `Generate ${10} questions for everyone (12+ years).
          Topics: technology, daily life, sports, history, culture.
          Include some about: Dubai, Arab culture, European culture.
          Example: "Was wäre wenn du für einen Tag unsichtbar wärst?"`,
      },
      {
        tier: "adult",
        count: 5,
        prompt: `Generate ${5} provocative but legal questions for adults.
          Bold, philosophical, challenging assumptions.
          Never sexual or illegal.
          Example: "Was wäre wenn Geld nicht existierte?"`,
      },
    ];

    const allQuestions: QuestionOutput[] = [];

    for (const config of tiers) {
      const response = await fetch(CLAUDE_API, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": Deno.env.get("CLAUDE_API_KEY")!,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 2000,
          system: SYSTEM_PROMPT,
          messages: [
            {
              role: "user",
              content: `${config.prompt}
              
              Return a JSON array of objects with this exact structure:
              [
                {
                  "text_de": "German question here",
                  "text_ar": "Arabic question here", 
                  "category": "one of: general|sport|history|tech|culture|philosophy",
                  "tier": "${config.tier}"
                }
              ]
              
              Return ONLY the JSON array. Nothing else.`,
            },
          ],
        }),
      });

      const data = await response.json();
      const content = data.content[0].text.trim();

      // Parse Claude's JSON response
      const questions: QuestionOutput[] = JSON.parse(content);
      allQuestions.push(...questions);
    }

    // Insert to database
    const { error } = await supabase.from("questions").insert(
      allQuestions.map((q) => ({
        ...q,
        ai_generated: true,
        is_active: true,
      }))
    );

    if (error) throw error;

    // Set one standard question as daily
    const { data: dailyQ } = await supabase
      .from("questions")
      .select("id")
      .eq("tier", "standard")
      .eq("is_daily", false)
      .order("created_at", { ascending: false })
      .limit(1)
      .single();

    if (dailyQ) {
      await supabase
        .from("questions")
        .update({ is_daily: true, daily_date: new Date().toISOString().split("T")[0] })
        .eq("id", dailyQ.id);
    }

    return new Response(
      JSON.stringify({
        success: true,
        generated: allQuestions.length,
      }),
      { headers: { "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Question generation failed:", error);
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});
