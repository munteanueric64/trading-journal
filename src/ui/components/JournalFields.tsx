import { useState } from 'preact/hooks';
import type { AnnotationInput } from '../../app/annotation';
import type { TradeRisk } from '../../domain/risk';
import type { TradeAnnotation } from '../../domain/types';
import { byName, list } from '../api';
import { useLiveQuery } from '../db';
import { formatMoney, formatR, pnlClass } from '../format';

/** Editable state of the journal fields of a trade (numbers kept as typed). */
export interface JournalDraft {
  setup: string;
  tags: string[];
  notes: string;
  rating: number | undefined;
  rulesFollowed: boolean | undefined;
  initialStop: string;
  riskAmount: string;
}

export function toDraft(a: TradeAnnotation | null | undefined): JournalDraft {
  return {
    setup: a?.setup ?? '',
    tags: a?.tags ?? [],
    notes: a?.notes ?? '',
    rating: a?.rating,
    rulesFollowed: a?.rulesFollowed,
    initialStop: a?.initialStop === undefined ? '' : String(a.initialStop),
    riskAmount: a?.riskAmount === undefined ? '' : String(a.riskAmount),
  };
}

/** Parses a number typed with a dot or a comma; empty or invalid → undefined. */
export function parseNumber(text: string): number | undefined {
  const value = Number(text.replace(',', '.').trim());
  return text.trim() === '' || !Number.isFinite(value) ? undefined : value;
}

export function toInput(d: JournalDraft): AnnotationInput {
  const input: AnnotationInput = { tags: d.tags };
  if (d.setup) input.setup = d.setup;
  if (d.notes) input.notes = d.notes;
  if (d.rating !== undefined) input.rating = d.rating;
  if (d.rulesFollowed !== undefined) input.rulesFollowed = d.rulesFollowed;
  const stop = parseNumber(d.initialStop);
  if (stop !== undefined) input.initialStop = stop;
  const risk = parseNumber(d.riskAmount);
  if (risk !== undefined) input.riskAmount = risk;
  return input;
}

/** Prompts inserted by the "Template" button, so every trade gets the same questions. */
export const NOTES_TEMPLATE = [
  'Context / plan:',
  'Why I entered:',
  'Management:',
  'Exit:',
  'Mistakes:',
  'Lesson:',
].join('\n\n');

/** Setup, rating, rules, stop/risk, tags and notes of a trade. */
export function JournalFields(props: {
  draft: JournalDraft;
  update: (patch: Partial<JournalDraft>) => void;
  risk: TradeRisk | undefined;
  brokerPnl: boolean;
  currency: string;
}) {
  const { draft, update, risk, brokerPnl, currency } = props;
  const [tagText, setTagText] = useState('');
  const allTags = useLiveQuery(() => list('tags').then(byName)) ?? [];
  const allSetups = useLiveQuery(() => list('setups').then(byName)) ?? [];

  const addTag = (name: string) => {
    const tag = name.trim();
    setTagText('');
    if (!tag || draft.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) return;
    update({ tags: [...draft.tags, tag] });
  };

  const suggestions = allTags.filter(
    (t) => !draft.tags.some((d) => d.toLowerCase() === t.name.toLowerCase()),
  );

  return (
    <div class="form">
      <div class="field wide">
        <span>Setup</span>
        <input
          list="setup-names"
          value={draft.setup}
          placeholder="e.g. Opening range breakout"
          onInput={(e) => update({ setup: e.currentTarget.value })}
        />
        <datalist id="setup-names">
          {allSetups.map((s) => (
            <option key={s.id} value={s.name} />
          ))}
        </datalist>
        {allSetups.length > 0 && (
          <div class="chips">
            {allSetups.slice(0, 20).map((s) => (
              <button
                key={s.id}
                type="button"
                class={`chip add${draft.setup === s.name ? ' on' : ''}`}
                aria-pressed={draft.setup === s.name}
                onClick={() => update({ setup: draft.setup === s.name ? '' : s.name })}
              >
                {s.name}
              </button>
            ))}
          </div>
        )}
      </div>
      <div class="field">
        <span>Rating</span>
        <div class="stars" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={draft.rating === n}
              aria-label={`${n} star${n > 1 ? 's' : ''}`}
              class={draft.rating !== undefined && n <= draft.rating ? 'on' : ''}
              onClick={() => update({ rating: draft.rating === n ? undefined : n })}
            >
              ★
            </button>
          ))}
        </div>
      </div>
      <label class="field">
        <span>Rules followed</span>
        <select
          value={draft.rulesFollowed === undefined ? '' : draft.rulesFollowed ? 'yes' : 'no'}
          onChange={(e) => {
            const v = e.currentTarget.value;
            update({ rulesFollowed: v === '' ? undefined : v === 'yes' });
          }}
        >
          <option value="">—</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      </label>
      {!brokerPnl && (
        <label class="field">
          <span>Initial stop (price)</span>
          <input
            inputMode="decimal"
            value={draft.initialStop}
            onInput={(e) => update({ initialStop: e.currentTarget.value })}
          />
        </label>
      )}
      <label class="field">
        <span>Initial risk ({currency})</span>
        <input
          inputMode="decimal"
          value={draft.riskAmount}
          placeholder={brokerPnl ? 'needed for R' : 'overrides the stop'}
          onInput={(e) => update({ riskAmount: e.currentTarget.value })}
        />
      </label>
      {risk && (
        <div class="field">
          <span>R-multiple</span>
          <strong class={pnlClass(risk.r)}>{formatR(risk.r)}</strong>
          <span class="muted small">
            {risk.risk === undefined
              ? 'Enter the initial stop or risk'
              : `Risk ${formatMoney(risk.risk, currency)}`}
          </span>
        </div>
      )}
      <div class="field wide">
        <span>Tags</span>
        <div class="chips">
          {draft.tags.map((t) => (
            <span key={t} class="chip">
              {t}
              <button
                type="button"
                aria-label={`Remove tag ${t}`}
                onClick={() => update({ tags: draft.tags.filter((x) => x !== t) })}
              >
                ×
              </button>
            </span>
          ))}
          <input
            list="tag-names"
            value={tagText}
            placeholder="Add tag, Enter"
            aria-label="Add tag"
            onInput={(e) => {
              const v = e.currentTarget.value;
              if (v.endsWith(',')) addTag(v.slice(0, -1));
              else setTagText(v);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addTag(tagText);
              } else if (e.key === 'Backspace' && !tagText && draft.tags.length) {
                update({ tags: draft.tags.slice(0, -1) });
              }
            }}
            onBlur={() => tagText && addTag(tagText)}
          />
          <datalist id="tag-names">
            {suggestions.map((t) => (
              <option key={t.id} value={t.name} />
            ))}
          </datalist>
        </div>
        {suggestions.length > 0 && (
          <div class="chips">
            {suggestions.slice(0, 20).map((t) => (
              <button key={t.id} type="button" class="chip add" onClick={() => addTag(t.name)}>
                + {t.name}
              </button>
            ))}
          </div>
        )}
      </div>
      <div class="field wide">
        <div class="row">
          <label for="trade-notes">Notes</label>
          <span class="spacer" />
          <button
            type="button"
            class="link-button small"
            onClick={() =>
              update({
                notes: draft.notes.trim()
                  ? `${draft.notes.trimEnd()}\n\n${NOTES_TEMPLATE}`
                  : NOTES_TEMPLATE,
              })
            }
          >
            Insert template
          </button>
        </div>
        <textarea
          id="trade-notes"
          rows={6}
          value={draft.notes}
          placeholder="What did you see? Why did you enter and exit? What would you do differently?"
          onInput={(e) => update({ notes: e.currentTarget.value })}
        />
      </div>
    </div>
  );
}
