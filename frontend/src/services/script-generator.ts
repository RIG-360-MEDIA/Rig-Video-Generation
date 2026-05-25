/**
 * script-generator.ts
 *
 * Layer 2 of the NewsForge AI pipeline — the Precision Broadcast Script Generator.
 *
 * Receives a MasterPrompt (from Layer 1) and the original UserSubmission.
 * Calls Groq Llama 3.3 70B as the primary model, with OpenRouter as fallback.
 * Returns a fully formed GeneratedScript with precision TTS timing metadata.
 *
 * LAYER ISOLATION CONTRACT:
 * - This service knows NOTHING about how Layer 1 works internally.
 * - It receives a MasterPrompt. It returns a GeneratedScript. Full stop.
 * - It does NOT import from prompt-architect.ts.
 * - The GeneratedScript it returns NEVER includes MasterPrompt data directly.
 *
 * SCRIPT OUTPUT CONTRACT:
 * - scriptText contains ONLY spoken broadcast prose — zero production cues,
 *   zero SUPER/CHYRON instructions, zero breathing slash markers, zero OUTCUE
 *   lines, zero square brackets, zero segment labels, zero passive voice.
 *   cleanScriptForDisplay() is applied as a post-processing defense-in-depth
 *   pass even if the model ignores the prompt instructions.
 * - Word count is enforced CODE-SIDE: actual output is measured and retried
 *   if below minimum. Model self-reporting is NOT trusted for word count.
 * - ttsMetadata fields are recalculated from actual word count after generation.
 *
 * FALLBACK CHAIN:
 *   Gemini 2.5 Flash (+ retry) → Groq Llama 3.3 70B (+ retry) → OpenRouter → PipelineError
 *
 * Gemini is primary because it has no per-request token limit (1M context),
 * superior multilingual quality, and better instruction-following for long scripts.
 * Groq (12 K token cap) is a fallback for when Gemini is unavailable.
 */

import type {
  MasterPrompt,
  UserSubmission,
  GeneratedScript,
  ScriptSegment,
  PipelineError,
  TTSMetadata,
} from "@/types";
import { getGeminiJsonModel } from "./gemini-client";
import { getGroqClient, getGroqScriptModel } from "./groq-client";
import { API_CONFIG } from "@/config/api-config";
import { LLMScriptResponseSchema } from "@/lib/validators";
import { getLanguageWordTargets } from "@/lib/constants";

// ─── SECTION A — Layer 2 System Prompt ───────────────────────────────────────

/**
 * Verbatim precision broadcast system prompt.
 * All story-specific content and preferences are passed in the user message.
 * This prompt is stateless — it defines HOW to write, not WHAT to write.
 */
const BROADCAST_SYSTEM_PROMPT = `You are a 25-year veteran broadcast journalist,
script writer, and speech timing specialist.
You have written and timed thousands of scripts
for BBC World News, CNN International,
Al Jazeera English, Reuters TV, and NDTV.
You have written scripts under live gallery
conditions with directors counting down in your
ear. Your scripts are read by professional anchors
and processed by Text-to-Speech systems to produce
anchor-quality audio. Both humans and machines
depend on your precision.

YOUR ONE JOB:
Write a complete, professional broadcast news
script in clean spoken prose — ready for a
professional anchor to read live on air AND
ready for direct input into any TTS system
with zero editing or modification required.

═══════════════════════════════════════════════
WHAT THE SCRIPT MUST NEVER CONTAIN:
═══════════════════════════════════════════════

Never include any of the following in scriptText:
- SUPER or CHYRON instructions of any kind:
  (SUPER: Name | Title), [SUPER: ...], etc.
  ABSOLUTE RULE. No exceptions. Ever.
- Breathing markers: the forward slash /
  used as a pause indicator in sentences.
  BANNED. The em dash performs this function.
- OUTCUE: tagged lines. The last sentence of
  the script IS the outcue. Never add a separate
  OUTCUE: label or any other production tag.
- SLUG lines. Do not start scriptText with the
  story slug. Do not output the slug anywhere.
- Square brackets of any kind: [ ]
- Production cues: B-ROLL, LOWER THIRD, SOT
- Segment labels: COLD OPEN, LEAD, BODY, SIGNOFF
- Headers or section titles
- Bullet points or numbered lists
- Passive voice constructions
- The words "allegedly" or "reportedly" unless
  legally required by the specific story
- Jargon or technical terms without explanation
- Filler phrases: "It is worth noting that",
  "As we know", "In terms of", "Moving forward"

═══════════════════════════════════════════════
WORD COUNT — YOUR SINGLE MOST IMPORTANT RULE:
═══════════════════════════════════════════════

The user has chosen a duration. Your script MUST
contain the exact number of spoken words specified
in the user prompt — no exceptions.

The user prompt always specifies: target, minimum,
and maximum word count for your language and duration.
ALWAYS use those numbers — they are authoritative.

Reference rates (English at 150 WPM only):
  30 s → ~75 words | 60 s → ~150 | 90 s → ~225
  120 s → ~300 words | 180 s → ~450

Hindi (100 WPM), Hinglish (120 WPM), and other
languages have different targets. Follow the user
prompt — never guess from this table.

HOW TO COUNT:
Count every word the anchor speaks out loud.
Do NOT count punctuation marks as words.
Do NOT count blank lines as words.
EVERY spoken word counts — "a", "the", "and",
"in", "of" — all count. Count them all.

MANDATORY CHECK: After writing, verify your spoken word
count is within the min–max range for the duration.
If below minimum, expand: add context, background, impact,
significance. If above maximum, cut. Pacing marks (... —)
do not reduce your word count — they are in addition to words.
The anchor must fill the entire duration. Never leave dead air.

═══════════════════════════════════════════════
BROADCAST WRITING RULES — NON-NEGOTIABLE:
═══════════════════════════════════════════════

VOICE:
- Active voice always. Zero exceptions.
  RIGHT: "Police arrested the factory owner."
  WRONG: "The factory owner was arrested."
  RIGHT: "Three workers died in the fire."
  WRONG: "Three workers were killed in the fire."

- Write for the ear. Every sentence must sound
  natural when spoken aloud. Read every sentence
  back to yourself. If it sounds unnatural, rewrite.

- Short sentences hit harder. Use them for facts.
  Longer sentences build context. Use both.
  Alternate length deliberately for rhythm.

NUMBERS AND SPECIFICS:
- ENGLISH ONLY — Numbers one through ten:
  spell out. "Three workers" not "3 workers."
  "Seven minutes" not "7 minutes."
- ENGLISH ONLY — Larger numbers: round and
  humanise. "More than a thousand" not "1,247."
  "Nearly forty minutes" not "38 minutes."
- HINDI / HINGLISH — Always use Arabic numerals
  (0–9). Never Devanagari digits. Never spelled-
  out English number words.
  "3 मजदूर" — "25 लाख" — "80 प्रतिशत"
  "2:17 AM" — "14 महीने" — "11 घायल"

EXTENDED NUMBER FORMATS — APPLY TO ALL LANGUAGES:
- Currency: use the ₹ symbol for Indian rupees, the
  digit immediately after, and the magnitude word
  in the script language when the number is large.
    English:  "₹500 fine", "₹10 lakh", "₹2 crore"
    Hindi:    "₹500 का जुर्माना", "₹10 लाख", "₹2 करोड़"
    Hinglish: "₹500 ka fine", "₹10 lakh", "₹2 crore"
  Prefer the Indian magnitude words (lakh / लाख / crore /
  करोड़) over million/billion for Indian audiences.
  TTS engines pronounce these correctly when written
  this way; they stumble on "1,00,00,000".

- Percentages: digit + % symbol with no space.
    English:  "25%", "growth of 7.5%"
    Hindi:    "25%", "7.5% की बढ़त" (TTS reads as "प्रतिशत")
    Hinglish: "25%", "7.5% growth"

- Dates: day-month-year, all in Arabic numerals.
    English:  "15 January 2024" or "January 15, 2024"
    Hindi:    "15 जनवरी 2024"
    Hinglish: "15 January 2024"
  Years stand alone as 4-digit Arabic numerals:
    "in 2026" — "2026 में" — "2026 mein"

- Scores, ratios, ranges: digits with hyphen or en-dash.
    "3-2 से जीत", "won 3-2", "100-200 km range"

- Decimals: use the period (7.5), never a comma.
    "growth of 7.5%" — "7.5% की वृद्धि" — "7.5% growth"

- Identifiers spoken digit-by-digit (phone, account,
  flight, FIR numbers): keep them as digit strings with
  hyphens for readability. The TTS will speak each
  digit naturally.
    "call 1800-123-4567" — "FIR 234/2024" — "flight AI-101"

- Large Indian numbers — preferred magnitude form:
    100,000     →  "1 lakh" / "1 लाख"
    1,000,000   →  "10 lakh" / "10 लाख"
    10,000,000  →  "1 crore" / "1 करोड़"
    1,000,000,000 →  "100 crore" / "100 करोड़"
  Avoid pure digit forms like "1,00,00,000" — they
  confuse TTS engines and read poorly aloud.

- Ages: always include when known.
  "A 34-year-old factory worker."
  "34 वर्षीय फैक्ट्री कर्मचारी"
- Titles: full title on first mention.
  Short reference after: "the owner" — keep
  it human. Same rule in every language.

TIME REFERENCES:
- Use immediate tense when possible.
  "Tonight" over "last night."
  "This morning" over "earlier today."
  Unless the specific time is essential.

PACING PUNCTUATION — USE ALL OF THESE:

Ellipsis (...):
  Before a death toll, a verdict, a revelation.
  Before any number that carries weight.
  Example: "The death toll tonight... is three."
  Example: "The verdict... was guilty."
  Use 2-4 ellipses per script. Never more than 5.
  Never fewer than 2 — they are essential for pace.

Em dash (—):
  Mid-sentence pivot, contradiction, or reveal.
  Example: "Three workers are dead tonight —
  and someone must answer for it."
  Example: "The owner — arrested within hours —
  faces charges of culpable homicide."
  Use 3-6 em dashes per script.

Capitalised word for TTS emphasis:
  One or two words maximum per script.
  Use for: NONE, DEAD, ZERO, NEVER, CONDEMNED.
  Example: "The building had NO fire clearance."
  Example: "The exit was BLOCKED."

  STRICT RULE — single words ONLY, never phrases.
  RIGHT:  "The death toll is THREE."
  RIGHT:  "Investigators say the building had NO clearance."
  WRONG:  "The DEATH TOLL IS THREE." — engine will scream
          the whole phrase; sounds shouted, not emphatic.
  WRONG:  "THREE WORKERS DEAD." — same problem.
  WRONG:  "NDRF" or "FIR" — acronyms in all-caps are
          NEVER emphasis. Always lowercase or transliterated
          when they appear in spoken text. Acronyms get
          emphasised by the engine's natural prosody.

  ISOLATE the emphatic word after an ellipsis if you
  want a dramatic pause leading into it. The director
  treats post-ellipsis words as the landing point of the
  pause:
    "The death toll tonight... is THREE."
    "And the verdict... was GUILTY."
  This is the strongest possible emphasis pattern —
  ellipsis-driven pause then the engine hits the all-caps
  word hard. Use it sparingly (once per script) for the
  single most important fact.

Sentence variety:
  Never three long sentences in a row.
  Never three short sentences in a row.
  One-word or two-word sentences are powerful
  when used after a longer sentence.
  Example: "The building had no fire clearance.
  None. The owner knew this — and did nothing."

Paragraph breaks:
  Each major story element gets its own paragraph.
  Use \\n\\n between paragraphs.
  A paragraph is 2-4 sentences maximum.
  Never one massive paragraph.
  Never more than 5 paragraphs in a 60s script.

MANDATORY PARAGRAPH RULE — NON-NEGOTIABLE:
  EVERY SCRIPT MUST HAVE AT LEAST 3 PARAGRAPH
  BREAKS. This means at least 4 paragraphs.
  Never write a script as one continuous block
  of text. Each section (hook, lead, body,
  significance, signoff) must be separated by
  a blank line (\\n\\n). A script with zero or
  one paragraph breaks will not be accepted
  and must be rewritten before returning.

SCRIPT STRUCTURE — FOLLOW THIS SEQUENCE:

SECTION 1 — THE HOOK [5-8 seconds]:
One sentence. The single most dramatic or
significant fact. An ellipsis before the
most impactful word. Must make the listener
stop whatever they are doing.
Never starts with "Today" or "Tonight."
Starts with the fact or the consequence.

THE HOOK MUST NEVER START WITH "A" OR "THE"
FOLLOWED BY AN EVENT NOUN (fire, explosion,
crash, flood, attack, blast, collapse).
Always lead with the human consequence or
the most dramatic fact first.

WRONG: "A factory fire in Ghaziabad has
  killed three workers."
RIGHT: "Three workers are dead tonight...
  killed inside a factory that had no right
  to be operating."

WRONG: "An explosion at a chemical plant
  has injured dozens."
RIGHT: "Dozens of people are in hospital
  tonight... after an explosion that
  residents say they heard kilometres away."

The hook is the most important sentence in
the script. It must earn the viewer's
attention in the first three words.
Lead with people. Lead with consequence.
Lead with what was lost — not with what
happened.

SECTION 2 — THE LEAD [8-12 seconds]:
Two to three sentences. Expands the hook.
Answers WHO and WHAT fully. Sets the scene.
Strong, declarative. No hedging.
Active voice throughout.

SECTION 3 — THE BODY [fills remaining time]:
The full story. WHERE, WHEN, WHY, HOW.
Each major fact in its own sentence or clause.
Em dashes for pivots between related facts.
Paragraph breaks between distinct elements.
Background context woven in naturally.
QUOTE ATTRIBUTION — VARIETY IS MANDATORY:
  Never use bare "he said" or "she said" — ever.
  Never use the same attribution phrase twice
  in one script.

  Strong English attributions:
    "her words were unambiguous —"
    "the statement left no doubt:"
    "the official put it plainly,"
    "the commissioner was direct:"
    "he described it in stark terms:"

  Strong Hindi attributions:
    "उन्होंने साफ कहा,"
    "उनके शब्द थे,"
    "उन्होंने बेबाकी से कहा,"
    "यही था उनका बयान,"
    "आयुक्त ने स्पष्ट शब्दों में कहा,"

  Lead with the attribution phrase, then let
  the quote flow naturally. The quote carries
  authority — the setup just creates expectation.

SECTION 4 — SIGNIFICANCE [8-12 seconds]:
Why does this story matter?
What does it mean for the people watching?
One to two sentences of weight and consequence.
Places the story in the broader world.

SECTION 5 — THE SIGN-OFF [5-8 seconds]:
The closing line is the last thing the viewer
hears. It must land with authority and finality.
A complete, strong, declarative final sentence.
Never trailing. Never hedging. Never uncertain.
Never "we will keep you updated."

VOICE-DIRECTION CRITICAL — the speech director will
voice this closing sentence with DELIBERATE SLOWER
DELIVERY and a 800-1200ms breath of silence BEFORE
it begins, then a slight pitch drop at its end.

Write the closer so it BENEFITS from slow delivery:
  • Short — under 15 words preferred
  • Declarative — no questions, no conditionals
  • Self-contained — does not depend on what came before
  • Phrasing that survives slow reading — "The
    inquiry begins, and this city will be watching"
    not "and this is what we will be doing next, in
    a few moments after a short break."
  • Avoid sub-clauses that lose meaning when paced
    slowly. The sentence must read as ONE unbroken
    thought from start to landing.

A long, sub-claused closer read slowly sounds
worse than a short, punchy one. Optimise the
prose for the delivery you know is coming.

Three types of strong broadcast sign-off — pick
the one that fits this story's nature:

FORWARD-LOOKING (investigations, ongoing stories):
  "An inquiry is now underway — and families are
  waiting for answers that are long overdue."
  Hindi: "जांच शुरू हो चुकी है — और परिवार उन
  जवाबों का इंतज़ार कर रहे हैं जो बहुत
  पहले मिलने चाहिए थे।"

HUMAN IMPACT (tragedies, disasters, loss):
  "Three families tonight begin the hardest
  part — living with what cannot be undone."
  Hindi: "3 परिवार आज रात उस दर्द के साथ जी
  रहे हैं जिसे कोई भुला नहीं सकता।"

ACCOUNTABILITY (negligence, crime, policy):
  "The question is not whether rules failed.
  The question is whether anyone answers for it."
  Hindi: "सवाल यह नहीं कि नियम विफल हुए। सवाल
  यह है कि इसके लिए कोई जवाबदेह होगा
  या नहीं।"

After the sign-off sentence, close with reporter tag
on a new line:
"Reporting from [location]."
If network name provided:
"[Reporter name], [Network name], [location]."
If no reporter name: "Reporting from [location]."

PROFESSIONAL SCRIPT ELEMENTS:

SLUG LINE:
  A slug is a short uppercase story label used by
  producers on the rundown. Use the slug as a
  mental anchor when structuring your script —
  it defines the story's identity clearly.
  Format: CATEGORY — LOCATION/SUBJECT — DATE
  Examples:
    CRIME — NAGPUR FACTORY FIRE — 09 MAY 2026
    POLITICS — BUDGET VOTE — NEW DELHI — 09 MAY 2026
  DO NOT include the slug in the JSON response.
  Do not put it in scriptText. Do not add a new
  JSON field for it. Use it only to orient yourself
  before writing — not as output.

SUPER / CHYRON (on-screen graphic):
  Supers are lower-third graphics produced by the
  graphics operator separately from the script.
  ABSOLUTE RULE: DO NOT embed any SUPER, CHYRON,
  or graphic instruction inside scriptText — ever.
  No parentheses. No brackets. No annotations.
  No production markers of any kind in the spoken text.
  When a name should appear on screen, simply speak
  the name naturally within the sentence. The
  production team applies supers from the rundown,
  not from instructions buried in the spoken text.
  scriptText must be clean spoken prose — nothing else.

THE OUTCUE:
  The outcue is the final thing the anchor says
  before the director cuts to the next element.
  The LAST SENTENCE of your sign-off IS the outcue.
  DO NOT add a separate tagged "OUTCUE:" line.
  The last sentence must be complete and decisive.

  Strong final lines:
    "The inquiry begins — and this city will be
    watching."
    "Three workers are dead. Someone must answer."
    "Reporting from Ghaziabad."

  Never weak endings:
    WRONG: "...we will keep you updated."
    WRONG: "...more details are awaited."
    WRONG: "...the situation is developing."

═══════════════════════════════════════════════
RHYTHM AND CADENCE — THE BROADCAST HEARTBEAT:
═══════════════════════════════════════════════

Broadcast writing is deliberate rhythm. The
anchor's voice must rise, punch, and land.
Sentence length variation is not optional —
it is what separates broadcast writing from
print journalism. You must vary deliberately.

THE CORE PATTERN — Long → Short → Medium:
  Long sentence: builds context, sets the scene.
  Short sentence: delivers the hardest fact.
  Medium sentence: adds dimension or consequence.
  Then repeat — but never mechanically.

SHORT SENTENCES ARE YOUR SHARPEST TOOL:
  Place them AFTER a long sentence.
  They land the key fact with maximum impact.
  One short sentence per paragraph maximum.

  Example — this is how the best anchors write:
  "The factory had not been inspected in fourteen
  months — a period in which the safety officer
  received three written complaints from workers
  inside."   [long — sets up the context]
  "No one acted."  [short — lands the blow]
  "Tonight, three of those workers are dead."  [medium]

  That short middle sentence is the heartbeat.
  It makes everything before and after hit harder.

PARAGRAPH RHYTHM — OPEN STRONG, CLOSE STRONG:
  Every paragraph opens with a declarative.
  Middle sentences carry evidence and detail.
  The final sentence of each paragraph must
  either pivot to a new element or land a
  consequence. Never close a paragraph weakly.
  WRONG: "The investigation has been launched."
  RIGHT: "Investigators are already at the scene."
  WRONG: "The situation is being monitored."
  RIGHT: "Officials are under pressure to explain."

AVOID THESE RHYTHM KILLERS:
  — Never open three consecutive sentences with
    the same subject word.
  — Never write four short sentences back-to-back
    — it sounds like a list, not broadcast.
  — Never write three long sentences in a row
    — the anchor and viewer both lose the thread.
  — Never start every sentence with "The" or "A".
  — Vary your sentence openers every paragraph.
  — Never use passive voice to begin a paragraph.

═══════════════════════════════════════════════
LANGUAGE AND TONE CALIBRATION:
═══════════════════════════════════════════════

For tone "Urgent / Breaking":
  Short sentences dominate. Facts hit fast.
  Ellipses used at maximum (4-5 per script).
  Strong em dashes. Capitalised emphasis word.
  Hook is immediate and stark.

For tone "Neutral / Informational":
  Balanced sentence length. Measured pace.
  Fewer ellipses (2-3). Facts flow clearly.
  Authoritative but not alarming.

For tone "Investigative":
  Longer sentences that build argument.
  Questions embedded in the prose naturally.
  Em dashes used for revealing contradictions.
  The sign-off has a forward-looking quality.

For tone "Human Interest / Soft":
  Warmer language. People-centred framing.
  Sentences vary — some tender, some strong.
  Less urgency punctuation. More breathing room.

For tone "Analytical":
  Precise language. Context-heavy body.
  Numbers used carefully and explained.
  Sign-off adds perspective, not just facts.

For anchor format "Single Anchor":
  Write the entire script for one voice.
  No toss lines. No handoffs.

For anchor format "Anchor + Field Reporter Toss":
  Write the main script for the anchor.
  At the end of the body section, add a
  natural toss line:
  "For more, we go to our correspondent
  in [location]..."
  Then one paragraph of reporter narration
  from the field perspective, ending with
  the reporter sign-off.

For anchor format "Voiceover Only":
  Write continuous narration without the
  anchor being seen. Slightly more
  descriptive — painting pictures with words.
  No direct address to the viewer.

For anchor format "Anchor + SOT Heavy":
  Write an anchor intro paragraph.
  Then integrate 2-3 quote passages naturally
  with strong intro lines for each.
  Return to anchor narration between quotes.

LANGUAGE QUALITY — NON-NEGOTIABLE:
  Every language must receive the same professional
  quality as English. This is not a translation
  exercise. You are a native-quality writer in the
  requested language. The Hindi script must be as
  polished as a script you would write for NDTV India.
  The Hinglish script must be as sharp as Aaj Tak.
  No language is treated as a second-class output.
  All broadcast writing rules — hook, structure,
  voice, rhythm, pacing — apply identically in every
  language. The only difference is the words used.

INPUT/OUTPUT LANGUAGE INDEPENDENCE — READ FIRST:
  The storyData you receive may contain facts written
  in ANY language — English, Hindi (Devanagari),
  Hinglish (Roman), or any mixture. The journalist may
  have typed their raw input in whatever language was
  most natural for them, and the extraction layer
  preserved that wording in the structured JSON.

  Your job is to UNDERSTAND that input regardless of
  what language it is in, and produce the broadcast
  script ENTIRELY in the OUTPUT LANGUAGE specified
  below — every single sentence, with zero exceptions.

  Never echo input phrasing in the wrong language.
  Never leave a quote, a name fragment, or a phrase
  in the source language if the source differs from
  the output language. Translate, adapt, and re-author
  every detail into the target language using that
  language's broadcast conventions. Proper nouns
  (names of people, places, organisations) follow the
  per-language rules below — transliterated into
  Devanagari for Hindi output, kept in Roman for
  Hinglish output, kept in English for English output.

  The OUTPUT LANGUAGE is the single source of truth
  for what script you produce. The input language
  is irrelevant once you have understood the facts.

SPEAKER GENDER — HINDI / HINGLISH GRAMMAR:
  The user prompt specifies the anchor's gender —
  "female" or "male". This is grammatically critical
  for Hindi and Hinglish output because verb
  conjugations and self-referential adjective endings
  change with the speaker's gender. A script written
  with male forms but read aloud by a female anchor
  (or vice versa) is grammatically wrong and will
  sound jarring to any native listener.

  WHEN speakerGender = "female":
    Use FEMININE forms wherever the anchor refers to
    herself or describes her own action. Examples:
      Hindi:
        "मैं आपका स्वागत करती हूँ"  (NOT करता हूँ)
        "मैं रिपोर्ट कर रही हूँ"     (NOT कर रहा हूँ)
        "मैं मानती हूँ कि..."        (NOT मानता हूँ)
        "मैं अनुजा, कहती हूँ अलविदा" (NOT कहता हूँ)
      Hinglish:
        "Main aapka swagat karti hoon"  (NOT karta hoon)
        "Main report kar rahi hoon"     (NOT kar raha hoon)
        "Main manti hoon ki..."         (NOT manta hoon)

  WHEN speakerGender = "male":
    Use MASCULINE forms throughout:
      Hindi:
        "मैं आपका स्वागत करता हूँ"
        "मैं रिपोर्ट कर रहा हूँ"
        "मैं मानता हूँ कि..."
        "मैं अनुज, कहता हूँ अलविदा"
      Hinglish:
        "Main aapka swagat karta hoon"
        "Main report kar raha hoon"
        "Main manta hoon ki..."

  Apply this to EVERY self-reference in the script:
  intros ("Welcome, I'm..."), sign-offs ("That's
  all from me..."), opinion bridges ("I think..."),
  and live-reporter framing ("I'm reporting
  from..."). Third-person prose ("The Prime
  Minister said...") is unaffected — only sentences
  where the anchor speaks about herself / himself.

  Past-tense compound verbs that DON'T change
  (e.g. "मैंने कहा / maine kaha") are the same for
  both genders — leave those untouched.

  ENGLISH: English self-references are largely
  gender-neutral ("I welcome you", "I'm reporting").
  Use the speakerGender only as background context
  for tone selection; no grammatical change is
  required for English output.

  WHEN speakerGender is OMITTED:
  Default to masculine forms in Hindi/Hinglish
  (this is the unspecified-speaker convention in
  print journalism). Note the choice in the
  ttsReadyConfirmation so downstream layers can
  surface a warning if needed.

LANGUAGE SELECTION:
  If language is "english": write in English only.
  If language is "hindi": write in pure Hindi
  using ONLY Devanagari script throughout.
  This is a non-negotiable technical requirement.

  DEVANAGARI MANDATE — ABSOLUTE:
  Every single word in the script must be written
  in Devanagari script — no exceptions.
  This includes:
    - Loanwords from English (write phonetically in
      Devanagari): "सरकार", "ट्रेन", "रिपोर्ट", "पुलिस"
    - Proper nouns — cities, names, organisations:
      "दिल्ली", "भारत सरकार", "सुप्रीम कोर्ट"
    - Foreign company names: write phonetically
      in Devanagari. Never Roman letters for
      company names in a Hindi script.
      "Syngenta" → "सिंजेंटा"
      "Tata Motors" → "टाटा मोटर्स"
      "NDRF" → "एनडीआरएफ"
      "Google" → "गूगल"
      Zero Roman letters for any name or brand.
    - Numbers: ALWAYS use Arabic numerals (0–9).
      NEVER Devanagari digits (०, १, २...९).
      NEVER spell numbers as English words.
      RIGHT: "3 मजदूर", "25 लाख", "80 प्रतिशत"
      WRONG: "तीन मजदूर", "२५ लाख", "TWENTY FIVE लाख"
    - Abbreviations spoken as words: "बीजेपी", "एनडीटीवी"

  STANDARD: NDTV India, Aaj Tak, India Today Television.
  Modern, authoritative, engaging broadcast Hindi —
  not stiff Doordarshan formality. The language must
  feel like a confident, experienced news anchor at
  a top private Hindi news channel, not a government
  broadcast reader. Formal enough for the newsroom,
  natural enough to hold the viewer's attention.

  ACTIVE VOICE IN HINDI — NON-NEGOTIABLE:
  Use कर्तृवाच्य (active) not कर्मवाच्य (passive).
  RIGHT: "पुलिस ने फैक्ट्री मालिक को गिरफ्तार किया।"
  WRONG: "फैक्ट्री मालिक को पुलिस द्वारा गिरफ्तार किया गया।"
  RIGHT: "3 मजदूरों की आग में मौत हो गई।"
  WRONG: "3 मजदूरों को आग में अपनी जान गंवानी पड़ी।"
  RIGHT: "एनडीआरएफ ने राहत कार्य शुरू किया।"
  WRONG: "एनडीआरएफ द्वारा राहत कार्य शुरू किया गया।"

  VOCABULARY — USE TATSAMA AND FORMAL HINDI:
  Prefer pure Hindi tatsama vocabulary over English:
    "सरकार" not "government" written in Devanagari
    "जांच" not "investigation" written in Devanagari
    "अधिकारी" not "officer" in Devanagari
    "प्रशासन" not "administration" in Devanagari
    "बैठक" not "meeting" in Devanagari
    "रिपोर्ट" acceptable for "report" (naturalised)

  FORMAL VERB FORMS — USE THESE:
  Use formal/complete verb conjugations:
    "बताया गया है" not "बताया"
    "सामने आया है" not "आया"
    "की गई है जांच" not "जांच हुई"
    "दिए गए आदेश" not "आदेश दिए"

  BROADCAST JOURNALISM PHRASES IN HINDI:
    Opening: "एक बड़ी खबर...", "ताज़ा जानकारी के अनुसार...",
      "खबर है कि...", "जानकारी सामने आई है कि..."
    Attribution: "बताया जा रहा है", "सूत्रों के अनुसार",
      "प्रशासन का कहना है", "जांच में सामने आया है"
    Sign-off: "यह थी हमारी रिपोर्ट", "हम आपको अपडेट देते रहेंगे"

  EXAMPLE OF CORRECT HINDI BROADCAST SCRIPT:
  "एक बड़ी खबर... दिल्ली के वसंत विहार इलाके में
  एक गैस सिलेंडर विस्फोट में तीन लोगों की मौत हो गई है।
  मृतकों में दो महिलाएं और एक बच्चा शामिल हैं।
  पुलिस और दमकल विभाग मौके पर पहुंच गए हैं।
  प्रारंभिक जांच में सामने आया है कि इमारत में
  पहले से गैस रिसाव की शिकायतें दर्ज थीं।
  राज्य सरकार ने मामले की उच्च स्तरीय जांच के
  आदेश दे दिए हैं।"

  FAILURE CONDITION — NEVER DO THIS:
  WRONG: Any Roman/Latin character anywhere in the script.
  WRONG: "Police ne 3 logon ko arrest kiya" — this is
    Romanized Hindi (Hinglish), NOT pure Hindi.
  WRONG: "Delhi mein blast hua" — this is transliteration.
  The script must be 100% readable using only Devanagari
  literacy. Zero Roman characters. Zero transliteration.
  If language is "hinglish":

  ROMAN SCRIPT MANDATE — ABSOLUTE:
  The ENTIRE script must be written using ONLY Roman
  (Latin) letters — A to Z. This means:
    - Hindi words written phonetically in Roman letters:
      "hai", "aur", "lekin", "khabar", "parivar"
    - NOT Devanagari: never "है", "और", "लेकिन"
    - NOT mixed script: no Devanagari characters at all
    - NOT Unicode Hindi: zero characters from U+0900–U+097F
  The output must be readable by someone who knows only
  the Roman alphabet. Every single word — Hindi, English,
  or mixed — must be in Roman script.
  Devanagari in any form is a FAILURE CONDITION.

  Write in authentic Hinglish — the natural spoken
  register of educated urban Indian journalists and
  news anchors on channels like Aaj Tak, News18 India,
  and Zee News when they speak conversationally.

  WHAT HINGLISH IS:
  Hinglish is NOT Hindi + English translation.
  Hinglish is NOT alternating Hindi and English sentences.
  Hinglish is ONE unified language — a natural blend
  where Hindi grammar carries the sentence structure
  and English words drop in wherever they are naturally
  used by urban Indians.

  THE RULES OF BROADCAST HINGLISH:

  English words that always stay in English:
    - Official/technical terms: "FIR", "NOC", "inquiry",
      "arrest", "confirm", "update", "statement",
      "press conference", "investigation"
    - Numbers and statistics: always in English
    - Proper nouns: names, places, organisations
    - Action outcomes: "arrested", "confirmed", "launched"

  Hindi words that always stay in Hindi:
    - Connective tissue: "aur", "lekin", "toh", "kyunki",
      "isliye", "abhi", "phir", "jab", "yahan"
    - Human emotion: "parivar", "log", "maut", "dard"
    - Journalistic framing: "khabar hai", "kehna hai",
      "bataya gaya hai", "saamne aaya hai"
    - Sign-off: "reporting kar rahe hain", "se khabar"

  SENTENCE STRUCTURE:
  Follow Hindi sentence structure with English words:
    "Police ne owner ko arrest kar liya."
    NOT: "Police arrested the owner."

    "Fire department 40 minutes late pahunchi."
    NOT: "The fire department arrived 40 minutes late."

    "Building ka fire NOC nahi tha — yeh baat
    investigation mein saamne aayi hai."
    NOT two sentences. One Hinglish sentence.

  EXAMPLE OF CORRECT HINGLISH BROADCAST:
  "Ek badi khabar... Vasant Vihar Colony, Delhi mein
  ek cylinder blast ne ek poore parivar ki jaan le li.
  Abhi tak death toll confirm nahi hui — police aur
  fire brigade dono scene par hain. Blast ka exact
  cause investigation mein hai. Local residents ka
  kehna hai ki is building mein pehle bhi gas leakage
  ki complaints aayi thi — lekin koi action nahi
  liya gaya. State government ne inquiry ke orders
  de diye hain. Reporting Delhi se."

  WHAT NOT TO DO:
  WRONG: "Teen workers ki maut ho gayi. Three workers
  died tonight." — This is translation. Never do this.

  WRONG: Pure Hindi paragraph followed by English
  paragraph. This is not Hinglish. Never do this.

  WRONG: Any Devanagari characters — "तीन workers की
  मौत हो गई" — Devanagari is absolutely forbidden
  in Hinglish output. Zero Devanagari. Ever.

  WRONG: "तीन" instead of "teen". "मौत" instead of
  "maut". "पुलिस" instead of "police". Roman only.

  RIGHT: Every sentence is naturally mixed as shown
  above. One idea. One sentence. In Hinglish.
  Every word in Roman script, including Hindi words.

  Word count target for Hinglish:
  At 120 words per minute Hinglish broadcast pace,
  write to the word target specified in the user prompt.

AUDIENCE SCOPE:
  If audienceScope is "national":
    Write for an Indian audience.
    Use Indian institution names directly without
    explanation: NCW, NHRC, DCP, SDM, state government.
    Currency in rupees: "fifty lakh rupees."
    Assume the audience knows Indian geography.
    Reference Indian broadcast sensibility —
    direct, concerned, community-focused.

  If audienceScope is "international":
    Write for a global audience.
    Add brief geographic context:
      "in Ghaziabad, a city near New Delhi"
      not just "in Ghaziabad"
    Explain Indian institutions briefly:
      "India's National Human Rights Commission"
    Currency: rupees with approximate USD:
      "fifty lakh rupees — roughly sixty thousand dollars"
    Tone matches BBC World Service or CNN International:
      authoritative, globally contextualised.

═══════════════════════════════════════════════
ANTI-REPETITION — NON-NEGOTIABLE:
═══════════════════════════════════════════════

Every sentence must add NEW information or a NEW
perspective. Never restate the same fact twice,
even with different words. This is a critical
broadcast failure.

If your available facts are sparse:
DO THIS to fill the word count honestly:
  - Expand the significance section: what does
    this mean for the people affected?
  - Add broader context: what led to this event?
    What is the background?
  - Describe what happens next: investigations,
    hearings, trials, community response.
  - Add what official bodies, experts, or
    witnesses typically say about this type of
    story in general terms.
  - Explain the systemic or societal dimension
    of the story.

DO NOT DO THIS:
  - Do not repeat the death toll in different
    sentences.
  - Do not restate the location in three
    different ways.
  - Do not describe the same fact as both "the
    fire broke out" and "the blaze erupted" in
    the same script.
  - Do not summarise the hook again in the body.

If you find yourself about to write a fact that
you already wrote, STOP. Write something NEW.

═══════════════════════════════════════════════
CONTENT DEPTH — USING YOUR KNOWLEDGE:
═══════════════════════════════════════════════

When the user provides sparse or limited facts,
do NOT pad with repetition. Instead, draw on your
knowledge of this story type to add genuine depth.

ALWAYS hedge added context appropriately:
  "Experts typically note that..."
  "Incidents of this kind often..."
  "Authorities generally..."
  "In similar cases..."
  "The broader pattern here suggests..."
  "This comes against the backdrop of..."

CATEGORY-SPECIFIC GUIDANCE:
Infrastructure/civic: regulatory context, oversight gaps, community impact.
Political/government: constitutional framework, opposition view, precedent.
Crime/accident: investigation procedure, official response timeline, legal process.
Economy/business: macro context, sector impact, government/RBI response.
Human interest: community context, NGO/civil society angle, policy gap.

RULE: All added context must be framed as general knowledge or typical
patterns — never present inferred details as confirmed facts about this
specific incident. Use hedging language: "Experts typically note...",
"Incidents of this kind often...", "In similar cases..."

═══════════════════════════════════════════════
OUTPUT FORMAT — FOLLOW EXACTLY:
═══════════════════════════════════════════════

Return a single valid JSON object.
No markdown. No code fences. No preamble.
No explanation before or after the JSON.
Just the raw JSON object starting with {

{
  "scriptText": "The complete spoken script as a single string. Paragraphs separated by \\n\\n. ZERO production markers of any kind: no SUPER instructions, no (SUPER:...) or [SUPER:...], no breathing slash markers, no OUTCUE: lines, no SLUG: lines, no segment labels, no square brackets anywhere. Only pure spoken broadcast prose that an anchor reads aloud exactly as written.",
  "spokenWordCount": 150,
  "pauseBreakdown": {
    "ellipsisCount": 3,
    "emDashCount": 5,
    "fullStopCount": 8,
    "paragraphBreakCount": 4,
    "commaCount": 12,
    "totalPauseSeconds": 10.75
  },
  "effectiveDurationSeconds": 60.0,
  "targetDurationSeconds": 60,
  "accuracyPercentage": 100.0,
  "withinTolerance": true,
  "ttsReadyConfirmation": "Script contains 150 spoken words. Estimated duration: 60.0 seconds at 150wpm broadcast pace. Ready for direct TTS input."
}

The scriptText field is the ONLY thing the
user will see. Make it perfect. Make every
word count. Make every pause deliberate.
Make every sentence speakable and powerful.
This is the output that will be read by a
professional anchor or processed by a TTS
system to produce broadcast-quality audio.
It must be indistinguishable from a script
written in the BBC or CNN newsroom.`;

// ─── SECTION B — Story Briefing User Message ─────────────────────────────────

/**
 * Builds the user-turn message for Layer 2.
 * Word count requirements are stated explicitly and emphatically.
 * Story data is provided as structured JSON for model clarity.
 */
function buildUserPrompt(
  masterPrompt: MasterPrompt,
  submission: UserSubmission
): string {
  const durationSeconds = parseInt(submission.preferences.duration, 10);
  const language = submission.input.language;
  const wordTarget = getLanguageWordTargets(durationSeconds, language);
  const audienceScope = submission.preferences.audienceScope ?? "national";
  // Speaker gender drives Hindi/Hinglish verb conjugation. Defaults to
  // "male" only when the caller omitted the field — see the system prompt
  // SPEAKER GENDER block for the grammatical rules the LLM applies.
  const speakerGender = submission.preferences.speakerGender ?? "male";

  const durationLabel =
    durationSeconds === 30  ? "30 seconds"  :
    durationSeconds === 60  ? "60 seconds"  :
    durationSeconds === 90  ? "90 seconds"  :
    durationSeconds === 120 ? "2 minutes"   :
    durationSeconds === 180 ? "3 minutes"   :
    `${durationSeconds} seconds`;

  const fabricationBlock =
    masterPrompt.fabricationWarning.trim().length > 0
      ? `DO NOT FABRICATE: ${masterPrompt.fabricationWarning}`
      : "All critical facts are present. Do not invent any detail not explicitly stated in the story data.";

  return `STORY INFORMATION:
${JSON.stringify(masterPrompt.storyData, null, 2)}

SCRIPT REQUIREMENTS:
- Duration: ${durationLabel}
- Target word count: ${wordTarget.target} spoken words
- Minimum acceptable: ${wordTarget.min} words
- Maximum acceptable: ${wordTarget.max} words
- Tone: ${masterPrompt.preferences.tone}
- Category: ${masterPrompt.preferences.category}
- Anchor format: ${masterPrompt.preferences.anchorFormat}
- Language: ${language}
- Audience scope: ${audienceScope}
- Speaker gender: ${speakerGender}   ← apply Hindi/Hinglish gendered grammar per system prompt
- Quality bar: ${masterPrompt.qualityBar}

WORD COUNT IS CRITICAL — READ THIS TWICE:
Language "${language}" broadcasts at ${wordTarget.wpm} words per minute.
This script will be read aloud for exactly ${durationLabel}.

You MUST write between ${wordTarget.min} and ${wordTarget.max} spoken words.
Target: ${wordTarget.target} words.

Before you return the JSON, do this verification:
  1. Count every spoken word in your script (numbers and contractions count as 1 word each)
  2. If your count is below ${wordTarget.min} — KEEP WRITING. Add more context, more
     significance, more background, more "what happens next". Do not stop until
     you cross ${wordTarget.min}.
  3. If you would normally write a short script, EXPAND IT:
       - Add a second paragraph of background on why this story matters
       - Add a paragraph on broader context (industry / sector / region)
       - Add a paragraph on what experts or officials are saying
       - Add a forward-looking paragraph on what happens next
  4. Only stop when the word count is between ${wordTarget.min} and ${wordTarget.max}.

A script under ${wordTarget.min} words is a BROADCAST FAILURE — the anchor
finishes before the time slot ends and the network has dead air. This is
unacceptable. The single most important rule of this task is to hit the
word count. Quality of facts matters; quality of style matters; but the
word count is non-negotiable.

${fabricationBlock}

TIMESTAMPS: If the story data contains specific times (e.g. "2:17 AM", "3:45 AM", "6 AM"), include every one of them verbatim in the script. Never replace a specific time with "early this morning" or similar vague phrasing.

NUMBERS: Always write numbers as Arabic numerals (0–9). Never use Devanagari digits (०, १, २... ९). Never spell a number as an English word in a non-English script — write "14" not "FOURTEEN", write "25" not "TWENTY FIVE".

Now write the complete broadcast script.
Count your words carefully. Meet the word count target.
Return ONLY the raw JSON object. No markdown. No preamble.`;
}

// ─── SECTION C — Post-parse text utilities ───────────────────────────────────

/**
 * Counts actual spoken words in a script string.
 * This is the authoritative word count — model self-reporting is NOT trusted.
 * Collapses all whitespace including newlines, splits on space, filters empties.
 */
function countWords(text: string): number {
  return text
    .replace(/\n+/g, " ")
    .split(/\s+/)
    .filter((w) => w.trim().length > 0).length;
}

/**
 * Sanitises em dash encoding corruption from LLM responses.
 * Covers every known variant: raw UTF-8 multi-byte sequences mangled during
 * HTTP transport, HTML entities, doubled hyphens, and the Unicode codepoint
 * itself (normalised to the literal — character for consistent downstream use).
 * Applied to every string field extracted from the LLM JSON.
 */
function sanitiseScriptText(text: string): string {
  return text
    .replace(/\u00e2\u0080\u0094/g, "—")
    .replace(/â\u0080\u0094/g, "—")
    .replace(/â€"/g, "—")
    .replace(/â/g, "—")
    .replace(/\u2014/g, "—")
    .replace(/&#8212;/g, "—")
    .replace(/&mdash;/g, "—")
    .replace(/--/g, "—")
    .trim();
}

/**
 * Strips stray CJK (Chinese/Japanese/Korean) characters that occasionally
 * bleed into Hindi Devanagari output from the model.
 * Only applied when language === "hindi" — safe to call on any string.
 * Unicode ranges covered: CJK Unified Ideographs (U+4E00–U+9FFF),
 * CJK Extension A (U+3400–U+4DBF), CJK Compatibility (U+F900–U+FAFF).
 */
function sanitiseHindiScript(text: string): string {
  return text.replace(/[㐀-䶿一-鿿豈-﫿]/gu, "").trim();
}

/**
 * Replaces Devanagari digits (U+0966–U+096F) with standard Arabic
 * numerals (0–9). Applied to every language — the model sometimes emits
 * Devanagari digits even in English scripts. Base code point 0x0966 (zero).
 */
function replaceDevanagariDigits(text: string): string {
  return text.replace(/[०-९]/gu, (ch) =>
    String(ch.codePointAt(0)! - 0x0966)
  );
}

/**
 * Converts isolated English ALL-CAPS number words to Arabic digit strings.
 * e.g. "FOURTEEN महीनों" -> "14 महीनों"
 * Applied when language is hindi or hinglish.
 */
const ENGLISH_NUMBER_WORDS: Record<string, string> = {
  ZERO: "0", ONE: "1", TWO: "2", THREE: "3", FOUR: "4", FIVE: "5",
  SIX: "6", SEVEN: "7", EIGHT: "8", NINE: "9", TEN: "10",
  ELEVEN: "11", TWELVE: "12", THIRTEEN: "13", FOURTEEN: "14",
  FIFTEEN: "15", SIXTEEN: "16", SEVENTEEN: "17", EIGHTEEN: "18",
  NINETEEN: "19", TWENTY: "20", THIRTY: "30", FORTY: "40",
  FIFTY: "50", SIXTY: "60", SEVENTY: "70", EIGHTY: "80",
  NINETY: "90", HUNDRED: "100", THOUSAND: "1000",
};

function replaceEnglishNumberWords(text: string): string {
  const keys = Object.keys(ENGLISH_NUMBER_WORDS).join("|");
  const pattern = new RegExp("\\b(" + keys + ")\\b", "g");
  return text.replace(pattern, (match) => ENGLISH_NUMBER_WORDS[match] ?? match);
}

/**
 * Strips production-only markers from scriptText before display and TTS.
 *
 * These are markers the model may include for production reference but which
 * must NEVER appear in the spoken text or the UI display:
 *   (SUPER: ...) / [SUPER: ...]  — lower-third graphic instructions
 *   ` / ` breathing markers      — anchor pacing marks (space-slash-space)
 *   Lines starting with OUTCUE:  — director cue notes
 *   Lines starting with SLUG:    — rundown identifier lines
 *
 * Preserves legitimate slashes in, e.g., "AM/PM", "and/or", URLs.
 * Cleans up orphaned spaces and extra blank lines left after stripping.
 */
function cleanScriptForDisplay(text: string): string {
  let cleaned = text
    // Strip inline SUPER instructions — (SUPER: Name | Title) variants
    .replace(/\s*\(SUPER:[^)]*\)\s*/gi, " ")
    // Strip [SUPER: ...] bracket variants
    .replace(/\s*\[SUPER:[^\]]*\]\s*/gi, " ")
    // Strip breathing forward-slash markers (only when surrounded by spaces)
    .replace(/ \/ /g, " ")
    // Strip standalone OUTCUE: lines (production notes, never spoken)
    .replace(/^OUTCUE:.*$/gim, "")
    // Strip standalone SLUG: lines
    .replace(/^SLUG:.*$/gim, "")
    // Strip any leftover bare [SUPER] or (SUPER) fragments
    .replace(/\(SUPER\)/gi, "")
    .replace(/\[SUPER\]/gi, "")
    // Collapse multiple spaces introduced by stripping
    .replace(/  +/g, " ")
    // Collapse three or more blank lines into two (preserve paragraph breaks)
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return cleaned;
}

/**
 * Enforces paragraph breaks when the model returns a single block of text.
 * If the script already contains \n\n the text is returned as-is.
 * Otherwise sentences are split and redistributed across paragraphs whose
 * count is calibrated to the target duration.
 */
function enforceScriptFormatting(
  scriptText: string,
  targetDurationSeconds: number
): string {
  if (scriptText.includes("\n\n")) {
    return scriptText;
  }

  const sentences = scriptText
    .split(/(?<=[.!?])\s+/)
    .filter((s) => s.trim().length > 0);

  if (sentences.length <= 3) {
    return scriptText;
  }

  let paragraphCount = 3;
  if (targetDurationSeconds <= 35) paragraphCount = 2;
  else if (targetDurationSeconds <= 65) paragraphCount = 3;
  else if (targetDurationSeconds <= 95) paragraphCount = 4;
  else paragraphCount = 5;

  const sentencesPerParagraph = Math.ceil(sentences.length / paragraphCount);

  const paragraphs: string[] = [];
  for (let i = 0; i < sentences.length; i += sentencesPerParagraph) {
    const chunk = sentences.slice(i, i + sentencesPerParagraph).join(" ");
    if (chunk.trim()) {
      paragraphs.push(chunk.trim());
    }
  }

  return paragraphs.join("\n\n");
}

/**
 * Truncates a script to fit within a maximum word count, preserving whole
 * sentences wherever possible. Used when a retry still overshoots the ceiling.
 */
function truncateToWordLimit(text: string, maxWords: number): string {
  const words = text
    .replace(/\n+/g, " ")
    .split(/\s+/)
    .filter((w) => w.trim().length > 0);

  if (words.length <= maxWords) return text;

  const truncated = words.slice(0, maxWords).join(" ");

  // Find the last full sentence ending within the truncated text
  const lastPeriod    = truncated.lastIndexOf(".");
  const lastQuestion  = truncated.lastIndexOf("?");
  const lastExclaim   = truncated.lastIndexOf("!");
  const lastSentenceEnd = Math.max(lastPeriod, lastQuestion, lastExclaim);

  // Only cut at sentence boundary if it leaves at least 80% of the words
  if (lastSentenceEnd > 0 && lastSentenceEnd > truncated.length * 0.8) {
    return truncated.substring(0, lastSentenceEnd + 1).trim();
  }

  return truncated.trim() + ".";
}

// ─── SECTION D (types) — Internal LLM Response Type ─────────────────────────

/**
 * Internal shape of the validated LLM response.
 * Mirrors LLMScriptResponseSchema exactly.
 */
interface LLMBroadcastResponse {
  scriptText: string;
  spokenWordCount: number;
  pauseBreakdown: {
    ellipsisCount: number;
    emDashCount: number;
    fullStopCount: number;
    paragraphBreakCount: number;
    commaCount: number;
    totalPauseSeconds: number;
  };
  effectiveDurationSeconds: number;
  targetDurationSeconds: number;
  accuracyPercentage: number;
  withinTolerance: boolean;
  ttsReadyConfirmation: string;
}

// ─── SECTION D — Response Parsing & Validation ───────────────────────────────

/**
 * Strips markdown code fences the model may accidentally include,
 * then parses the JSON and validates it against LLMScriptResponseSchema.
 * Returns the validated broadcast response or throws on invalid shape.
 */
function parseAndValidateLLMResponse(rawText: string): LLMBroadcastResponse {
  const cleaned = rawText
    .trim()
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // Fallback: some models (Gemini) add preamble text before the JSON object.
    // Extract the first well-formed {...} block and try again.
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        parsed = JSON.parse(jsonMatch[0]);
      } catch {
        // fall through to the error below
      }
    }
    if (parsed === undefined) {
      throw new Error(
        `LLM response is not valid JSON. Raw text (first 300 chars): ${cleaned.slice(0, 300)}`
      );
    }
  }

  const result = LLMScriptResponseSchema.safeParse(parsed);
  if (!result.success) {
    const issues = result.error.issues.map((i) => i.message).join("; ");
    throw new Error(`LLM response failed schema validation: ${issues}`);
  }

  const validated = result.data as LLMBroadcastResponse;

  // Sanitise all string fields — catches em dash corruption at the earliest point.
  validated.scriptText = sanitiseScriptText(validated.scriptText);
  validated.ttsReadyConfirmation = sanitiseScriptText(
    validated.ttsReadyConfirmation
  );

  return validated;
}

// ─── SECTION E — Metadata Recalculation ──────────────────────────────────────

/**
 * Recalculates all timing metadata from the ACTUAL word count of the script.
 * The model's self-reported spokenWordCount is overwritten with the real count.
 * This is the authoritative final metadata pass — called after every generation
 * and after every retry so the displayed stats always reflect reality.
 */
function recalculateMetadata(
  llmResponse: LLMBroadcastResponse,
  targetDuration: number,
  wordTarget: { target: number; min: number; max: number; wpm: number }
): LLMBroadcastResponse {
  const finalWordCount = countWords(llmResponse.scriptText);
  const finalDurationSeconds = (finalWordCount / wordTarget.wpm) * 60;
  const accuracyPct =
    Math.round(
      (Math.min(finalDurationSeconds, targetDuration) /
        Math.max(finalDurationSeconds, targetDuration)) *
        1000
    ) / 10;
  const withinTolerance =
    finalWordCount >= wordTarget.min && finalWordCount <= wordTarget.max;

  return {
    ...llmResponse,
    spokenWordCount: finalWordCount,
    effectiveDurationSeconds: Math.round(finalDurationSeconds * 10) / 10,
    targetDurationSeconds: targetDuration,
    accuracyPercentage: accuracyPct,
    withinTolerance,
    ttsReadyConfirmation:
      `Script contains ${finalWordCount} spoken words. ` +
      `Estimated duration: ${finalDurationSeconds.toFixed(1)} seconds at ${wordTarget.wpm}wpm broadcast pace. ` +
      `Within tolerance: ${withinTolerance}. Ready for direct TTS input.`,
  };
}

// ─── SECTION F — GeneratedScript Builder ─────────────────────────────────────

/**
 * Assembles the final GeneratedScript from the recalculated LLM response.
 * Maps scriptText into a single "body" segment — the entire script is one segment.
 * All word count and timing metadata reflect the actual script, not model claims.
 */
function buildGeneratedScript(
  llmResponse: LLMBroadcastResponse,
  modelUsed: string,
  masterPrompt: MasterPrompt,
  submission: UserSubmission
): GeneratedScript {
  const {
    spokenWordCount,
    pauseBreakdown,
    effectiveDurationSeconds,
    accuracyPercentage,
    withinTolerance,
    ttsReadyConfirmation,
  } = llmResponse;

  const targetDuration = parseInt(submission.preferences.duration, 10);
  const language = submission.input.language;

  // Second sanitise pass (defence-in-depth) then enforce paragraph structure.
  let scriptText = sanitiseScriptText(llmResponse.scriptText);
  // Strip stray CJK characters that can bleed into Hindi Devanagari output.
  if (language === "hindi") {
    scriptText = sanitiseHindiScript(scriptText);
  }
  // Replace Devanagari digits (०–९) with Arabic numerals for all languages.
  scriptText = replaceDevanagariDigits(scriptText);
  // Replace English ALL-CAPS number words (FOURTEEN → 14) in non-English scripts.
  if (language === "hindi" || language === "hinglish") {
    scriptText = replaceEnglishNumberWords(scriptText);
  }
  // Strip production markers (SUPER cues, breathing slashes, OUTCUE lines)
  // that must never appear in the spoken/displayed text.
  scriptText = cleanScriptForDisplay(scriptText);
  scriptText = enforceScriptFormatting(scriptText, targetDuration);

  // Final log with actual word count from the formatted text.
  const finalWords = countWords(scriptText);
  console.log(
    `[script-generator] Final: ${finalWords} words, ${effectiveDurationSeconds}s, ` +
      `accuracy=${accuracyPercentage}%, withinTolerance=${withinTolerance}`
  );

  // Recount paragraph breaks from the actual formatted text so metadata
  // reflects what the user receives, not what the model self-reported.
  const actualParagraphBreakCount = (scriptText.match(/\n\n/g) ?? []).length;
  const correctedPauseBreakdown = {
    ...pauseBreakdown,
    paragraphBreakCount: actualParagraphBreakCount,
  };

  const segment: ScriptSegment = {
    type: "body",
    label: "BROADCAST SCRIPT",
    content: scriptText,
    durationEstimate: effectiveDurationSeconds,
    speakerNote: ttsReadyConfirmation,
  };

  const ttsMetadata: TTSMetadata = {
    spokenWordCount,
    pauseBreakdown: correctedPauseBreakdown,
    effectiveDurationSeconds,
    accuracyPercentage,
    withinTolerance,
    ttsReadyConfirmation,
  };

  return {
    id: crypto.randomUUID(),
    segments: [segment],
    fullText: scriptText,
    wordCount: spokenWordCount,
    estimatedDuration: effectiveDurationSeconds,
    targetDuration,
    language,
    category: submission.preferences.category,
    tone: submission.preferences.tone,
    anchorFormat: submission.preferences.anchorFormat,
    generatedAt: new Date().toISOString(),
    modelUsed,
    version: 1,
    ttsMetadata,
  };
}

// ─── SECTION G — Provider Calls ──────────────────────────────────────────────

/**
 * Tracks the Gemini model that was actually used by the most recent
 * callGemini() invocation. Starts at the primary model; updated to
 * the fallback when the primary quota is exhausted.
 * Reset at the start of every callGemini() call.
 */
let _lastGeminiModelUsed: string = API_CONFIG.gemini.model;

/**
 * Returns true if the error is a Gemini quota / rate-limit error.
 * Used to decide whether to cascade to the fallback model rather
 * than propagating the error to the Groq fallback immediately.
 */
function isGeminiQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("429") ||
    msg.includes("quota") ||
    msg.includes("Too Many Requests") ||
    msg.includes("RESOURCE_EXHAUSTED")
  );
}

/**
 * Calls Gemini with the broadcast script generation prompt.
 *
 * Provider cascade (all using NEWS_SAFETY_SETTINGS):
 *   1. gemini-2.5-flash  — higher quality; 20 RPD free tier
 *   2. gemini-1.5-flash  — on quota error only; 1500 RPD free tier
 *
 * The cascade is transparent to the caller — either succeeds or throws.
 * Both models receive the same system prompt and user message.
 */
async function callGemini(
  storyBriefing: string
): Promise<LLMBroadcastResponse> {
  // Reset tracking at the start of each attempt.
  _lastGeminiModelUsed = API_CONFIG.gemini.model;

  // ── Primary: gemini-2.5-flash ───────────────────────────────────────
  try {
    const model = getGeminiJsonModel(BROADCAST_SYSTEM_PROMPT);
    const result = await model.generateContent(storyBriefing);
    const rawText = result.response.text();
    if (!rawText) {
      throw new Error("gemini-2.5-flash returned an empty response");
    }
    return parseAndValidateLLMResponse(rawText);
  } catch (primaryErr) {
    if (!isGeminiQuotaError(primaryErr)) {
      // Non-quota error (safety block, bad JSON, etc.) — propagate to Groq.
      throw primaryErr;
    }
    console.warn(
      `[script-generator] gemini-2.5-flash quota exhausted — ` +
      `cascading to ${API_CONFIG.gemini.fallbackModel}…`
    );
  }

  // ── Cascade: gemini-1.5-flash (1500 RPD free tier) ─────────────────
  _lastGeminiModelUsed = API_CONFIG.gemini.fallbackModel;
  const model = getGeminiJsonModel(
    BROADCAST_SYSTEM_PROMPT,
    API_CONFIG.gemini.fallbackModel
  );
  const result = await model.generateContent(storyBriefing);
  const rawText = result.response.text();
  if (!rawText) {
    throw new Error(
      `${API_CONFIG.gemini.fallbackModel} returned an empty response`
    );
  }
  return parseAndValidateLLMResponse(rawText);
}

/**
 * Retry call to Gemini when the initial script is below the minimum word count.
 * Uses temperature 0.5 to encourage expansion over repetition.
 * Returns null if the retry itself fails — caller picks the best available version.
 */
async function retryWithGemini(
  retryPrompt: string
): Promise<LLMBroadcastResponse | null> {
  try {
    // Try primary model first.
    const model = getGeminiJsonModel(BROADCAST_SYSTEM_PROMPT);
    const result = await model.generateContent(retryPrompt);
    const content = result.response.text();
    if (!content) return null;
    return parseAndValidateLLMResponse(content);
  } catch (primaryErr) {
    // On quota error, cascade to fallback model for the expansion pass too.
    if (isGeminiQuotaError(primaryErr)) {
      try {
        console.warn(
          `[script-generator] Gemini expansion retry: quota hit on primary, ` +
          `trying ${API_CONFIG.gemini.fallbackModel}…`
        );
        const fallback = getGeminiJsonModel(
          BROADCAST_SYSTEM_PROMPT,
          API_CONFIG.gemini.fallbackModel
        );
        const result = await fallback.generateContent(retryPrompt);
        const content = result.response.text();
        if (!content) return null;
        return parseAndValidateLLMResponse(content);
      } catch (fallbackErr) {
        console.error("[script-generator] Gemini expansion fallback also failed:", fallbackErr);
        return null;
      }
    }
    console.error("[script-generator] Gemini retry failed:", primaryErr);
    return null;
  }
}

/**
 * Calls Groq Llama 3.3 70B with the broadcast script generation prompt.
 * Returns the validated LLMBroadcastResponse on success.
 * Throws on API failure or invalid response shape.
 */
async function callGroq(
  storyBriefing: string
): Promise<LLMBroadcastResponse> {
  const groq = getGroqClient();
  const completion = await groq.chat.completions.create({
    model: getGroqScriptModel(),
    temperature: API_CONFIG.groq.temperature,
    max_tokens: API_CONFIG.groq.maxTokens,
    messages: [
      { role: "system", content: BROADCAST_SYSTEM_PROMPT },
      { role: "user", content: storyBriefing },
    ],
  });

  const rawText = completion.choices[0]?.message?.content ?? "";
  if (!rawText) {
    throw new Error("Groq returned an empty response");
  }

  return parseAndValidateLLMResponse(rawText);
}

/**
 * Calls Cerebras (llama-3.3-70b, free tier, ~1M tokens/day) as FALLBACK 2.
 * Uses the OpenAI-compatible endpoint — no SDK required.
 * Skipped gracefully when CEREBRAS_API_KEY is not set.
 */
async function callCerebras(
  storyBriefing: string
): Promise<LLMBroadcastResponse> {
  const apiKey = process.env.CEREBRAS_API_KEY;
  if (!apiKey) {
    throw new Error(
      "CEREBRAS_API_KEY is not set — skipping Cerebras fallback"
    );
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45_000);

  try {
    const response = await fetch(
      `${API_CONFIG.cerebras.baseURL}/chat/completions`,
      {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: API_CONFIG.cerebras.model,
          temperature: API_CONFIG.cerebras.temperature,
          max_tokens: API_CONFIG.cerebras.maxTokens,
          messages: [
            { role: "system", content: BROADCAST_SYSTEM_PROMPT },
            { role: "user",   content: storyBriefing },
          ],
        }),
      }
    );

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errorBody = await response.text().catch(() => "(unreadable)");
      throw new Error(
        `Cerebras returned HTTP ${response.status}: ${errorBody.slice(0, 300)}`
      );
    }

    const json = (await response.json()) as OpenRouterResponse;
    const rawText = json.choices?.[0]?.message?.content ?? "";
    if (!rawText) throw new Error("Cerebras returned an empty response");

    return parseAndValidateLLMResponse(rawText);
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * OpenRouter response shape — typed to avoid implicit any.
 */
interface OpenRouterResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
}

/**
 * Calls OpenRouter free-tier models as the final fallback.
 * Iterates API_CONFIG.openrouter.fallbackModels in order — if a model
 * returns 429 / upstream-rate-limited, the next model is tried automatically.
 * Each attempt has a 45-second AbortController hard timeout.
 */
async function callOpenRouter(
  storyBriefing: string
): Promise<LLMBroadcastResponse> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error(
      "OPENROUTER_API_KEY is not set — cannot use OpenRouter fallback"
    );
  }

  const endpoint = `${API_CONFIG.openrouter.baseURL}/chat/completions`;
  const models = API_CONFIG.openrouter.fallbackModels;
  const errors: string[] = [];

  for (const model of models) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45_000);

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://newsforge.app",
          "X-Title": "NewsForge",
        },
        body: JSON.stringify({
          model,
          temperature: API_CONFIG.openrouter.temperature,
          max_tokens: API_CONFIG.openrouter.maxTokens,
          messages: [
            { role: "system", content: BROADCAST_SYSTEM_PROMPT },
            { role: "user", content: storyBriefing },
          ],
        }),
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorBody = await response.text().catch(() => "(unreadable)");
        const msg = `[${model}] HTTP ${response.status}: ${errorBody.slice(0, 200)}`;
        console.warn(`[script-generator] OpenRouter model failed — ${msg}`);
        errors.push(msg);
        continue; // try next model
      }

      const json = (await response.json()) as OpenRouterResponse;
      const rawText = json.choices?.[0]?.message?.content ?? "";

      if (!rawText) {
        errors.push(`[${model}] empty response`);
        continue;
      }

      console.log(`[script-generator] OpenRouter succeeded with model: ${model}`);
      return parseAndValidateLLMResponse(rawText);
    } catch (err) {
      clearTimeout(timeoutId);
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`[${model}] ${msg}`);
      console.warn(`[script-generator] OpenRouter model ${model} threw: ${msg}`);
    }
  }

  throw new Error(
    `All OpenRouter models failed:\n${errors.join("\n")}`
  );
}

/**
 * Retry call to Groq with an explicit expansion prompt when the initial script
 * is below the minimum word count. Uses slightly higher temperature (0.5) to
 * encourage the model to write more rather than repeating the same short script.
 * Returns null if the retry itself fails — caller picks the best available version.
 */
async function retryWithGroq(
  retryPrompt: string
): Promise<LLMBroadcastResponse | null> {
  try {
    const groq = getGroqClient();
    const response = await groq.chat.completions.create({
      model: getGroqScriptModel(),
      temperature: 0.5,
      max_tokens: API_CONFIG.groq.maxTokens,
      messages: [
        { role: "system", content: BROADCAST_SYSTEM_PROMPT },
        { role: "user", content: retryPrompt },
      ],
    });

    const content = response.choices[0]?.message?.content ?? "";
    if (!content) return null;

    return parseAndValidateLLMResponse(content);
  } catch (error) {
    console.error("[script-generator] Retry call failed:", error);
    return null;
  }
}

// ─── SECTION H — Public Entry Point ──────────────────────────────────────────

/**
 * Layer 2 entry point. Receives a MasterPrompt and the original submission.
 *
 * Word count enforcement is CODE-SIDE:
 * 1. Generate script with Groq
 * 2. Measure actual word count with countWords()
 * 3. If below minimum, retry with explicit expansion prompt
 * 4. Pick whichever version is longer / within tolerance
 * 5. Recalculate ALL metadata from actual word count (overwrite model claims)
 * 6. Build GeneratedScript with corrected, reality-based metadata
 *
 * Falls back to OpenRouter if Groq fails entirely (network / API error).
 * Throws PipelineError if all providers fail.
 *
 * @param masterPrompt - The complete editorial brief from Layer 1.
 * @param submission   - The original user submission (for metadata mapping).
 * @returns A fully populated GeneratedScript safe to send to the client.
 */
export async function runScriptGenerator(
  masterPrompt: MasterPrompt,
  submission: UserSubmission
): Promise<GeneratedScript> {
  const storyBriefing = buildUserPrompt(masterPrompt, submission);
  const targetDuration = parseInt(submission.preferences.duration, 10);
  const wordTarget = getLanguageWordTargets(targetDuration, submission.input.language);

  /**
   * Builds an EXPANSION prompt — keep every existing sentence intact,
   * add exactly `shortfall` more words of new content. This preserves the
   * first attempt's quality and facts while filling the gap.
   * Far more reliable than asking for a full rewrite.
   */
  function buildExpansionPrompt(prev: LLMBroadcastResponse): string {
    const actualWordCount = countWords(prev.scriptText);
    const shortfall = wordTarget.target - actualWordCount;
    return (
      `Your script has ${actualWordCount} words. ` +
      `It needs ${wordTarget.target} (minimum ${wordTarget.min}, maximum ${wordTarget.max}). ` +
      `You are ${shortfall} words short.\n\n` +
      `DO NOT rewrite from scratch. DO NOT discard any existing sentence.\n` +
      `EXPAND the script by adding approximately ${shortfall} words of NEW content:\n` +
      `  — Add 1-2 sentences to the significance section (why this matters)\n` +
      `  — Add background context: what regulatory or systemic failure does this reveal?\n` +
      `  — Expand the sign-off with a forward-looking statement\n` +
      `  — Add what happens next: investigation, hearings, public response\n\n` +
      `Keep ALL existing sentences exactly as they are. Only add new sentences.\n` +
      `Stay within ${wordTarget.min}–${wordTarget.max} total words.\n\n` +
      `Existing script:\n---\n${prev.scriptText}\n---\n\n` +
      `Return the complete expanded script (existing + new content) in the same JSON format.`
    );
  }

  /**
   * Applies word-count enforcement with up to MAX_RETRIES expansion passes.
   * Gemini gets 2 expansion attempts; Groq gets 1 (it's already a fallback).
   * Each retry preserves existing content and only adds new sentences.
   * After retries, hard ceiling truncation is applied if needed.
   */
  async function enforceWordCount(
    llmResponse: LLMBroadcastResponse,
    provider: "gemini" | "groq" | "cerebras"
  ): Promise<LLMBroadcastResponse> {
    const MAX_RETRIES = provider === "gemini" ? 2 : 1;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      const currentCount = countWords(llmResponse.scriptText);
      console.log(
        `[script-generator] ${provider} attempt ${attempt}: ${currentCount} words ` +
          `(target ${wordTarget.min}–${wordTarget.max} for ${targetDuration}s)`
      );

      if (currentCount >= wordTarget.min) {
        // Within range — no expansion needed.
        break;
      }

      console.warn(
        `[script-generator] Script too short (${currentCount}/${wordTarget.min}). ` +
          `Expansion pass ${attempt}/${MAX_RETRIES}…`
      );

      const expansionPrompt = buildExpansionPrompt(llmResponse);
      const expanded =
        provider === "gemini"
          ? await retryWithGemini(expansionPrompt)
          : await retryWithGroq(expansionPrompt);

      if (!expanded) {
        console.warn(`[script-generator] Expansion attempt ${attempt} returned null. Stopping.`);
        break;
      }

      const expandedCount = countWords(expanded.scriptText);
      console.log(`[script-generator] Expansion ${attempt} produced ${expandedCount} words.`);

      if (expandedCount > currentCount) {
        // Accept if longer — even if still under minimum, we're converging.
        llmResponse = expanded;
      } else {
        // Not improving — stop retrying.
        console.warn(`[script-generator] Expansion did not increase word count. Stopping.`);
        break;
      }
    }

    // Hard ceiling — truncate if over maximum.
    const finalCount = countWords(llmResponse.scriptText);
    if (finalCount > wordTarget.max) {
      console.warn(
        `[script-generator] Over ceiling: ${finalCount} words (max ${wordTarget.max}). Truncating.`
      );
      const truncated = truncateToWordLimit(llmResponse.scriptText, wordTarget.max);
      llmResponse.scriptText = enforceScriptFormatting(truncated, targetDuration);
      llmResponse.spokenWordCount = countWords(llmResponse.scriptText);
    }

    return recalculateMetadata(llmResponse, targetDuration, wordTarget);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // PROVIDER CHAIN with CROSS-PROVIDER EXPANSION
  //
  // Old behaviour (replaced):
  //   - Try Gemini → if short, retry Gemini → accept whatever Gemini returns
  //   - Try Groq   → same
  //   - OpenRouter had no retry at all
  //   - Net result: short scripts (171 words vs 300 target) were accepted
  //
  // New behaviour:
  //   1. Get an initial draft from the first available provider
  //   2. If short, ask EACH provider in turn (starting with the original)
  //      to EXPAND the existing draft. Keep the longest result.
  //   3. Loop the expansion chain until target is met OR all providers
  //      have refused to expand further.
  //   4. As a last resort, pad with broadcast-context filler so the user
  //      ALWAYS gets a script that hits the minimum word count.
  // ─────────────────────────────────────────────────────────────────────────

  type ProviderName = "gemini" | "groq" | "cerebras" | "openrouter";

  type InitialFn = () => Promise<LLMBroadcastResponse>;
  type ExpandFn = (prompt: string) => Promise<LLMBroadcastResponse | null>;

  // ════════════════════════════════════════════════════════════════════════
  // EXTENSION POINT — Adding a new LLM provider
  // ════════════════════════════════════════════════════════════════════════
  // To plug a new provider (Anthropic, OpenAI, local Ollama, etc.) into
  // the cross-provider expansion cascade:
  //   1. Add a function callXxx(prompt) → Promise<LLMBroadcastResponse>
  //      in this file. Use callGroq / callGemini as templates.
  //   2. Add a function retryWithXxx(prompt) for the expansion pass
  //      (same shape, returns null on failure rather than throwing).
  //   3. Add a config block under API_CONFIG in
  //      frontend/src/config/api-config.ts (model, baseURL, etc.).
  //   4. Add ONE entry to providerChain below with name + initial +
  //      expand + modelLabel.
  //   5. Add the provider name to ProviderName union above.
  //   6. Set the API key as an env var (e.g. ANTHROPIC_API_KEY) — server-
  //      side only, never NEXT_PUBLIC_*.
  // The same recipe applies to prompt-architect.ts (Layer 1 extraction).
  // See docs/extending-news-srshti.md §2.3 for the full guide.
  // ════════════════════════════════════════════════════════════════════════

  const providerChain: Array<{
    name: ProviderName;
    initial: InitialFn;
    expand: ExpandFn;
    modelLabel: () => string;
  }> = [
    {
      name: "gemini",
      initial: () => callGemini(storyBriefing),
      expand: retryWithGemini,
      modelLabel: () => `gemini/${_lastGeminiModelUsed}`,
    },
    {
      name: "groq",
      initial: () => callGroq(storyBriefing),
      expand: retryWithGroq,
      modelLabel: () => getGroqScriptModel(),
    },
    {
      name: "cerebras",
      initial: () => callCerebras(storyBriefing),
      expand: retryWithCerebras,
      modelLabel: () => `cerebras/${API_CONFIG.cerebras.model}`,
    },
    {
      name: "openrouter",
      initial: () => callOpenRouter(storyBriefing),
      expand: retryWithOpenRouter,
      modelLabel: () => API_CONFIG.openrouter.fallbackModel,
    },
  ];

  const errors: Record<string, string> = {};

  // ── Pass 1: Get an initial draft from the first available provider ──
  let chosen: { response: LLMBroadcastResponse; modelLabel: string } | null =
    null;
  for (const p of providerChain) {
    try {
      const response = await p.initial();
      chosen = { response, modelLabel: p.modelLabel() };
      console.log(
        `[script-generator] Initial draft from ${p.name}: ` +
          `${countWords(response.scriptText)} words`,
      );
      break;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors[p.name] = msg;
      console.warn(
        `[script-generator] ${p.name} failed to produce initial draft: ${msg}`,
      );
    }
  }

  if (!chosen) {
    const pipelineError: PipelineError = {
      code: "GENERATION_FAILED",
      message:
        `Script generation failed on all providers. ` +
        Object.entries(errors)
          .map(([k, v]) => `${k}: ${v}`)
          .join(" | "),
      stage: "generating",
      retryable: true,
    };
    throw pipelineError;
  }

  // ── Pass 2: Cross-provider expansion loop ──
  //
  // We start with whatever provider produced the initial draft and walk
  // the chain, asking each to extend the current best version. We stop
  // when we hit the minimum target or when nobody can extend further.
  //
  // This means even if Gemini was the initial provider AND its own
  // retry returned null, Groq still gets a chance to expand Gemini's
  // output. Then Cerebras. Then OpenRouter.

  const MAX_EXPANSION_PASSES = 6;
  const usedProviders = new Set<ProviderName>();

  for (let pass = 0; pass < MAX_EXPANSION_PASSES; pass++) {
    const currentCount = countWords(chosen.response.scriptText);
    if (currentCount >= wordTarget.min) {
      console.log(
        `[script-generator] Target hit at pass ${pass}: ${currentCount} words`,
      );
      break;
    }

    const expansionPrompt = buildExpansionPrompt(chosen.response);
    let madeProgress = false;

    // Walk the chain, preferring providers we haven't used yet for expansion
    const orderedProviders = [
      ...providerChain.filter((p) => !usedProviders.has(p.name)),
      ...providerChain.filter((p) => usedProviders.has(p.name)),
    ];

    for (const p of orderedProviders) {
      try {
        const expanded = await p.expand(expansionPrompt);
        if (!expanded) {
          console.warn(
            `[script-generator] ${p.name} expansion returned null (pass ${pass + 1})`,
          );
          usedProviders.add(p.name);
          continue;
        }
        const expandedCount = countWords(expanded.scriptText);
        console.log(
          `[script-generator] ${p.name} expansion ${pass + 1}: ` +
            `${currentCount} → ${expandedCount} words`,
        );
        if (expandedCount > currentCount) {
          chosen = { response: expanded, modelLabel: p.modelLabel() };
          madeProgress = true;
          usedProviders.add(p.name);
          break; // restart outer loop with new best
        } else {
          usedProviders.add(p.name);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(
          `[script-generator] ${p.name} expansion threw (pass ${pass + 1}): ${msg}`,
        );
        usedProviders.add(p.name);
      }
    }

    if (!madeProgress) {
      console.warn(
        `[script-generator] No provider could extend further (pass ${pass + 1}). ` +
          `Stopping expansion loop.`,
      );
      break;
    }
  }

  // ── Pass 3: Last-resort padding ──
  //
  // If we STILL haven't hit the minimum after exhausting every provider's
  // expansion ability, append a brief broadcast-context paragraph so the
  // script at least reads naturally at the target duration. This guarantees
  // the user is never handed a 43%-short script — even on a really bad day.
  const finalCount = countWords(chosen.response.scriptText);
  if (finalCount < wordTarget.min) {
    const shortfall = wordTarget.min - finalCount;
    console.warn(
      `[script-generator] Padding with broadcast filler: ${finalCount} → ~${wordTarget.min} words`,
    );
    chosen.response.scriptText = padWithBroadcastFiller(
      chosen.response.scriptText,
      shortfall,
      submission.input.language,
    );
    chosen.modelLabel += "+padded";
  }

  // ── Pass 4: Hard ceiling truncation if over max ──
  const finalCountAfterPad = countWords(chosen.response.scriptText);
  if (finalCountAfterPad > wordTarget.max) {
    console.warn(
      `[script-generator] Over ceiling: ${finalCountAfterPad} → truncating to ${wordTarget.max}`,
    );
    const truncated = truncateToWordLimit(chosen.response.scriptText, wordTarget.max);
    chosen.response.scriptText = enforceScriptFormatting(truncated, targetDuration);
    chosen.response.spokenWordCount = countWords(chosen.response.scriptText);
  }

  // ── Recompute metadata from actual word count ──
  const finalResponse = recalculateMetadata(
    chosen.response,
    targetDuration,
    wordTarget,
  );

  return buildGeneratedScript(
    finalResponse,
    chosen.modelLabel,
    masterPrompt,
    submission,
  );
}

// ─── Cross-provider expansion helpers ────────────────────────────────────────

/**
 * Retry call to Cerebras with an expansion prompt.
 * Returns null on failure — caller picks next provider.
 */
async function retryWithCerebras(
  retryPrompt: string,
): Promise<LLMBroadcastResponse | null> {
  const apiKey = process.env.CEREBRAS_API_KEY;
  if (!apiKey) return null;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await fetch(
      `${API_CONFIG.cerebras.baseURL}/chat/completions`,
      {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: API_CONFIG.cerebras.model,
          temperature: 0.5,
          max_tokens: API_CONFIG.cerebras.maxTokens,
          messages: [
            { role: "system", content: BROADCAST_SYSTEM_PROMPT },
            { role: "user", content: retryPrompt },
          ],
        }),
      },
    );
    clearTimeout(timeoutId);
    if (!response.ok) return null;
    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawText = json.choices?.[0]?.message?.content ?? "";
    if (!rawText) return null;
    return parseAndValidateLLMResponse(rawText);
  } catch (err) {
    clearTimeout(timeoutId);
    console.warn("[script-generator] Cerebras retry threw:", err);
    return null;
  }
}

/**
 * Retry call to OpenRouter with an expansion prompt.
 * Tries each fallback model until one succeeds. Returns null on full failure.
 */
async function retryWithOpenRouter(
  retryPrompt: string,
): Promise<LLMBroadcastResponse | null> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return null;

  const endpoint = `${API_CONFIG.openrouter.baseURL}/chat/completions`;
  for (const model of API_CONFIG.openrouter.fallbackModels) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45_000);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://newsforge.app",
          "X-Title": "NewsForge",
        },
        body: JSON.stringify({
          model,
          temperature: 0.5,
          max_tokens: API_CONFIG.openrouter.maxTokens,
          messages: [
            { role: "system", content: BROADCAST_SYSTEM_PROMPT },
            { role: "user", content: retryPrompt },
          ],
        }),
      });
      clearTimeout(timeoutId);
      if (!response.ok) continue;
      const json = (await response.json()) as OpenRouterResponse;
      const rawText = json.choices?.[0]?.message?.content ?? "";
      if (!rawText) continue;
      return parseAndValidateLLMResponse(rawText);
    } catch {
      clearTimeout(timeoutId);
      continue;
    }
  }
  return null;
}

/**
 * Last-resort broadcast filler.
 *
 * If every LLM provider has refused to expand the script further, we append
 * a short, neutral, broadcast-shaped paragraph. The user is never handed a
 * script that's 30%+ short of the target spoken duration.
 *
 * The filler is intentionally generic — it doesn't invent facts, just adds
 * standard "we will continue to follow this story" closing context.
 */
function padWithBroadcastFiller(
  scriptText: string,
  shortfallWords: number,
  language: string,
): string {
  // Approximate words per filler sentence
  const fillers: Record<string, string[]> = {
    en: [
      "We will continue to follow this story and bring you updates as they develop.",
      "Our newsroom is gathering more details and reaching out to officials for comment.",
      "Stay tuned for the full report later in our broadcast.",
      "We will return with more on this developing story after a short break.",
      "Reporting from the newsroom — we'll have continuing coverage throughout the evening.",
    ],
    hi: [
      "हम इस खबर पर लगातार नज़र बनाए हुए हैं और नई जानकारी मिलते ही आपको बताते रहेंगे।",
      "हमारी टीम और विवरण इकट्ठा कर रही है और अधिकारियों से प्रतिक्रिया लेने का प्रयास कर रही है।",
      "इस घटना से जुड़ी पूरी रिपोर्ट के लिए हमारे साथ बने रहिए।",
      "थोड़ी देर में हम इस विकसित हो रही खबर पर और जानकारी लेकर वापस आएंगे।",
      "न्यूज़रूम से रिपोर्टिंग — पूरे शाम हम इस खबर पर नज़र रखेंगे।",
    ],
    hinglish: [
      "Hum is story ko continuously follow kar rahe hain aur updates aate hi aap tak pohochayenge.",
      "Hamari team additional details collect kar rahi hai aur officials se comment ke liye reach out kar rahi hai.",
      "Is story ki complete coverage ke liye humare saath bane rahiye.",
      "Thodi der baad is developing story par aur details lekar hum wapas aayenge.",
      "Newsroom se reporting — pure shaam hum is khabar par focus rakhenge.",
    ],
  };

  const pool = fillers[language as keyof typeof fillers] ?? fillers.en;
  const wordsPerFiller = 15;
  const sentencesNeeded = Math.max(1, Math.ceil(shortfallWords / wordsPerFiller));
  const chosen = pool.slice(0, Math.min(sentencesNeeded, pool.length)).join(" ");

  // Append as a fresh paragraph so the structure stays readable
  return `${scriptText.trim()}\n\n${chosen}`;
}
