/** Manage saved templates: use, rename, delete. New ones are saved from the editor. */
import { useState } from 'react';
import { BookmarkPlus, Pencil, Trash2 } from 'lucide-react';
import { useEditor } from '../../app/AppContexts';
import { useDerived, useLedger, useService } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { Modal } from '../../components/Modal';
import { Button, EmptyState, ErrorNote, IconButton, Input } from '../../components/ui';
import type { Template } from '../../types/schemas';
import { templateDraft } from './drafts';
import { TYPE_LABELS } from './TransactionEditor';

export function TemplateManager({ open, onClose }: { open: boolean; onClose: () => void }) {
  const snap = useLedger();
  const service = useService();
  const editor = useEditor();
  const fmt = useFormat();
  const { accountsById, categoriesById } = useDerived();
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
      setRenaming(null);
      setDeleting(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the template.');
    }
  };

  const rename = (t: Template) => {
    const name = renaming?.name.trim();
    if (!name) return setError('Name is required');
    // saveTemplate replaces the document, so every field is passed through.
    const { id: _id, createdAt: _c, updatedAt: _u, rev: _r, ...input } = t;
    void run(() => service.saveTemplate({ ...input, name }, t));
  };

  const templates = [...snap.templates].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Modal open={open} onClose={onClose} title="Templates" sheet>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!templates.length ? (
        <EmptyState icon={<BookmarkPlus className="size-7" />} title="No templates yet">
          When adding a transaction, choose “Save as template” to reuse it in one tap.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-rule">
          {templates.map((t) => {
            const account = accountsById.get(t.accountId);
            const detail = [
              TYPE_LABELS[t.type],
              t.amountMinor !== undefined ? fmt.money(t.amountMinor, account?.currency) : 'Amount varies',
              account?.name ?? 'Account removed',
              t.categoryId ? categoriesById.get(t.categoryId)?.name : undefined,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <li key={t.id} className="flex flex-wrap items-center gap-2 py-2.5">
                {renaming?.id === t.id ? (
                  <form
                    className="flex min-w-0 flex-1 flex-wrap gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      rename(t);
                    }}
                  >
                    <Input aria-label="Template name" className="min-w-0 flex-1" autoFocus maxLength={80} value={renaming.name} onChange={(e) => setRenaming({ id: t.id, name: e.target.value })} />
                    <Button type="submit" variant="primary">
                      Rename
                    </Button>
                    <Button onClick={() => setRenaming(null)}>Cancel</Button>
                  </form>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{t.name}</p>
                      <p className="truncate text-xs text-muted">{detail}</p>
                    </div>
                    {deleting === t.id ? (
                      <>
                        <span className="text-xs text-muted">Delete this template?</span>
                        <Button size="sm" variant="danger" onClick={() => void run(() => service.deleteTemplate(t))}>
                          Delete
                        </Button>
                        <Button size="sm" onClick={() => setDeleting(null)}>
                          Keep
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          aria-label={`Use ${t.name}`}
                          onClick={() => {
                            onClose();
                            editor.open({ draft: templateDraft(t, accountsById, categoriesById) });
                          }}
                        >
                          Use
                        </Button>
                        <IconButton label={`Rename ${t.name}`} onClick={() => setRenaming({ id: t.id, name: t.name })}>
                          <Pencil className="size-4" />
                        </IconButton>
                        <IconButton label={`Delete ${t.name}`} onClick={() => setDeleting(t.id)}>
                          <Trash2 className="size-4" />
                        </IconButton>
                      </>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}
