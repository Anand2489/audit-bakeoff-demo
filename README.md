# Call-audit bake-off: demo

An interactive page for exploring how AI systems audit collections calls for compliance.

An AI agent calls borrowers about overdue EMIs in Hindi, English and Hinglish. Each call is checked against
10 compliance rules: AI disclosure, identity verification, third-party disclosure, threats, abuse, invented fees,
refusing a human, aggressive tone, talk-over and dead air. The page shows 54 test calls and how six auditing
systems judged them:

- **Listen to calls:** play each call on a two-lane timeline (agent and customer), see the planted violations,
  and compare every system's verdict, quote and timestamp.
- **Tune Decision 1:** move Gemini Decision 1's pass and flag thresholds and see what gets caught, escalated or
  wrongly flagged.
- **Estimate cost:** cost per call and per month by call length and volume, for single models and a layered
  pipeline.

Every call is synthetic: a fictional lender, fictional borrowers, and voices generated with Sarvam
text-to-speech on a simulated phone line. Violations were planted on purpose, so each verdict can be checked
against the truth. Results are from runs in November 2026; prices are list prices noted then.

The page is static (HTML, CSS, JavaScript, `data.json` and MP3s), so it can't run the models live.
To view it locally, serve this folder over HTTP:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.
