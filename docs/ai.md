# AI and speech

[Self-hosting](self-hosting.md) · [Choose providers](#choose-providers) · [Provider accounts](#provider-accounts) · [Upgrading](#upgrading)

New instances start with both providers set to `off`. Writing a recipe,
importing a complete supported Recipe JSON-LD page, searching your library,
entering fridge ingredients by hand and calculating shopping costs need no model.

## What the app shows

The server advertises configured capabilities in `GET /v1/meta`. The client
uses them to show available capture actions. This describes configuration only.
It cannot verify an account's credits, model access or current service status.

| Task | Required service | Data the service may receive |
| --- | --- | --- |
| Extract from text, an incomplete page or a social post | Recipe model | Recipe text, notes, source metadata or transcript |
| Create a draft from a prompt | Recipe model | Your instructions |
| Read photos or estimate fridge contents | Vision model | Selected images and instructions |
| Dictate a recipe | Speech plus recipe model | Audio goes to speech recognition, transcript to the recipe model |
| Read a video | Vision model supporting the frame count | Selected frames and available notes, plus extracted audio for speech recognition if enabled |

The [fridge scan](features/fridge-search.md) does not save the photo in your
library. Each configured service has its own data handling terms. Even with AI
off, importing a link can contact the source site. Store and map requests are
independent of AI.

## Choose providers

Edit the existing selectors in `deploy/.env`. Add keys privately on the
server, then run `./forkcast up`. Avoid duplicate settings. Do not put keys
in the mobile client or commit this file.

| `FORKCAST_AI_PROVIDER` | Text | Vision | Second vision attempt |
| --- | --- | --- | --- |
| `off` | Disabled | Disabled | None |
| `groq` | `openai/gpt-oss-120b` | `qwen/qwen3.8-27b` (preview) | None |
| `gemini` | `gemini-3.5-flash-lite` | Same model | None |
| `anthropic` | `claude-haiku-5-5` | Same model | `claude-sonnet-5-5` on eligible difficult captures |
| `openai-compatible` | Set a model your endpoint serves | Defaults to your text model | None by default |

### Groq with speech

```dotenv
FORKCAST_AI_PROVIDER=groq
FORKCAST_ASR_PROVIDER=groq
```

Set `FORKCAST_AI_API_KEY` to your Groq key. When both selectors are `groq`,
speech can reuse this key or take its own `FORKCAST_ASR_API_KEY`. The speech
model defaults to `whisper-large-v3-turbo`. The vision preset is experimental.
[Groq limits Qwen to three images](https://console.groq.com/docs/vision).
A capture above the limit needs fewer photos or pasted text. Video requires
more frames, so the app hides it for this profile.

### Gemini or Anthropic

```dotenv
FORKCAST_AI_PROVIDER=gemini
FORKCAST_ASR_PROVIDER=off
```

Set `FORKCAST_AI_API_KEY` to the matching provider's key. For Claude, select
`anthropic` instead. For dictation with either provider, select `groq` for
speech and set a **separate Groq key** in `FORKCAST_ASR_API_KEY`. Gemini uses
Google's [OpenAI-compatible endpoint](https://aistudio.google.com/docs/openai).
Speech always uses the independently selected transcription adapter.

### Compatible endpoints

Choose `openai-compatible` with `FORKCAST_AI_BASE_URL` and
`FORKCAST_AI_MODEL_TEXT`. For vision, set `FORKCAST_AI_MODEL_VISION` to a
multimodal model. For speech, choose `FORKCAST_ASR_PROVIDER=openai-compatible`
and set `FORKCAST_ASR_BASE_URL` and `FORKCAST_ASR_MODEL`. Specify the API
base, including any version prefix. Forkcast appends `/chat/completions`
or `/audio/transcriptions`. **Set the speech URL explicitly for local use.**
An omitted compatible speech URL retains the historical Groq endpoint.

Remote endpoints require the corresponding key. A compatible endpoint on
loopback may omit it. In Docker, loopback is inside the server container.
For another container, use a reachable address and an authenticated endpoint.
No local inference runtime is bundled.

### Keys and overrides

- For file secrets, mount a read-only file in the server container and use
  `FORKCAST_AI_API_KEY_FILE` or `FORKCAST_ASR_API_KEY_FILE` with its container path.
  Leave the corresponding direct value empty. When adding mounts with a
  separate Compose file, pass both files explicitly to Compose. The helper
  selects only `deploy/compose.yaml`.
- Model overrides use `FORKCAST_AI_MODEL_TEXT`, `FORKCAST_AI_MODEL_VISION`
  and `FORKCAST_AI_MODEL_ESCALATION`. Use `off` for escalation to disable
  the second vision model. The adapter never switches to a different
  provider when a quota runs out.
- `FORKCAST_AI_STRUCTURED_MODE=schema` asks the model for structured output.
  `json_repair`, the Groq default, parses JSON locally and may send one
  additional repair request for a recipe. Fridge scans use one request.
- When switching providers, change the key and remove stale model, URL and
  output-mode overrides. Startup checks required settings without contacting a
  provider. A working endpoint and valid credentials must be verified separately.

## Provider accounts

Forkcast sends requests to the services you enable. It does not store API
prices, estimate charges or enforce spending limits. Configure billing
controls in your provider account before enabling a paid service. To stop
all model calls, set both provider selectors to `off`.

Check access and quotas directly with the provider. See
[Groq limits](https://console.groq.com/docs/rate-limits),
[Gemini project limits](https://aistudio.google.com/rate-limit?timeRange=last-28-days)
and [Claude Console](https://platform.claude.com/). Review the applicable
[Groq](https://console.groq.com/docs/legal/services-agreement) and
[Gemini](https://aistudio.google.com/docs/terms) terms before deploying an instance.

## Upgrading

Review `deploy/.env` privately before starting the updated server. The helper
keeps it intact. Previous monthly and per-import spending settings have no
effect, including values set to zero. If you relied on zero to stop requests,
set both provider selectors to `off` before updating.

Older imports remain available for retry. This version leaves historical
records untouched. Check custom endpoints and model ids when changing
providers and choose a secondary vision model explicitly if needed.
