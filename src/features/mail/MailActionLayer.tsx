'use client'

import { Check, CircleAlert, Trash2, Undo2, X } from 'lucide-react'
import PostDialog from './PostDialog'
import type { Act, Guard, Toast } from './useMailActions'

export function MailToast({ toast, bn, act, onDismiss }: { toast: Toast | null; bn: boolean; act: Act; onDismiss: () => void }) {
  return <div className="post-toast-slot" role="status">{toast && <div key={toast.id} className={`post-toast${toast.warn ? ' is-warning' : ''}`}>
    {toast.warn ? <CircleAlert size={18} aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}
    <span>{toast.text}</span>
    {toast.undo && <button type="button" className="post-toast-undo" onClick={() => { const rows = toast.undo!; onDismiss(); void act('undoTrash', rows) }}><Undo2 size={16} aria-hidden="true" />{bn ? 'ফেরান' : 'Undo'}</button>}
    <button type="button" className="post-toast-close" aria-label={bn ? 'বার্তা সরান' : 'Dismiss message'} onClick={onDismiss}><X size={16} aria-hidden="true" /></button>
  </div>}</div>
}

export function TrashGuard({ guard, bn, email }: { guard: Guard; bn: boolean; email: string }) {
  const { total, flagged, answer } = guard, n = (value: number) => value.toLocaleString(bn ? 'bn-BD' : 'en-GB'), others = total - flagged
  return <PostDialog title={bn ? 'গুরুত্বপূর্ণ চিঠি আছে' : 'Check before deleting'} caption={email} bn={bn} onClose={() => answer(null)}>
    <div className="post-dialog-pad post-ask">
      <p>{total === 1 ? (bn ? 'এই চিঠিটি তারকা চিহ্নিত বা সুরক্ষিত প্রেরকের। তবু ট্র্যাশে সরাবেন?' : 'This message is starred or from a protected sender. Move it to Trash anyway?')
        : (bn ? `বাছাই করা ${n(total)}টির মধ্যে ${n(flagged)}টি তারকা চিহ্নিত বা সুরক্ষিত প্রেরকের।` : `${n(flagged)} of the ${n(total)} selected messages ${flagged === 1 ? 'is' : 'are'} starred or from a protected sender.`)}</p>
      <div className="post-ask-actions">
        {others > 0 && <button type="button" className="post-btn post-btn--ink" onClick={() => answer('others')}>{bn ? `বাকি ${n(others)}টি সরান` : `Move the other ${n(others)}`}</button>}
        <button type="button" className="post-btn post-btn--danger" onClick={() => answer('all')}><Trash2 size={16} aria-hidden="true" />{total === 1 ? (bn ? 'ট্র্যাশে সরান' : 'Move to Trash') : (bn ? `সব ${n(total)}টি সরান` : `Move all ${n(total)}`)}</button>
        <button type="button" className="post-btn" onClick={() => answer(null)}>{bn ? 'বাতিল' : 'Cancel'}</button>
      </div>
    </div>
  </PostDialog>
}
