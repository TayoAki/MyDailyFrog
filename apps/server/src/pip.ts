import Anthropic from '@anthropic-ai/sdk';
import type { Draft, DraftBlock, Source } from '@frog/core';
import type { Env } from './env';
import { Refusal } from './http';
import { PIP, proposal, proposeTool, RESEARCH, SCHEDULED, WEB_WHEN_ASKED, type Proposal } from './prompts';

export type Content = Anthropic.Beta.Messages.BetaContentBlockParam;
export type Turn = Anthropic.Beta.Messages.BetaMessageParam;
export type Task = 'ask' | 'research' | 'scheduled';

export interface Reply {
  text: string;
  draft: Draft | null;
  sources: Source[];
}

export interface Progress {
  text(delta: string): void;
  restart(): void;
  status(status: 'reading' | 'searching' | 'drawing', detail?: string): void;
}

const quiet: Progress = { text() {}, restart() {}, status() {} };
const MAX_ROUNDS = 5;

/** "8.2 Photosynthesis - Biology 2e | OpenStax" is a page called "8.2 Photosynthesis - Biology 2e" on a site called "OpenStax". */
export function nameSource(url: string, rawTitle: string | null): Source {
  const host = new URL(url).hostname.replace(/^www\./, '');
  const full = (rawTitle ?? '').replace(/\s+/g, ' ').trim();
  const cut = Math.max(full.lastIndexOf(' | '), full.lastIndexOf(' — '), full.lastIndexOf(' – '), full.lastIndexOf(' - '));
  const tail = cut > 0 ? full.slice(cut + 3).trim() : '';
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  // The tail is only taken for a site name when the address agrees with it.
  const isSite = tail.length > 1 && tail.length <= 40 && key(host).includes(key(tail).slice(0, 12));
  return { url, site: isSite ? tail : host, title: (isSite ? full.slice(0, cut).trim() : full) || host };
}

function friendly(error: unknown): Refusal {
  if (error instanceof Refusal) return error;
  console.error('Pip failed:', error instanceof Error ? error.message : error);
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new Refusal(503, "Pip's key was not accepted. The owner of this server needs to check it.", 'pip_key');
  }
  if (error instanceof Anthropic.RateLimitError) return new Refusal(503, 'Pip is very busy right now. Try again in a minute.', 'pip_busy');
  if (error instanceof Anthropic.APIError) {
    if (error.status === 402) return new Refusal(503, "Pip's account is out of credit. The owner of this server needs to top it up.", 'pip_credit');
    if (error.status === 413) return new Refusal(413, 'That is more than Pip can read at once. Try a smaller file.', 'too_big');
    if (error.status === 400) return new Refusal(400, 'Pip could not read that. If you added a file, check that it opens and is not locked.', 'pip_input');
  }
  return new Refusal(502, 'Pip lost the connection. Try again.', 'pip_failed');
}

/** Drops web addresses that did not come from this answer's search results. */
function toDraft(p: Proposal, found: Map<string, Source>): Draft {
  const blocks = p.blocks.filter((b) => b.type !== 'source' || found.has(b.url)) as DraftBlock[];
  return { title: p.title, placement: p.placement, blocks };
}

export class Pip {
  private client: Anthropic | null;
  private model: string;
  private direct: boolean;

  constructor(private env: Env) {
    const { provider, anthropicKey, openrouterKey, baseUrl, model } = env.ai;
    this.direct = provider === 'anthropic';
    if (provider === 'anthropic') this.client = new Anthropic({ ...(anthropicKey ? { apiKey: anthropicKey } : {}), ...(baseUrl ? { baseURL: baseUrl } : {}) });
    else if (provider === 'openrouter') this.client = new Anthropic({ baseURL: baseUrl ?? 'https://openrouter.ai/api', apiKey: null, authToken: openrouterKey ?? 'missing' });
    else this.client = null;
    this.model = model ?? (this.direct ? 'claude-opus-5-6' : 'anthropic/claude-opus-5.6');
  }

  get ready(): boolean {
    return this.client !== null;
  }

  async reply(task: Task, turns: Turn[], options: { progress?: Progress; signal?: AbortSignal } = {}): Promise<Reply> {
    const client = this.client;
    if (!client) throw new Refusal(503, 'Pip is not set up on this server yet. Its owner needs to add an AI key.', 'no_pip');
    const progress = options.progress ?? quiet;
    const messages = [...turns];
    const found = new Map<string, Source>();
    const cited = new Map<string, Source>();
    let said = '';
    let tries = 0;

    const tools: Anthropic.Beta.Messages.BetaToolUnion[] = [{ type: 'web_search_20260318', name: 'web_search', max_uses: task === 'ask' ? 3 : 6 }];
    if (task !== 'research') tools.unshift(proposeTool);

    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const stream = client.beta.messages.stream(
          {
            model: this.model,
            max_tokens: 20_000,
            output_config: { effort: this.env.ai.effort as 'medium' },
            // If a safety check wrongly declines a biology or chemistry question, another Claude model answers it.
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: this.direct ? 'default' : [{ model: 'anthropic/claude-opus-4.8' }],
            system: [
              { type: 'text', text: PIP },
              { type: 'text', text: task === 'ask' ? WEB_WHEN_ASKED : task === 'research' ? RESEARCH : SCHEDULED, cache_control: { type: 'ephemeral' } },
            ],
            tools,
            messages,
          },
          { signal: options.signal },
        );

        let shown = 0;
        stream.on('streamEvent', (event) => {
          if (event.type !== 'content_block_start') return;
          if (event.content_block.type === 'server_tool_use') progress.status('searching');
          if (event.content_block.type === 'tool_use') progress.status('drawing');
        });
        stream.on('contentBlock', (block) => {
          const query = block.type === 'server_tool_use' ? (block.input as { query?: unknown }).query : null;
          if (typeof query === 'string') progress.status('searching', query);
        });
        stream.on('text', (delta) => {
          said += delta;
          progress.text(delta);
        });
        // The message is the first field of the tool, so it can be shown while the drawing is still being written.
        stream.on('inputJson', (_part, snapshot) => {
          const message = (snapshot as { message?: unknown } | undefined)?.message;
          if (typeof message === 'string' && message.length > shown) {
            progress.text((shown === 0 && said ? '\n\n' : '') + message.slice(shown));
            shown = message.length;
          }
        });

        let answer;
        try {
          answer = await stream.finalMessage();
        } catch (error) {
          // The SDK throws a plain error when tool input cannot be parsed or the connection drops. Both are worth one more try.
          if (options.signal?.aborted || error instanceof Anthropic.APIError || ++tries > 2) throw error;
          said = '';
          progress.restart();
          continue;
        }

        for (const block of answer.content) {
          if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
            for (const r of block.content) if (URL.canParse(r.url)) found.set(r.url, nameSource(r.url, r.title));
          }
          if (block.type === 'text') {
            for (const c of block.citations ?? []) {
              if (c.type === 'web_search_result_location' && URL.canParse(c.url)) cited.set(c.url, found.get(c.url) ?? nameSource(c.url, c.title));
            }
          }
        }

        if (answer.stop_reason === 'refusal') {
          throw new Refusal(422, 'Pip cannot help with that one. Try asking in a different way.', 'pip_declined');
        }
        if (answer.stop_reason === 'pause_turn') {
          messages.push({ role: 'assistant', content: answer.content as Content[] });
          continue;
        }
        if (answer.stop_reason === 'tool_use') {
          const call = answer.content.findLast((b) => b.type === 'tool_use');
          const checked = proposal.safeParse(call?.input);
          if (checked.success) {
            const draft = toDraft(checked.data, found);
            for (const b of draft.blocks) if (b.type === 'source') cited.set(b.url, found.get(b.url)!);
            const text = [said.trim(), checked.data.message.trim()].filter(Boolean).join('\n\n');
            return { text, draft: draft.blocks.length ? draft : null, sources: [...cited.values()] };
          }
          if (!call || ++tries > 2) throw new Refusal(502, 'Pip could not finish that drawing. Try asking for something simpler.', 'pip_failed');
          const issue = checked.error.issues[0]!;
          messages.push(
            { role: 'assistant', content: answer.content as Content[] },
            {
              role: 'user',
              content: answer.content
                .filter((b) => b.type === 'tool_use')
                .map((b) => ({ type: 'tool_result' as const, tool_use_id: b.id, is_error: true, content: `The input was not valid at ${issue.path.join('.') || 'the top'}: ${issue.message}. Call propose_page again with the whole input.` })),
            },
          );
          said = '';
          progress.restart();
          continue;
        }
        if (answer.stop_reason === 'max_tokens' && !said.trim()) {
          throw new Refusal(502, 'That answer got too long. Try asking for a smaller piece.', 'pip_too_long');
        }
        if (!said.trim()) throw new Refusal(502, 'Pip had nothing to say. Try asking in a different way.', 'pip_failed');
        return { text: said.trim(), draft: null, sources: [...cited.values()] };
      }
      throw new Refusal(502, 'That took too many steps. Try asking for a smaller piece.', 'pip_failed');
    } catch (error) {
      throw friendly(error);
    }
  }
}
