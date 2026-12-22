import { useState } from 'react';
import { CalendarRange } from 'lucide-react';
import { useRange } from '../app/AppContexts';
import { RANGE_LABELS, RANGE_PRESETS, type RangePreset } from '../lib/dates';
import { useFormat } from '../hooks/useFormat';
import { Modal } from './Modal';
import { Button, Field, Input } from './ui';

export function DateRangePicker() {
  const { preset, setPreset, custom, setCustom, range } = useRange();
  const fmt = useFormat();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(custom);
  const openEditor = () => {
    setDraft({ from: custom.from || range.fromKey || fmt.today(), to: custom.to || range.toKey });
    setOpen(true);
  };
  const summary =
    preset === 'custom' && range.fromKey ? `${fmt.dayKey(range.fromKey)} – ${fmt.dayKey(range.toKey)}` : RANGE_LABELS[preset];
  return (
    <>
      <label className="sr-only" htmlFor="range-select">
        Date range
      </label>
      <div className="flex items-center gap-1">
        <select
          id="range-select"
          className="field !min-h-9 !w-auto max-w-[9.5rem] !py-1.5 sm:max-w-none"
          value={preset}
          onChange={(e) => {
            const v = e.target.value as RangePreset;
            if (v === 'custom') openEditor();
            else setPreset(v);
          }}
        >
          {RANGE_PRESETS.map((p) => (
            <option key={p} value={p}>
              {p === 'custom' && preset === 'custom' ? summary : RANGE_LABELS[p]}
            </option>
          ))}
        </select>
        {preset === 'custom' && (
          <button type="button" className="btn btn-ghost !p-1.5" onClick={openEditor} aria-label="Edit custom range">
            <CalendarRange className="size-4" />
          </button>
        )}
      </div>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Custom date range"
        size="sm"
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!draft.from || !draft.to}
              onClick={() => {
                setCustom(draft.from <= draft.to ? draft : { from: draft.to, to: draft.from });
                setPreset('custom');
                setOpen(false);
              }}
            >
              Apply
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="From" htmlFor="range-from">
            <Input id="range-from" type="date" value={draft.from} onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} />
          </Field>
          <Field label="To" htmlFor="range-to">
            <Input id="range-to" type="date" value={draft.to} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} />
          </Field>
        </div>
        <p className="mt-3 text-xs text-muted">Dates use your time zone ({fmt.timeZone}). Both days are included.</p>
      </Modal>
    </>
  );
}
